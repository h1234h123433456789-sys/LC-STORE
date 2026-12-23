import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Package, 
  CheckCircle2, 
  Phone, 
  MapPin, 
  Banknote, 
  Clock, 
  Edit3, 
  Save, 
  XCircle, 
  Truck, 
  ShoppingBag, 
  Calendar,
  AlertCircle,
  ArrowRight,
  Sparkles
} from 'lucide-react';
import { Order, User } from '../types';
import { formatPrice, formatDateTime, getOrderProductsSubtotalIQD } from '../utils/formatters';
import { updateUserProfileInFirestore } from '../lib/firebase';
import { sanitizeInput } from '../utils/security';

interface MyOrdersModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  user: User | null;
  onUpdateUser?: (updatedUser: User) => void;
  siteTheme?: 'dark' | 'light';
  onToggleTheme?: () => void;
}

export const MyOrdersModal: React.FC<MyOrdersModalProps> = ({
  isOpen,
  onClose,
  orders,
  user,
  onUpdateUser,
  siteTheme,
  onToggleTheme
}) => {
  // Tabs for orders
  const [filterTab, setFilterTab] = useState<'all' | 'pending' | 'approved' | 'delivered' | 'rejected'>('all');

  // Customer Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editName, setEditName] = useState(user?.name || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filter orders safely for the logged-in user
  const userOrders = (orders || []).filter((ord) => {
    if (!ord || !ord.customer) return false;
    if (!user) return false;

    if (ord.ownerUid && (ord.ownerUid === user.uid || ord.ownerUid === user.id)) {
      return true;
    }

    if (ord.userId && user.id && ord.userId === user.id) {
      return true;
    }

    const userCleanEmail = String(user.email || '').trim().toLowerCase();
    const orderCleanEmail = String(ord.customer.contact || '').trim().toLowerCase();
    if (userCleanEmail && orderCleanEmail && userCleanEmail === orderCleanEmail) {
      return true;
    }

    const userCleanPhone = String(user.phone || '').replace(/\D/g, '');
    const orderCleanPhone = String(ord.customer.phone || '').replace(/\D/g, '');
    if (userCleanPhone && orderCleanPhone && userCleanPhone.length >= 7) {
      if (userCleanPhone === orderCleanPhone || userCleanPhone.endsWith(orderCleanPhone) || orderCleanPhone.endsWith(userCleanPhone)) {
        return true;
      }
    }

    return false;
  });

  const pendingCount = userOrders.filter((o) => o.status === 'pending').length;
  const approvedCount = userOrders.filter((o) => o.status === 'approved').length;
  const deliveredCount = userOrders.filter((o) => o.status === 'delivered').length;
  const rejectedCount = userOrders.filter((o) => o.status === 'rejected' || o.status === 'returned').length;

  const filteredOrders = userOrders.filter((ord) => {
    if (filterTab === 'all') return true;
    if (filterTab === 'rejected') return ord.status === 'rejected' || ord.status === 'returned';
    return ord.status === filterTab;
  });

  const handleStartEdit = () => {
    setEditName(user?.name || '');
    setEditPhone(user?.phone || '');
    setProfileMsg(null);
    setIsEditingProfile(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);

    const cleanName = sanitizeInput(editName.trim(), 80);
    const cleanPhone = sanitizeInput(editPhone.trim(), 30);

    if (!cleanName || cleanName.length < 2) {
      setProfileMsg({ type: 'error', text: 'يرجى إدخال اسمك الكامل بشكل صحيح' });
      return;
    }

    if (!cleanPhone || cleanPhone.length < 8) {
      setProfileMsg({ type: 'error', text: 'يرجى إدخال رقم هاتف صحيح للتواصل والتوصيل' });
      return;
    }

    setIsSavingProfile(true);

    try {
      if (user?.id) {
        await updateUserProfileInFirestore(user.id, {
          name: cleanName,
          phone: cleanPhone
        });
      }

      const updated: User = {
        ...(user as User),
        name: cleanName,
        phone: cleanPhone,
        contactValue: user?.email || cleanPhone
      };

      if (onUpdateUser) {
        onUpdateUser(updated);
      }

      setProfileMsg({ type: 'success', text: 'تم حفظ وتحديث بيانات حسابك بنجاح!' });
      setTimeout(() => {
        setIsEditingProfile(false);
        setProfileMsg(null);
      }, 1400);
    } catch (err: any) {
      setProfileMsg({ type: 'error', text: err.message || 'حدث خطأ أثناء حفظ البيانات' });
    } finally {
      setIsSavingProfile(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="fixed inset-0 z-[100] w-full h-[100dvh] bg-[#09090B] text-neutral-100 overflow-hidden text-right"
        >
          {/* Animated Full-Screen Modal Content Container */}
          <motion.div
            initial={{ scale: 0.96, y: 18 }}
            animate={{ scale: 1, y: 0 }}
            exit={{ scale: 0.96, y: 14 }}
            transition={{ type: 'spring', damping: 28, stiffness: 300 }}
            className="relative z-10 w-full h-full flex flex-col overflow-hidden"
          >
            {/* Top Sticky Header Bar */}
            <header className="sticky top-0 z-30 w-full bg-[#0A0A0E]/95 backdrop-blur-md border-b border-[#D4AF37]/30 px-4 sm:px-8 py-3 flex items-center justify-between shrink-0 shadow-xs">
              <div className="flex items-center gap-3">
                <button
                  onClick={onClose}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs transition-all cursor-pointer active:scale-95"
                >
                  <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
                  <span>إغلاق والعودة للمتجر</span>
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/40 text-[#E8C96D]">
                  <Package className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-neutral-100 flex items-center gap-2">
                  <span>طلباتي ومتابعة الشحن</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-[#1C1A13] text-[#E8C96D] font-mono border border-[#D4AF37]/40">
                    {userOrders.length} طلب
                  </span>
                </h3>
              </div>
            </header>

            {/* Main Content Area */}
            <main 
              className="flex-1 overflow-y-auto p-4 sm:p-8 max-w-4xl mx-auto w-full scrollbar-thin space-y-5 relative z-10"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              {/* ================= CUSTOMER PROFILE CARD ================= */}
              {user && (
                <div className="bg-[#121218] border border-[#D4AF37]/35 rounded-2xl p-4 shrink-0 transition-all shadow-sm">
                  {!isEditingProfile ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/45 flex items-center justify-center font-bold text-sm text-[#E8C96D]">
                          {user?.name ? user.name.slice(0, 2).toUpperCase() : 'LC'}
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-neutral-100 flex items-center gap-2">
                            <span>{user?.name || 'الزبون'}</span>
                          </h4>
                          <div className="flex items-center gap-3 text-xs text-neutral-400 mt-0.5">
                            <span className="font-mono dir-ltr">{user?.phone || 'بدون هاتف'}</span>
                            {user?.email && user.email.trim() && user.email !== user.phone && (
                              <>
                                <span className="text-neutral-300">·</span>
                                <span className="font-mono dir-ltr truncate max-w-[180px]">{user.email}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleStartEdit}
                        className="px-3.5 py-1.5 rounded-lg text-xs font-bold text-[#E8C96D] bg-[#1C1A13] border border-[#D4AF37]/45 hover:border-[#D4AF37] hover:bg-[#242430] transition-all flex items-center justify-center gap-1.5 cursor-pointer self-start sm:self-auto"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>تعديل الاسم والهاتف</span>
                      </button>
                    </div>
                  ) : (
                    <form onSubmit={handleSaveProfile} className="space-y-3">
                      <div className="flex items-center justify-between pb-2 border-b border-[#D4AF37]/20 text-xs font-bold text-[#E8C96D]">
                        <div className="flex items-center gap-1.5">
                          <Edit3 className="w-4 h-4 text-[#D4AF37]" />
                          <span>تعديل اسم الزبون ورقم الهاتف</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsEditingProfile(false)}
                          className="text-neutral-400 hover:text-neutral-100 cursor-pointer"
                        >
                          إلغاء
                        </button>
                      </div>

                      {profileMsg && (
                        <div className={`p-2.5 rounded-lg text-xs flex items-center gap-2 ${
                          profileMsg.type === 'success'
                            ? 'bg-emerald-950/60 border border-emerald-500/40 text-emerald-300'
                            : 'bg-red-950/60 border border-red-500/40 text-red-300'
                        }`}>
                          {profileMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <AlertCircle className="w-4 h-4 text-red-500" />}
                          <span>{profileMsg.text}</span>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                            الاسم الكامل:
                          </label>
                          <input
                            type="text"
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            placeholder="مثال: علي محمد"
                            className="w-full px-3 py-2 text-xs bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-neutral-300 font-semibold mb-1">
                            رقم الهاتف (للتوصيل):
                          </label>
                          <input
                            type="tel"
                            required
                            dir="ltr"
                            value={editPhone}
                            onChange={(e) => setEditPhone(e.target.value)}
                            placeholder="0770 123 4567"
                            className="w-full px-3 py-2 text-xs bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-lg text-neutral-100 placeholder-neutral-400 outline-none text-right"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setIsEditingProfile(false)}
                          className="px-3 py-1.5 text-xs text-neutral-400 hover:text-neutral-100 cursor-pointer"
                        >
                          إلغاء
                        </button>
                        <button
                          type="submit"
                          disabled={isSavingProfile}
                          className="px-4 py-1.5 text-xs font-bold text-black gold-gradient-bg rounded-lg hover:brightness-110 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>{isSavingProfile ? 'جاري الحفظ...' : 'حفظ التعديلات'}</span>
                        </button>
                      </div>
                    </form>
                  )}
                  {/* Theme Toggle Button in Customer Profile */}
                  {onToggleTheme && (
                    <div className="mt-3 pt-3 border-t border-[#D4AF37]/20 flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-xs text-neutral-300 font-semibold">
                        <Sparkles className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>مظهر المتجر الحالي: <span className="text-[#E8C96D] font-bold">{siteTheme === 'light' ? 'الوضع الفاتح (الأبيض)' : 'الوضع الداكن (الأسود)'}</span></span>
                      </div>
                      <button
                        type="button"
                        onClick={onToggleTheme}
                        className="px-3.5 py-1.5 rounded-xl text-xs font-bold text-[#E8C96D] bg-[#1C1A13] border border-[#D4AF37]/50 hover:border-[#D4AF37] hover:bg-[#242430] transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-xs"
                      >
                        <span>{siteTheme === 'light' ? '🌙 التحويل للثيم الأسود' : '☀️ التحويل للثيم الأبيض'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ================= STATUS FILTER TABS ================= */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0 scrollbar-thin">
                <button
                  type="button"
                  onClick={() => setFilterTab('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    filterTab === 'all'
                      ? 'bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37] shadow-xs'
                      : 'bg-[#121218] text-neutral-300 hover:text-neutral-950 border border-[#D4AF37]/30'
                  }`}
                >
                  <ShoppingBag className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>كافة الطلبات ({userOrders.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterTab('pending')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    filterTab === 'pending'
                      ? 'bg-amber-950/60 text-amber-300 border border-amber-300 shadow-xs'
                      : 'bg-[#121218] text-neutral-300 hover:text-neutral-950 border border-[#D4AF37]/30'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-amber-600" />
                  <span>بانتظار الموافقة ({pendingCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterTab('approved')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    filterTab === 'approved'
                      ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-300 shadow-xs'
                      : 'bg-[#121218] text-neutral-300 hover:text-neutral-950 border border-[#D4AF37]/30'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>تمت الموافقة / جاري الشحن ({approvedCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterTab('delivered')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    filterTab === 'delivered'
                      ? 'bg-sky-50 text-sky-700 border border-sky-300 shadow-xs'
                      : 'bg-[#121218] text-neutral-300 hover:text-neutral-950 border border-[#D4AF37]/30'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-sky-600" />
                  <span>تم الاستلام بنجاح ({deliveredCount})</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFilterTab('rejected')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                    filterTab === 'rejected'
                      ? 'bg-red-950/60 text-red-300 border border-red-300 shadow-xs'
                      : 'bg-[#121218] text-neutral-300 hover:text-neutral-950 border border-[#D4AF37]/30'
                  }`}
                >
                  <XCircle className="w-3.5 h-3.5 text-red-500" />
                  <span>مرفوضة / ملغية ({rejectedCount})</span>
                </button>
              </div>

              {/* ================= ORDERS LIST CONTENT ================= */}
              <motion.div
                key={filterTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
                style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}
                className="py-2 space-y-3.5"
              >
                {filteredOrders.length === 0 ? (
                  <div className="text-center py-12 space-y-3 bg-[#121218] rounded-2xl border border-[#D4AF37]/30 shadow-sm">
                    <Package className="w-12 h-12 text-[#D4AF37]/70 mx-auto" />
                    <div className="text-sm font-bold text-neutral-100">
                      {filterTab === 'all' ? 'لا توجد طلبات سابقة حتى الآن' : 'لا توجد طلبات في هذه الخانة حالياً'}
                    </div>
                    <p className="text-xs text-neutral-400 max-w-md mx-auto leading-relaxed px-4">
                      {filterTab === 'all'
                        ? 'أي طلب تقوم بإتمامه سيظهر هنا مع التحديث المباشر لحالة الشحن والتوصيل'
                        : 'تتحدث حالة طلباتك تلقائياً عند موافقة الإدارة وشحن المنتج أو تسليمه'}
                    </p>
                  </div>
                ) : (
                  filteredOrders.map((ord, idx) => (
                    <motion.div 
                      key={ord.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, delay: Math.min(idx * 0.03, 0.15) }}
                      style={{ transform: 'translateZ(0)', backfaceVisibility: 'hidden' }}
                      className="bg-[#121218] border border-[#D4AF37]/35 hover:border-[#D4AF37] rounded-2xl p-4 sm:p-5 space-y-3.5 transition-colors shadow-xs"
                    >
                      {/* Order Header */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#D4AF37]/20">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#E8C96D] text-sm dir-ltr">
                            {ord.orderNumber}
                          </span>
                          <span className="text-neutral-300">·</span>
                          <span className="text-xs text-neutral-400 flex items-center gap-1 font-mono">
                            <Calendar className="w-3 h-3 text-neutral-400" />
                            <span>{formatDateTime(ord.createdAt)}</span>
                          </span>
                        </div>

                        {/* Status Badge */}
                        {ord.status === 'pending' && (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300 bg-amber-950/60 px-3 py-1 rounded-full border border-amber-500/40">
                            <Clock className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                            <span>بانتظار موافقة المتجر</span>
                          </div>
                        )}
                        {ord.status === 'approved' && (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300 bg-emerald-950/60 px-3 py-1 rounded-full border border-emerald-500/40">
                            <Truck className="w-3.5 h-3.5 text-emerald-600" />
                            <span>تمت الموافقة - قيد التجهيز والشحن</span>
                          </div>
                        )}
                        {ord.status === 'delivered' && (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 bg-sky-50 px-3 py-1 rounded-full border border-sky-200">
                            <CheckCircle2 className="w-3.5 h-3.5 text-sky-600" />
                            <span>تم استلام الطلب والتسليم كاش بنجاح</span>
                          </div>
                        )}
                        {(ord.status === 'rejected' || ord.status === 'returned') && (
                          <div className="flex items-center gap-1.5 text-xs font-bold text-red-300 bg-red-950/60 px-3 py-1 rounded-full border border-red-500/40">
                            <XCircle className="w-3.5 h-3.5 text-red-500" />
                            <span>{ord.status === 'returned' ? 'تم إرجاع / إلغاء الطلب' : 'تم رفض / إلغاء الطلب'}</span>
                          </div>
                        )}
                      </div>

                      {/* Items List */}
                      <div className="space-y-2.5 bg-[#09090B] p-3 rounded-xl border border-[#D4AF37]/25">
                        {(ord.items || []).map((item, idx) => (
                          <div key={`${item?.product?.id || idx}-${item?.selectedOption || ''}`} className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-2.5">
                              <img
                                src={item?.selectedOptionImage || item?.product?.image || '/icon.svg'}
                                alt={item?.product?.name || 'منتج'}
                                referrerPolicy="no-referrer"
                                className="w-10 h-10 rounded-lg object-contain bg-[#121218] p-0.5 border border-[#D4AF37]/30 shrink-0"
                              />
                              <div>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-neutral-100 font-bold line-clamp-1 max-w-[260px]">
                                    {item?.product?.name || 'منتج'}
                                  </span>
                                  {item?.selectedOption && (
                                    <span className="px-2 py-0.5 rounded-md bg-[#1C1A13] border border-[#D4AF37]/40 text-[10px] font-extrabold text-[#E8C96D]">
                                      {item.selectedOptionLabel || item.product?.customOptionLabel || 'الخانة'}: {item.selectedOption}
                                    </span>
                                  )}
                                </div>
                                <span className="text-neutral-400 font-mono text-[11px] block mt-0.5">
                                  الكمية: × {item?.quantity || 1}
                                </span>
                              </div>
                            </div>
                            <span className="text-[#E8C96D] font-bold tabular-nums font-mono text-sm">
                              {formatPrice((item?.product?.priceUSD || 0) * (item?.quantity || 1), ord.currency)}
                            </span>
                          </div>
                        ))}
                      </div>

                      {/* Customer Address & Shipping Info */}
                      <div className="pt-2 border-t border-[#D4AF37]/20 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-neutral-300">
                        {ord.customer?.phone && (
                          <div className="flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span>هاتف المستلم: <span className="font-mono dir-ltr text-neutral-100 font-bold">{ord.customer.phone}</span></span>
                          </div>
                        )}
                        {ord.customer?.address && (
                          <div className="flex items-center gap-1.5 truncate">
                            <MapPin className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span className="truncate" title={ord.customer.address}>العنوان: {ord.customer.address}</span>
                          </div>
                        )}
                      </div>

                      {/* Admin notes if any */}
                      {ord.adminNotes && (
                        <div className="p-2.5 rounded-lg bg-[#1C1A13] border border-[#D4AF37]/35 text-xs text-neutral-200">
                          <span className="text-[#E8C96D] font-bold block text-[11px] mb-0.5">ملاحظات المتجر:</span>
                          <span>{ord.adminNotes}</span>
                        </div>
                      )}

                      {/* Total & Payment Method */}
                      {(() => {
                        const productsSubtotalIQD = getOrderProductsSubtotalIQD(ord);
                        const isFree = Boolean(ord.isFreeShipping || ord.shippingUSD === 0);
                        const customerGrandTotalIQD = productsSubtotalIQD + (isFree ? 0 : 5000);
                        return (
                          <div className="pt-2.5 border-t border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="text-emerald-300 flex items-center gap-1 font-semibold">
                              <Banknote className="w-3.5 h-3.5" />
                              <span>الدفع كاش عند الاستلام ({isFree ? 'توصيل مجاني' : '+ 5,000 د.ع توصيل'})</span>
                            </span>
                            <div className="flex items-center gap-1.5 font-bold text-neutral-100">
                              <span>المبلغ الكلي:</span>
                              <span className="gold-gradient-text tabular-nums font-bold text-base font-mono">
                                {formatPrice(customerGrandTotalIQD, ord.currency)}
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </motion.div>
                  ))
                )}
              </motion.div>

              {/* Modal Footer */}
              <div className="pt-4 border-t border-[#D4AF37]/20 flex items-center justify-between shrink-0">
                <div className="text-xs text-neutral-400">
                  تحديث البيانات لحظي وسحابي عبر Firebase
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-bold text-[#E8C96D] hover:text-[#7A5912] bg-[#121218] border border-[#D4AF37]/40 hover:border-[#D4AF37] rounded-xl transition-colors cursor-pointer active:scale-95"
                >
                  إغلاق
                </button>
              </div>
            </main>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
