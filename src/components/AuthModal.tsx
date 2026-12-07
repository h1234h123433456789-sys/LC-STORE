import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Phone,
  User as UserIcon,
  CheckCircle2,
  AlertCircle,
  Shield,
  Sparkles,
  ArrowRight,
  Loader2,
  Mail
} from 'lucide-react';
import { User } from '../types';
import {
  auth,
  signInWithGooglePopup,
  signOutFirebase,
  getUserProfileByUid,
  saveVerifiedUserProfile
} from '../lib/firebase';
import { sanitizeInput } from '../utils/security';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: User) => void;
  reason?: string;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  reason
}) => {
  const mainScrollRef = useRef<HTMLElement>(null);

  const [step, setStep] = useState<'google' | 'profile'>('google');
  const [googleUid, setGoogleUid] = useState<string>('');
  const [googleEmail, setGoogleEmail] = useState<string>('');
  const [fullName, setFullName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showFormError = (msg: string) => {
    setError(msg);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const normalizeDigits = (val: string) =>
    val
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  const validatePhone = (val: string) => {
    const cleaned = normalizeDigits(val).replace(/[\s\-\(\)]/g, '');
    return cleaned.length >= 8;
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setSuccessMsg(null);
    setIsSubmitting(true);

    try {
      const fbUser = await signInWithGooglePopup();
      if (!fbUser || !fbUser.uid || !fbUser.email) {
        throw new Error('تعذر إتمام تسجيل الدخول بحساب Google، يرجى المحاولة مرة أخرى');
      }

      const existing = await getUserProfileByUid(fbUser.uid);
      if (existing?.isBlocked) {
        await signOutFirebase().catch(() => {});
        throw new Error(
          existing.blockReason
            ? `عذراً، تم حظر هذا الحساب من الطلب والاستخدام: (${existing.blockReason}).`
            : 'عذراً، تم حظر هذا الحساب من الطلب والاستخدام من قبل إدارة المتجر.'
        );
      }

      if (existing && existing.phone && validatePhone(existing.phone)) {
        const loggedUser: User = {
          id: fbUser.uid,
          uid: fbUser.uid,
          name: existing.name || fbUser.displayName || 'عميل LC',
          email: existing.email || fbUser.email,
          phone: existing.phone,
          contactType: 'email',
          contactValue: existing.email || fbUser.email,
          joinedAt: existing.createdAt || new Date().toISOString(),
          isBlocked: false
        };
        setSuccessMsg('تم توثيق حسابك بنجاح! مرحباً بك في متجر LC');
        setTimeout(() => {
          onLoginSuccess(loggedUser);
          onClose();
        }, 650);
        return;
      }

      // First-time sign in or missing phone: ask for full name and delivery phone
      setGoogleUid(fbUser.uid);
      setGoogleEmail(fbUser.email.toLowerCase());
      setFullName(existing?.name || fbUser.displayName || '');
      setPhone(existing?.phone || '');
      setStep('profile');
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showFormError('تم إلغاء نافذة تسجيل الدخول، اضغط مجدداً للمتابعة');
      } else if (code === 'auth/popup-blocked') {
        showFormError('المتصفح منع نافذة تسجيل الدخول المنبثقة — يرجى السماح بالنوافذ المنبثقة لهذا الموقع');
      } else {
        showFormError(err?.message || 'حدث خطأ أثناء تسجيل الدخول بحساب Google');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const cleanName = sanitizeInput(fullName.trim(), 100);
    const cleanPhone = sanitizeInput(normalizeDigits(phone).trim(), 30);

    if (!cleanName || cleanName.length < 2) {
      showFormError('يرجى كتابة الاسم الكامل بشكل واضح');
      return;
    }
    if (!cleanPhone || !validatePhone(cleanPhone)) {
      showFormError('يرجى إدخال رقم هاتف صحيح يتكون من 8 أرقام على الأقل للتوصيل');
      return;
    }

    const activeUid = googleUid || auth.currentUser?.uid;
    const activeEmail = googleEmail || auth.currentUser?.email || '';
    if (!activeUid || !activeEmail) {
      setStep('google');
      showFormError('انتهت جلسة التوثيق، يرجى إعادة تسجيل الدخول بحساب Google');
      return;
    }

    setIsSubmitting(true);
    try {
      const savedUser = await saveVerifiedUserProfile({
        uid: activeUid,
        name: cleanName,
        email: activeEmail,
        phone: cleanPhone
      });
      setSuccessMsg('تم توثيق وحفظ حسابك بنجاح!');
      setTimeout(() => {
        onLoginSuccess(savedUser);
        setStep('google');
        onClose();
      }, 650);
    } catch (err: any) {
      showFormError(err?.message || 'حدث خطأ أثناء حفظ بيانات الحساب');
    } finally {
      setIsSubmitting(false);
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
          className="fixed inset-0 z-[125] w-full h-[100dvh] bg-[#09090B] text-neutral-100 flex flex-col overflow-hidden text-right"
        >
          {/* Top Sticky Header Bar */}
          <header className="sticky top-0 z-30 w-full bg-[#0A0A0E]/95 backdrop-blur-md border-b border-[#D4AF37]/30 px-4 sm:px-8 py-3 flex items-center justify-between shrink-0 shadow-xs">
            <div className="flex items-center gap-3">
              <button
                onClick={onClose}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs transition-all cursor-pointer active:scale-95"
              >
                <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
                <span>العودة للمتجر</span>
              </button>
            </div>

            <div className="text-sm font-bold text-neutral-100 flex items-center gap-2">
              <span className="gold-gradient-text tracking-widest font-brand font-extrabold text-base">LC BOUTIQUE</span>
            </div>
          </header>

          {/* Body Content Area */}
          <main ref={mainScrollRef} className="flex-1 overflow-y-auto p-4 sm:p-8 flex items-center justify-center relative z-10">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              transition={{ type: 'spring', damping: 26, stiffness: 300 }}
              className="relative w-full max-w-md bg-[#121218] border border-[#D4AF37]/40 rounded-2xl shadow-lg p-5 sm:p-7 my-auto"
            >
              <div className="text-center space-y-2 mb-6">
                <div className="w-12 h-12 rounded-2xl bg-[#1C1A13] border border-[#D4AF37]/50 flex items-center justify-center mx-auto text-[#D4AF37]">
                  <Shield className="w-6 h-6" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-neutral-100">
                  {step === 'google' ? 'تسجيل دخول آمن وموثق' : 'إكمال رقم الهاتف للتوصيل'}
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {reason ? (
                    <span className="text-[#E8C96D] font-semibold block">{reason}</span>
                  ) : (
                    'حسابك محمي بتشفير Google وFirebase لعزل طلباتك وبياناتك بالكامل'
                  )}
                </p>
              </div>

              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 p-3 bg-red-950/60 border border-red-500/40 rounded-xl text-xs text-red-300 font-semibold flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{error}</span>
                </motion.div>
              )}

              {successMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 p-3 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 font-semibold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{successMsg}</span>
                </motion.div>
              )}

              {step === 'google' ? (
                <div className="space-y-4">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleGoogleLogin}
                    className="w-full py-3.5 px-4 gold-gradient-bg text-black font-extrabold text-xs sm:text-sm rounded-xl hover:brightness-110 active:scale-95 transition-all shadow-[0_4px_20px_rgba(212,175,55,0.28)] cursor-pointer flex items-center justify-center gap-2.5 disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جاري التحقق عبر Google...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 fill-black" />
                        <span>المتابعة بحساب Google الموثق</span>
                      </>
                    )}
                  </button>

                  <div className="p-3 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 text-[11px] text-neutral-400 space-y-1.5 leading-relaxed">
                    <div className="flex items-center gap-1.5 text-[#E8C96D] font-bold">
                      <Shield className="w-3.5 h-3.5" />
                      <span>حماية كاملة للخصوصية:</span>
                    </div>
                    <p>لا يتم حفظ أي كلمة مرور لدى المتجر، ويُحظر وصول أي طرف خارجي لطلباتك أو رقم هاتفك.</p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSaveProfile} noValidate className="space-y-3.5">
                  <div className="p-2.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 flex items-center gap-2 text-xs text-neutral-300">
                    <Mail className="w-4 h-4 text-[#D4AF37] shrink-0" />
                    <span className="font-mono dir-ltr truncate">{googleEmail}</span>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">الاسم الكامل *</label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="مثال: علي الحسين"
                        className="w-full pr-9 pl-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none transition-colors"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">رقم الهاتف (للتواصل عند التسليم) *</label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        inputMode="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0770XXXXXXX"
                        className="w-full pr-9 pl-3 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none transition-colors text-right font-mono"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 gold-gradient-bg text-black font-bold text-xs rounded-xl hover:brightness-110 active:scale-95 transition-all shadow-[0_4px_20px_rgba(212,175,55,0.28)] cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>جاري الحفظ...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>حفظ ومتابعة التسوق</span>
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="mt-5 pt-4 border-t border-[#D4AF37]/20 text-center text-[11px] text-neutral-400 flex items-center justify-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>اتصال مشفر ومؤمن بالكامل لمتجر LC</span>
              </div>
            </motion.div>
          </main>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
