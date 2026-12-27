import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  MapPin, 
  Phone, 
  User as UserIcon, 
  CheckCircle2, 
  Truck, 
  Banknote, 
  ShieldCheck, 
  Sparkles,
  AlertCircle,
  ArrowRight,
  Loader2
} from 'lucide-react';
import { CartItem, User, Order, FreeShippingConfig, Product } from '../types';
import { formatPrice, toIQD } from '../utils/formatters';
import { checkCustomerBlocked } from '../lib/firebase';
import {
  sanitizeInput,
  verifyOrderIntegrity,
  enforceCatalogPricesOnCart
} from '../utils/security';

const IRAQ_GOVERNORATES = [
  'بغداد', 'أربيل', 'البصرة', 'النجف الأشرف', 'كربلاء المقدسة', 
  'السليمانية', 'دهوك', 'نينوى', 'بابل', 'الانبار', 
  'ذي قار', 'ديالى', 'كركوك', 'صلاح الدين', 'واسط', 
  'المثنى', 'ميسان', 'القادسية'
];

interface CheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: CartItem[];
  catalogProducts?: Product[];
  user: User | null;
  currency: 'USD' | 'IQD';
  freeShippingConfig?: FreeShippingConfig;
  onOrderPlaced: (order: Order) => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  isOpen,
  onClose,
  items,
  catalogProducts = [],
  user,
  currency,
  freeShippingConfig,
  onOrderPlaced
}) => {
  const [fullName, setFullName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [governorate, setGovernorate] = useState('بغداد');
  const [addressDetails, setAddressDetails] = useState('');
  const [notes, setNotes] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { rawValidItems, validItems, totalPieces, subtotalIQD, minAmountIQD, isFreeShippingUnlocked, shippingFeeIQD, grandTotalIQD } = useMemo(() => {
    const raw = (items || []).filter((item) => item && item.product && item.product.id);
    const enforced = catalogProducts.length > 0
      ? enforceCatalogPricesOnCart(raw, catalogProducts)
      : { items: raw, tampered: false, subtotal: 0 };
    const valid = enforced.items;
    const pieces = valid.reduce((sum, item) => sum + (item.quantity || 1), 0);
    const sub = valid.reduce((sum, item) => {
      return sum + toIQD(item.product?.priceUSD || 0) * (item.quantity || 1);
    }, 0);
    const minAmount = freeShippingConfig?.minOrderAmountIQD || 50000;
    const free = Boolean(freeShippingConfig?.enabled && minAmount > 0 && sub >= minAmount);
    const ship = free ? 0 : 5000;
    return {
      rawValidItems: raw,
      validItems: valid,
      totalPieces: pieces,
      subtotalIQD: sub,
      minAmountIQD: minAmount,
      isFreeShippingUnlocked: free,
      shippingFeeIQD: ship,
      grandTotalIQD: sub + ship
    };
  }, [items, catalogProducts, freeShippingConfig]);

  const [prevUserId, setPrevUserId] = useState<string | undefined>(user?.id);
  if (user?.id !== prevUserId) {
    setPrevUserId(user?.id);
    if (user?.name) setFullName(user.name);
    if (user?.phone) setPhone(user.phone);
  }

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing) return;
    setError(null);

    const cleanName = sanitizeInput(fullName, 120);
    const cleanPhone = sanitizeInput(phone, 30);
    const cleanGov = sanitizeInput(governorate, 80);
    const cleanAddress = sanitizeInput(addressDetails, 300);
    const cleanNotes = sanitizeInput(notes, 500);

    if (!cleanName) {
      setError('يرجى كتابة الاسم الكامل');
      return;
    }
    if (!cleanPhone || cleanPhone.replace(/\D/g, '').length < 8) {
      setError('يرجى كتابة رقم هاتف صحيح للتواصل واستلام الشحنة');
      return;
    }
    if (!cleanGov) {
      setError('يرجى اختيار المحافظة');
      return;
    }
    if (!cleanAddress) {
      setError('يرجى التوضيح بشكل عام (المنطقة / الشارع / القرب من معلم)');
      return;
    }
    if (validItems.length === 0) {
      setError('السلة فارغة أو لم تعد المنتجات متوفرة');
      return;
    }

    const activeUid = user?.uid || user?.id;
    if (!activeUid) {
      setError('يرجى تسجيل الدخول برقم هاتفك أولاً لإتمام الطلب بأمان.');
      return;
    }

    if (catalogProducts.length > 0) {
      const integrity = verifyOrderIntegrity(rawValidItems, catalogProducts);
      if (integrity.tampered) {
        setError('تم اكتشاف تعديل غير مصرح به في أسعار أو كميات السلة. يرجى مراجعة السلة والمحاولة مجدداً.');
        return;
      }
    }

    setIsProcessing(true);
    try {
      const blockStatus = await checkCustomerBlocked(activeUid);
      if (blockStatus.isBlocked) {
        setError(
          blockStatus.reason
            ? `عذراً، حسابك محظور من تثبيت الطلبات: (${blockStatus.reason})`
            : 'عذراً، هذا الحساب محظور من تثبيت الطلبات من قبل إدارة المتجر.'
        );
        return;
      }

      const randBytes = new Uint32Array(2);
      if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(randBytes);
      } else {
        randBytes[0] = Math.floor(Math.random() * 900000);
        randBytes[1] = Date.now();
      }
      const orderId = `ord-${Date.now()}-${randBytes[0].toString(36).slice(0, 6)}`;
      const orderNumber = `LC-${(100000 + (randBytes[1] % 900000)).toString()}`;

      const newOrder: Order = {
        id: orderId,
        userId: activeUid,
        ownerUid: activeUid,
        orderNumber: orderNumber,
        customer: {
          name: cleanName,
          phone: cleanPhone,
          contact: sanitizeInput(user?.phone || cleanPhone, 150),
          city: cleanGov,
          address: cleanAddress,
          notes: cleanNotes
        },
        items: validItems.map((item) => {
          const { images: _dropImages, description: _dropDesc, ...compactProduct } = item.product;
          return {
            product: compactProduct as Product,
            quantity: item.quantity,
            ...(item.selectedOption ? { selectedOption: sanitizeInput(item.selectedOption, 100) } : {}),
            ...(item.selectedOption && (item.selectedOptionLabel || item.product.customOptionLabel)
              ? { selectedOptionLabel: sanitizeInput(item.selectedOptionLabel || item.product.customOptionLabel || '', 120) }
              : {}),
            ...(item.selectedOptionImage ? { selectedOptionImage: item.selectedOptionImage } : {})
          };
        }),
        subtotalUSD: subtotalIQD,
        shippingUSD: shippingFeeIQD,
        totalUSD: subtotalIQD,
        isFreeShipping: isFreeShippingUnlocked,
        currency: currency,
        currencyRate: 1320,
        status: 'pending',
        paymentMethod: 'cod',
        createdAt: new Date().toISOString()
      };

      onOrderPlaced(newOrder);
    } catch (err: any) {
      setError(err.message || 'فشل إرسال الطلب، يرجى إعادة المحاولة');
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
          className="fixed inset-0 z-[120] w-full bg-[#09090B] text-neutral-100 overflow-hidden text-right"
        >
          {/* Animated Full-Screen Modal Content Container */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 w-full h-full flex flex-col overflow-hidden"
          >
            {/* Top Sticky Header Bar */}
            <header className="sticky top-0 z-30 w-full bg-[#0A0A0E] md:bg-[#0A0A0E]/95 md:backdrop-blur-md border-b border-[#D4AF37]/30 px-4 sm:px-8 py-3 flex items-center justify-between shrink-0 shadow-xs">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs transition-colors cursor-pointer active:scale-95"
                >
                  <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
                  <span>إلغاء والعودة</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D]">
                  <Truck className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-neutral-100">تأكيد الشحن والدفع كاش</h3>
              </div>
            </header>

            {/* Body Content Area */}
            <main 
              className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-7 max-w-2xl mx-auto w-full scrollbar-thin space-y-4 relative z-10"
            >
              <AnimatePresence>
                {error && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="p-3.5 bg-red-950/60 border border-red-500/40 rounded-2xl text-xs text-red-300 font-semibold flex items-center gap-2 shadow-sm"
                  >
                    <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                    <span>{error}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Items Summary Snippet */}
              <motion.div
                initial={{ opacity: 0.92, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.14, ease: 'easeOut' }}
                className="bg-[#121218] p-4 sm:p-5 rounded-2xl border border-[#D4AF37]/35 space-y-2.5 shadow-sm"
              >
                <div className="text-xs font-bold text-[#E8C96D] flex items-center justify-between">
                  <span>المنتجات المطلوب شحنها ({totalPieces} قطع):</span>
                  <span className="font-mono text-sm text-neutral-100">{formatPrice(subtotalIQD, 'IQD')}</span>
                </div>
                <div className="text-xs flex items-center justify-between border-t border-[#D4AF37]/20 pt-2.5">
                  <span className="text-neutral-400">كلفة التوصيل:</span>
                  {isFreeShippingUnlocked ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-neutral-400 line-through font-mono">5,000 د.ع</span>
                      <span className="text-emerald-300 font-bold bg-emerald-950/60 border border-emerald-500/40 px-2.5 py-0.5 rounded-lg text-[11px] flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        <span>مجاني 🎉 (الطلب فوق {formatPrice(minAmountIQD, 'IQD')})</span>
                      </span>
                    </div>
                  ) : (
                    <span className="font-mono font-bold text-[#E8C96D]">5,000 د.ع</span>
                  )}
                </div>
                <div className="text-xs font-bold flex items-center justify-between border-t border-[#D4AF37]/20 pt-2.5">
                  <span className="text-neutral-100 text-sm">المجموع الكلي النهائي (مع التوصيل):</span>
                  <span className="font-mono text-lg font-extrabold gold-gradient-text">{formatPrice(grandTotalIQD, 'IQD')}</span>
                </div>
                <div className="flex items-center gap-2 overflow-x-auto pb-1 pt-1.5 scrollbar-thin">
                  {validItems.map((it, idx) => (
                    <div key={`${it.product.id}-${it.selectedOption || idx}`} className="flex items-center gap-2 bg-[#09090B] px-3 py-1.5 rounded-xl border border-[#D4AF37]/30 shrink-0 text-xs">
                      <img src={it.selectedOptionImage || it.product.image} alt={it.product.name} referrerPolicy="no-referrer" className="w-7 h-7 object-contain rounded-md bg-[#121218] p-0.5 border border-[#D4AF37]/20" />
                      <span className="text-neutral-100 font-semibold truncate max-w-[140px]">{it.product.name}</span>
                      {it.selectedOption && (
                        <span className="px-1.5 py-0.5 rounded bg-[#1C1A13] border border-[#D4AF37]/40 text-[10px] font-extrabold text-[#E8C96D]">
                          {it.selectedOption}
                        </span>
                      )}
                      <span className="text-[#E8C96D] font-mono font-bold">×{it.quantity}</span>
                    </div>
                  ))}
                </div>
              </motion.div>

              <motion.form
                initial={{ opacity: 0.92, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                id="checkout-form"
                onSubmit={handleSubmitOrder}
                className="bg-[#121218] border border-[#D4AF37]/35 rounded-2xl p-4 sm:p-6 space-y-4 shadow-sm"
              >
                <h4 className="text-xs sm:text-sm font-bold text-[#E8C96D] border-b border-[#D4AF37]/20 pb-2.5 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-[#D4AF37]" />
                  <span>بيانات مستلم الشحنة والعنوان التفصيلي:</span>
                </h4>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1.5">الاسم الكامل *</label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="اسمك الثلاثي"
                        className="w-full pr-10 pl-3 py-3 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1.5">رقم هاتف الاستلام *</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0770XXXXXXX"
                        className="w-full pr-10 pl-3 py-3 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none text-right font-mono transition-colors"
                      />
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-neutral-300 font-semibold mb-1.5">المحافظة *</label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-neutral-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
                    <select
                      value={governorate}
                      onChange={(e) => setGovernorate(e.target.value)}
                      className="w-full pr-10 pl-3 py-3 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 outline-none appearance-none cursor-pointer transition-colors"
                    >
                      {IRAQ_GOVERNORATES.map((gov) => (
                        <option key={gov} value={gov} className="bg-[#121218] text-neutral-100">
                          {gov}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-neutral-300 font-semibold mb-1.5">تفاصيل العنوان (المنطقة / الشارع / القرب من معلم) *</label>
                  <input
                    type="text"
                    required
                    value={addressDetails}
                    onChange={(e) => setAddressDetails(e.target.value)}
                    placeholder="مثال: الكرادة / قرب ساحة الحرية"
                    className="w-full px-3.5 py-3 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs text-neutral-300 font-semibold mb-1.5">ملاحظات إضافية للمندوب (اختياري)</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="أي وقت تفضله للاتصال أو التسليم"
                    className="w-full px-3.5 py-3 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none transition-colors"
                  />
                </div>

                <div className="p-3 bg-[#09090B] border border-[#D4AF37]/35 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-300">
                  <div className="flex items-center gap-1.5">
                    <Banknote className="w-4 h-4 text-[#D4AF37]" />
                    <span>طريقة الدفع: <strong className="text-neutral-100">نقداً كاش عند التسليم</strong></span>
                  </div>
                  <div className="flex items-center gap-1 text-[#E8C96D] font-semibold">
                    <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                    <span>ضمان الجودة والأصالة</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isProcessing}
                  className="w-full py-3.5 gold-gradient-bg text-black font-extrabold text-xs sm:text-sm rounded-xl hover:brightness-110 active:scale-[0.98] disabled:opacity-75 transition-transform shadow-[0_4px_20px_rgba(212,175,55,0.28)] flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-black" />
                      <span>جاري تأكيد وتسجيل الشحنة...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 fill-black" />
                      <span>تأكيد وشحن الطلب الآن</span>
                    </>
                  )}
                </button>
              </motion.form>
            </main>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
