import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  ShoppingBag, 
  User as UserIcon, 
  LogOut, 
  Bell, 
  ChevronDown, 
  Package, 
  Sparkles,
  Lock,
  Sun,
  Moon
} from 'lucide-react';
import { User } from '../types';

interface NavbarProps {
  user: User | null;
  cartCount: number;
  siteTheme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  currency?: 'IQD' | 'USD';
  onToggleCurrency?: () => void;
  onOpenCart: () => void;
  onOpenAuth: () => void;
  onOpenMyOrders: () => void;
  onOpenNotifications?: () => void;
  unreadNotificationsCount?: number;
  onLogout: () => void;
  onOpenAdmin?: () => void;
  onToast?: (msg: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  user,
  cartCount,
  siteTheme = 'dark',
  onToggleTheme,
  onOpenCart,
  onOpenAuth,
  onOpenMyOrders,
  onOpenNotifications,
  unreadNotificationsCount = 0,
  onLogout,
  onOpenAdmin,
  onToast
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  // Close dropdown menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
    };
    if (isUserMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isUserMenuOpen]);

  return (
    <header className="sticky top-0 z-40 w-full backdrop-blur-xl bg-[#0A0A0E]/95 border-b border-[#D4AF37]/30 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between">
        
        {/* 1. Brand Wordmark (Right in RTL) */}
        <div className="flex items-center gap-6">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="text-2xl sm:text-3xl font-brand font-bold tracking-widest gold-gradient-text transition-transform hover:scale-105 active:scale-95"
            aria-label="LC Store"
          >
            LC
          </a>
        </div>

        {/* 2. Desktop Navigation Links (Center) */}
        <nav className="hidden md:flex items-center gap-7 text-xs sm:text-sm font-medium">
          <a
            href="#"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="relative py-1 text-[#E8C96D] font-bold hover:text-[#7A5912] transition-colors after:content-[''] after:absolute after:bottom-0 after:right-0 after:w-full after:h-[2px] after:bg-[#D4AF37] after:rounded-full"
          >
            الرئيسية
          </a>
          <a
            href="#catalog"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="relative py-1 text-neutral-400 hover:text-[#E8C96D] transition-colors after:content-[''] after:absolute after:bottom-0 after:right-0 after:w-0 hover:after:w-full after:h-[2px] after:bg-[#D4AF37]/70 after:transition-all after:duration-300"
          >
            معروضات المتجر
          </a>
        </nav>

        {/* 3. Primary Actions (Left in RTL): Clean, Spaced, Uncluttered */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          
          {/* Fixed Always-Visible Admin Portal Button */}
          {onOpenAdmin && (
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.94 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              type="button"
              onClick={onOpenAdmin}
              aria-label="مركز الإدارة"
              title="الدخول إلى مركز الإدارة ولوحة التحكم"
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/50 hover:border-[#D4AF37] text-[#E8C96D] hover:text-[#7A5912] text-[11px] sm:text-xs font-extrabold transition-colors cursor-pointer shadow-xs shrink-0"
            >
              <Lock className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>الإدارة</span>
            </motion.button>
          )}



          {/* Theme Toggle Button (Moon / Sun) */}
          {onToggleTheme && (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              type="button"
              onClick={onToggleTheme}
              aria-label="تبديل مظهر المتجر"
              className="relative p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] text-[#E8C96D] hover:text-[#7A5912] transition-colors cursor-pointer shadow-xs flex items-center justify-center shrink-0"
              title={siteTheme === 'light' ? 'التحويل للوضع الليلي (الأسود)' : 'التحويل للوضع النهاري (الأبيض)'}
            >
              {siteTheme === 'light' ? (
                <Moon className="w-4 h-4 text-[#8A6412]" />
              ) : (
                <Sun className="w-4 h-4 text-[#E8C96D]" />
              )}
            </motion.button>
          )}

          {/* Direct Quick "طلباتي" Button in Navbar when user is logged in */}
          {user && onOpenMyOrders && (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              type="button"
              onClick={onOpenMyOrders}
              aria-label="طلباتي السابقة"
              className="relative p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] text-[#E8C96D] hover:text-[#7A5912] transition-colors cursor-pointer shadow-xs flex items-center justify-center shrink-0"
              title="طلباتي السابقة وتتبع الشحن"
            >
              <Package className="w-4 h-4" />
            </motion.button>
          )}

          {/* Notification Bell Button */}
          {onOpenNotifications && (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.92 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              type="button"
              onClick={onOpenNotifications}
              aria-label="التنبيهات والإشعارات"
              className="relative p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] text-[#E8C96D] hover:text-[#7A5912] transition-colors cursor-pointer shadow-xs shrink-0"
              title="مركز الإشعارات والتنبيهات"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 flex items-center justify-center text-[9px] font-bold text-black gold-gradient-bg rounded-full shadow-md animate-pulse">
                  {unreadNotificationsCount}
                </span>
              )}
            </motion.button>
          )}

          {/* User Account / Profile Dropdown Menu */}
          {user ? (
            <div className="relative" ref={userMenuRef}>
              <motion.button
                whileTap={{ scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                type="button"
                onClick={() => setIsUserMenuOpen(!isUserMenuOpen)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-neutral-100 bg-[#09090B] border border-[#D4AF37]/45 hover:border-[#D4AF37] rounded-xl transition-colors shadow-xs cursor-pointer"
                title="الملف الشخصي والخيارات"
              >
                <div className="w-4 h-4 rounded-full bg-[#1C1A13] border border-[#D4AF37]/40 flex items-center justify-center text-[#E8C96D]">
                  <UserIcon className="w-3 h-3" />
                </div>
                <span className="max-w-[65px] sm:max-w-[95px] truncate font-bold text-[11px] sm:text-xs">
                  {user.name ? user.name.split(' ')[0] : 'ملفي'}
                </span>
                <ChevronDown className={`w-3.5 h-3.5 text-[#E8C96D] transition-transform duration-300 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
              </motion.button>

              {/* Floating Luxury User Menu Dropdown */}
              <AnimatePresence>
                {isUserMenuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 6, scale: 0.95 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 350 }}
                    dir="rtl"
                    className="absolute left-0 mt-2 w-56 rounded-2xl bg-[#121218] border border-[#D4AF37]/50 shadow-[0_20px_50px_rgba(0,0,0,0.14)] p-2 z-50 text-right space-y-1"
                  >
                    {/* User Info Header */}
                    <div className="p-2.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 mb-1 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="w-3 h-3 text-[#D4AF37]" />
                        <span className="text-xs font-extrabold text-neutral-100 truncate">{user.name}</span>
                      </div>
                      {user.phone && (
                        <p className="text-[10px] text-[#E8C96D] font-mono font-bold" dir="ltr">
                          {user.phone}
                        </p>
                      )}
                    </div>

                    {/* Orders Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onOpenMyOrders();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-neutral-300 hover:text-neutral-950 hover:bg-[#09090B] rounded-xl transition-colors cursor-pointer text-right"
                    >
                      <Package className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>طلباتي السابقة وتتبع الشحن</span>
                    </button>

                    {/* Notifications Center Button */}
                    {onOpenNotifications && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          onOpenNotifications();
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-semibold text-neutral-300 hover:text-neutral-950 hover:bg-[#09090B] rounded-xl transition-colors cursor-pointer text-right"
                      >
                        <div className="flex items-center gap-2">
                          <Bell className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>مركز الإشعارات والتنبيهات</span>
                        </div>
                        {unreadNotificationsCount > 0 && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-full bg-[#D4AF37] text-black font-bold">
                            {unreadNotificationsCount}
                          </span>
                        )}
                      </button>
                    )}

                    {/* Theme Switcher Button with Orders and Notifications */}
                    {onToggleTheme && (
                      <button
                        type="button"
                        onClick={() => {
                          onToggleTheme();
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-semibold text-neutral-300 hover:text-neutral-950 hover:bg-[#09090B] rounded-xl transition-colors cursor-pointer text-right"
                      >
                        <div className="flex items-center gap-2">
                          {siteTheme === 'light' ? (
                            <Moon className="w-3.5 h-3.5 text-[#8A6412]" />
                          ) : (
                            <Sun className="w-3.5 h-3.5 text-[#D4AF37]" />
                          )}
                          <span>مظهر المتجر: {siteTheme === 'light' ? 'الوضع الأبيض' : 'الوضع الأسود'}</span>
                        </div>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#1C1A13] text-[#E8C96D] border border-[#D4AF37]/35 font-bold">
                          {siteTheme === 'light' ? '🌙 أسود' : '☀️ أبيض'}
                        </span>
                      </button>
                    )}

                    <div className="h-[1px] bg-[#D4AF37]/20 my-1" />

                    {/* Logout Button */}
                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-red-600 hover:text-red-300 hover:bg-red-950/60 rounded-xl transition-colors cursor-pointer text-right"
                    >
                      <LogOut className="w-3.5 h-3.5 text-red-500" />
                      <span>تسجيل الخروج من الحساب</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.95 }}
              transition={{ type: 'spring', stiffness: 400, damping: 20 }}
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] sm:text-xs font-bold text-neutral-100 bg-[#09090B] border border-[#D4AF37]/45 hover:border-[#D4AF37] rounded-xl hover:text-[#E8C96D] transition-colors shadow-xs cursor-pointer"
              title="تسجيل الدخول / فتح الحساب"
            >
              <UserIcon className="w-3.5 h-3.5 text-[#E8C96D]" />
              <span className="hidden sm:inline">حسابي / تسجيل الدخول</span>
              <span className="sm:hidden font-bold">دخول</span>
            </motion.button>
          )}

          {/* Shopping Bag Drawer Button */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.93 }}
            transition={{ type: 'spring', stiffness: 400, damping: 20 }}
            type="button"
            onClick={onOpenCart}
            aria-label="حقيبة التسوق"
            className="relative p-2 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/50 text-[#E8C96D] hover:border-[#D4AF37] transition-colors cursor-pointer shadow-xs"
          >
            <ShoppingBag className="w-4 h-4 text-[#E8C96D]" />
            <AnimatePresence>
              {cartCount > 0 && (
                <motion.span
                  key={cartCount}
                  initial={{ scale: 0.4, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.4, opacity: 0 }}
                  transition={{ type: 'spring', stiffness: 450, damping: 16 }}
                  className="absolute -top-1.5 -left-1.5 w-4.5 h-4.5 flex items-center justify-center text-[9.5px] font-extrabold text-black gold-gradient-bg rounded-full shadow-md"
                >
                  {cartCount}
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>

        </div>

      </div>
    </header>
  );
};
