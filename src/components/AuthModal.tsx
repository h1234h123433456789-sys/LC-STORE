import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Phone,
  User as UserIcon,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Shield,
  ArrowRight,
  Loader2,
  LogIn,
  UserPlus
} from 'lucide-react';
import { User } from '../types';
import {
  loginCustomerWithPhone,
  registerCustomerWithPhone,
  normalizeCustomerPhone
} from '../lib/firebase';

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

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showFormError = (msg: string) => {
    setError(msg);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    setMode(nextMode);
    setError(null);
    setSuccessMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const { canonicalPhone } = normalizeCustomerPhone(phone);
    if (!canonicalPhone || canonicalPhone.length < 8) {
      showFormError('يرجى إدخال رقم هاتف صحيح يتكون من 8 أرقام على الأقل');
      return;
    }

    if (mode === 'register') {
      if (!fullName.trim() || fullName.trim().length < 2) {
        showFormError('يرجى كتابة الاسم الكامل بشكل واضح');
        return;
      }
      if (!password.trim() || password.trim().length < 4) {
        showFormError('يرجى اختيار كلمة مرور من 4 أحرف أو أرقام على الأقل');
        return;
      }
    } else {
      if (!password.trim()) {
        showFormError('يرجى إدخال كلمة المرور');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const authenticatedUser =
        mode === 'register'
          ? await registerCustomerWithPhone({
              name: fullName,
              phone: canonicalPhone,
              password
            })
          : await loginCustomerWithPhone({
              phone: canonicalPhone,
              password
            });

      setSuccessMsg(
        mode === 'register'
          ? 'تم إنشاء حسابك بنجاح! مرحباً بك في متجر LC'
          : 'تم تسجيل الدخول بنجاح! مرحباً بك في متجر LC'
      );
      setPassword('');
      setTimeout(() => {
        onLoginSuccess(authenticatedUser);
        onClose();
      }, 450);
    } catch (err: any) {
      showFormError(
        err?.message ||
          (mode === 'register'
            ? 'تعذر إنشاء الحساب، يرجى المحاولة مرة أخرى'
            : 'تعذر تسجيل الدخول، يرجى التحقق من البيانات والمحاولة مرة أخرى')
      );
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
          className="fixed inset-0 z-[125] w-full bg-[#09090B] text-neutral-100 flex flex-col overflow-hidden text-right"
        >
          {/* Top Sticky Header Bar */}
          <header className="sticky top-0 z-30 w-full bg-[#0A0A0E] md:bg-[#0A0A0E]/95 md:backdrop-blur-md border-b border-[#D4AF37]/30 px-4 sm:px-8 py-3 flex items-center justify-between shrink-0 shadow-xs">
            <div className="flex items-center gap-3">
              <button
                type="button"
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
          <main ref={mainScrollRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-8 flex items-center justify-center relative z-10">
            <motion.div
              initial={{ opacity: 0, scale: 0.98, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.98, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="relative w-full max-w-md bg-[#121218] border border-[#D4AF37]/40 rounded-2xl shadow-lg p-5 sm:p-7 my-auto"
            >
              <div className="text-center space-y-2 mb-5">
                <div className="w-12 h-12 rounded-2xl bg-[#1C1A13] border border-[#D4AF37]/50 flex items-center justify-center mx-auto text-[#D4AF37]">
                  <Phone className="w-6 h-6" />
                </div>
                <h3 className="text-base sm:text-lg font-bold text-neutral-100">
                  {mode === 'login' ? 'تسجيل الدخول برقم الهاتف' : 'إنشاء حساب جديد برقم الهاتف'}
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {reason ? (
                    <span className="text-[#E8C96D] font-semibold block">{reason}</span>
                  ) : (
                    'سجل برقم هاتفك وكلمة مرور خاصة بك لمتابعة طلباتك بسهولة بدون بريد إلكتروني'
                  )}
                </p>
              </div>

              {/* Mode Switcher Tabs */}
              <div className="grid grid-cols-2 gap-1.5 p-1 mb-5 rounded-xl bg-[#09090B] border border-[#D4AF37]/30">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`py-2 px-3 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    mode === 'login'
                      ? 'gold-gradient-bg text-black shadow-xs'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>تسجيل الدخول</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`py-2 px-3 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    mode === 'register'
                      ? 'gold-gradient-bg text-black shadow-xs'
                      : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>حساب جديد</span>
                </button>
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

              <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
                {mode === 'register' && (
                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">
                      الاسم الكامل <span className="text-[#D4AF37]">*</span>
                    </label>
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
                )}

                <div>
                  <label className="block text-xs text-neutral-300 font-semibold mb-1">
                    رقم الهاتف <span className="text-[#D4AF37]">*</span>
                  </label>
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

                <div>
                  <label className="block text-xs text-neutral-300 font-semibold mb-1">
                    كلمة المرور <span className="text-[#D4AF37]">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'register' ? 'اختر كلمة مرور (4 خانات فأكثر)' : 'أدخل كلمة المرور'}
                      className="w-full pr-9 pl-10 py-2.5 bg-[#09090B] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-400 outline-none transition-colors text-right"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-[#E8C96D] p-0.5 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 gold-gradient-bg text-black font-extrabold text-xs sm:text-sm rounded-xl hover:brightness-110 active:scale-95 transition-all shadow-[0_4px_20px_rgba(212,175,55,0.28)] cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{mode === 'login' ? 'جاري تسجيل الدخول...' : 'جاري إنشاء الحساب...'}</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>{mode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب ومتابعة التسوق'}</span>
                    </>
                  )}
                </button>
              </form>

              <div className="mt-4 text-center">
                {mode === 'login' ? (
                  <button
                    type="button"
                    onClick={() => switchMode('register')}
                    className="text-xs text-[#E8C96D] hover:underline font-bold cursor-pointer"
                  >
                    زبون جديد؟ اضغط هنا لإنشاء حساب برقم هاتفك
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
                    className="text-xs text-[#E8C96D] hover:underline font-bold cursor-pointer"
                  >
                    لديك حساب مسبقاً؟ اضغط هنا لتسجيل الدخول
                  </button>
                )}
              </div>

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
