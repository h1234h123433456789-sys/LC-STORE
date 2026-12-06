import React, { useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, Phone, Lock, User as UserIcon, CheckCircle2, AlertCircle, Shield, Eye, EyeOff, Sparkles, UserPlus, LogIn, ArrowRight } from 'lucide-react';
import { User } from '../types';
import { registerUserInFirestore, loginUserFromFirestore } from '../lib/firebase';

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
  const [activeTab, setActiveTab] = useState<'register' | 'login'>('register');
  const mainScrollRef = useRef<HTMLElement>(null);

  // Register fields
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  // Login fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const showFormError = (msg: string) => {
    setError(msg);
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const cleanInvisibleChars = (val: string) =>
    val.replace(/[\s\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]+/g, '');

  const normalizeDigits = (val: string) =>
    val
      .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

  const validateEmail = (val: string) => {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(cleanInvisibleChars(String(val)));
  };

  const validatePhone = (val: string) => {
    const cleaned = normalizeDigits(val).replace(/[\s\-\(\)]/g, '');
    return cleaned.length >= 8;
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const cleanName = regName.trim();
    const cleanPhone = normalizeDigits(regPhone).trim();
    const cleanEmail = cleanInvisibleChars(regEmail);

    if (!cleanName) {
      showFormError('يرجى كتابة الاسم الكامل بشكل واضح');
      return;
    }
    if (!cleanPhone || !validatePhone(cleanPhone)) {
      showFormError('يرجى إدخال رقم هاتف صحيح يتكون من 8 أرقام على الأقل');
      return;
    }
    if (!cleanEmail || !validateEmail(cleanEmail)) {
      showFormError('يرجى إدخال بريد إلكتروني صحيح وموثق');
      return;
    }
    if (!regPassword || regPassword.length < 4) {
      showFormError('رمز المرور السري يجب أن يتكون من 4 خانات على الأقل');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      showFormError('رمز المرور وتأكيده غير متطابقين، يرجى إعادة التحقق');
      return;
    }

    setIsSubmitting(true);
    try {
      const newUser = await registerUserInFirestore({
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        password: regPassword
      });

      setSuccessMsg('تم إنشاء حسابك وتأكيده بنجاح!');
      setTimeout(() => {
        onLoginSuccess(newUser);
        onClose();
      }, 900);
    } catch (err: any) {
      setError(err.message || 'حدث خطأ أثناء إنشاء الحساب، يرجى المحاولة لاحقاً');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const cleanId = loginIdentifier.trim();
    if (!cleanId) {
      setError('يرجى كتابة البريد الإلكتروني أو رقم الهاتف');
      return;
    }
    if (!loginPassword) {
      setError('يرجى كتابة رمز المرور السري لحسابك');
      return;
    }

    setIsSubmitting(true);
    try {
      const user = await loginUserFromFirestore({ emailOrPhone: cleanId, password: loginPassword });
      setSuccessMsg('تم تسجيل دخولك بنجاح! مرحباً بك');
      setTimeout(() => {
        onLoginSuccess(user);
        onClose();
      }, 800);
    } catch (err: any) {
      setError(err.message || 'فشل تسجيل الدخول، يرجى التأكد من البيانات');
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
          <header className="sticky top-0 z-30 w-full bg-[#0A0A0E]/95 backdrop-blur-md border-b border-[#D4AF37]/30 px-4 sm:px-8 py-3 flex items-center justify-between shrink-0 shadow-[0_4px_20px_rgba(0,0,0,0.65)]">
            <div className="flex items-center gap-3">
              <button
                onClick={onClose}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#14141B] hover:bg-[#1D1D26] border border-[#D4AF37]/45 text-[#E8C96D] font-bold text-xs transition-all cursor-pointer active:scale-95"
              >
                <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
                <span>العودة للمتجر</span>
              </button>
            </div>

            <div className="text-sm font-bold text-white flex items-center gap-2">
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
              className="relative w-full max-w-md bg-[#121218] border border-[#D4AF37]/40 rounded-2xl shadow-[0_16px_50px_rgba(0,0,0,0.75)] p-5 sm:p-7 my-auto"
            >
              
              {/* Header */}
              <div className="text-center space-y-1.5 mb-5">
                <h3 className="text-base sm:text-lg font-bold text-white">
                  {activeTab === 'register' ? 'إنشاء حساب جديد محمي برمز سري' : 'تسجيل الدخول إلى حسابك'}
                </h3>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {reason ? (
                    <span className="text-[#E8C96D] font-semibold block">{reason}</span>
                  ) : (
                    'سجل حسابك لحفظ طلبيتك ومتابعة حالة التوصيل فوراً'
                  )}
                </p>
              </div>

              {/* Toggle Tabs */}
              <div className="flex rounded-xl bg-[#181820] p-1 border border-[#D4AF37]/30 mb-5 relative">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('register');
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className={`relative flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeTab === 'register'
                      ? 'text-black'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {activeTab === 'register' && (
                    <motion.div
                      layoutId="authModalActiveTab"
                      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                      className="absolute inset-0 rounded-lg gold-gradient-bg shadow-sm"
                    />
                  )}
                  <UserPlus className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">حساب جديد</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('login');
                    setError(null);
                    setSuccessMsg(null);
                  }}
                  className={`relative flex-1 py-2 text-xs font-bold rounded-lg transition-colors flex items-center justify-center gap-1.5 cursor-pointer ${
                    activeTab === 'login'
                      ? 'text-black'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {activeTab === 'login' && (
                    <motion.div
                      layoutId="authModalActiveTab"
                      transition={{ type: 'spring', stiffness: 380, damping: 28 }}
                      className="absolute inset-0 rounded-lg gold-gradient-bg shadow-sm"
                    />
                  )}
                  <LogIn className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">تسجيل دخول</span>
                </button>
              </div>

              {/* Messages */}
              {error && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 p-3 bg-red-950/60 border border-red-500/40 rounded-xl text-xs text-red-200 font-semibold flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{error}</span>
                </motion.div>
              )}

              {successMsg && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-4 p-3 bg-emerald-950/60 border border-emerald-500/40 rounded-xl text-xs text-emerald-200 font-semibold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{successMsg}</span>
                </motion.div>
              )}

              {/* Form with smooth tab transition */}
              {activeTab === 'register' ? (
                <motion.form
                  key="register-form"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  onSubmit={handleRegister}
                  noValidate
                  className="space-y-3"
                >
                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">الاسم الكامل *</label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="مثال: علي الحسين"
                        className="w-full pr-9 pl-3 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors"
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
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                        placeholder="0770XXXXXXX"
                        className="w-full pr-9 pl-3 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors text-right"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">البريد الإلكتروني *</label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="email"
                        inputMode="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        dir="ltr"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(cleanInvisibleChars(e.target.value))}
                        placeholder="yourname@gmail.com"
                        className="w-full pr-9 pl-3 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors text-right"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs text-neutral-300 font-semibold mb-1">رمز المرور *</label>
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="••••"
                        className="w-full px-3 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors text-center font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-neutral-300 font-semibold mb-1">تأكيد الرمز *</label>
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="••••"
                        className="w-full px-3 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors text-center font-mono"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 gold-gradient-bg text-black font-bold text-xs rounded-xl hover:brightness-110 active:scale-95 transition-all shadow-[0_4px_20px_rgba(212,175,55,0.3)] mt-2 cursor-pointer flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <span>جاري إنشاء الحساب...</span>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4 fill-black" />
                        <span>إنشاء حساب موثق فوري</span>
                      </>
                    )}
                  </button>
                </motion.form>
              ) : (
                <motion.form
                  key="login-form"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  onSubmit={handleLogin}
                  noValidate
                  className="space-y-4"
                >
                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">البريد الإلكتروني أو رقم الهاتف</label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        required
                        value={loginIdentifier}
                        onChange={(e) => setLoginIdentifier(e.target.value)}
                        placeholder="بريدك أو رقم هاتفك"
                        className="w-full pr-9 pl-3 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors text-right"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 font-semibold mb-1">رمز المرور السري</label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                      <input
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••"
                        className="w-full pr-9 pl-9 py-2.5 bg-[#181820] border border-[#D4AF37]/30 focus:border-[#D4AF37] rounded-xl text-base sm:text-xs text-neutral-100 placeholder-neutral-500 outline-none transition-colors text-center font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword(!showLoginPassword)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3.5 gold-gradient-bg text-black font-bold text-xs rounded-xl hover:brightness-110 active:scale-95 transition-all shadow-[0_4px_20px_rgba(212,175,55,0.3)] mt-2 cursor-pointer flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <span>جاري تسجيل الدخول...</span>
                    ) : (
                      <>
                        <LogIn className="w-4 h-4" />
                        <span>تسجيل الدخول للحساب</span>
                      </>
                    )}
                  </button>
                </motion.form>
              )}

              <div className="mt-5 pt-4 border-t border-[#D4AF37]/20 text-center text-[11px] text-neutral-400 flex items-center justify-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>بياناتك محمية ومحفوظة بأمان بمتجر LC</span>
              </div>
            </motion.div>
          </main>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
