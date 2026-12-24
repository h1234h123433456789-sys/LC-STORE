import React, { useState, useRef, useEffect, useMemo } from 'react';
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
  Moon,
  Search,
  X,
  ArrowLeft
} from 'lucide-react';
import { User, Product } from '../types';
import { formatPrice } from '../utils/formatters';
import { getOptimizedImageUrl } from '../utils/imageCompressor';

interface NavbarProps {
  user: User | null;
  cartCount: number;
  siteTheme?: 'dark' | 'light';
  onToggleTheme?: () => void;
  currency?: 'IQD' | 'USD';
  onToggleCurrency?: () => void;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
  onSearchSubmit?: () => void;
  searchProducts?: Product[];
  onSelectSearchProduct?: (product: Product) => void;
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
  searchQuery = '',
  onSearchChange,
  onSearchSubmit,
  searchProducts = [],
  onSelectSearchProduct,
  onOpenCart,
  onOpenAuth,
  onOpenMyOrders,
  onOpenNotifications,
  unreadNotificationsCount = 0,
  onLogout,
  onOpenAdmin
}) => {
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const searchPanelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Close dropdown menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false);
      }
      if (searchPanelRef.current && !searchPanelRef.current.contains(event.target as Node)) {
        setIsSearchOpen(false);
      }
    };
    if (isUserMenuOpen || isSearchOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isUserMenuOpen, isSearchOpen]);

  useEffect(() => {
    if (isSearchOpen) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [isSearchOpen]);

  const quickSearchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return searchProducts
      .filter((p) => {
        if (!p) return false;
        const name = (p.name || '').toLowerCase();
        const cat = (p.categoryLabel || p.category || '').toLowerCase();
        const desc = (p.shortDesc || p.description || '').toLowerCase();
        return name.includes(q) || cat.includes(q) || desc.includes(q);
      })
      .slice(0, 6);
  }, [searchProducts, searchQuery]);

  const handleSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSearchOpen(false);
    onSearchSubmit?.();
  };

  return (
    <header
      ref={searchPanelRef}
      className="sticky top-0 z-40 w-full bg-[#0A0A0E]/95 border-b border-[#D4AF37]/25 shadow-xs"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-2">
        
        {/* 1. Brand Wordmark (Right in RTL) */}
        <div className="flex items-center gap-6 shrink-0">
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
            className="relative py-1 text-[#E8C96D] font-bold transition-colors after:content-[''] after:absolute after:bottom-0 after:right-0 after:w-full after:h-[2px] after:bg-[#D4AF37] after:rounded-full"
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

        {/* 3. Clean, Uncluttered Action Icons (Left in RTL) */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          
          {/* Top Search Icon Button (Second quick access to search) */}
          {onSearchChange && (
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={() => {
                setIsUserMenuOpen(false);
                setIsSearchOpen((prev) => !prev);
              }}
              aria-label="البحث عن منتج"
              title="بحث سريع في المنتجات"
              className={`relative p-2 rounded-xl border transition-colors cursor-pointer shrink-0 flex items-center justify-center ${
                isSearchOpen || searchQuery.trim().length > 0
                  ? 'bg-[#1C1A13] border-[#D4AF37] text-[#E8C96D]'
                  : 'bg-[#09090B] border-[#D4AF37]/30 hover:border-[#D4AF37] text-[#E8C96D]'
              }`}
            >
              {isSearchOpen ? <X className="w-4 h-4" /> : <Search className="w-4 h-4" />}
              {!isSearchOpen && searchQuery.trim().length > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#D4AF37]" />
              )}
            </motion.button>
          )}

          {/* Theme Toggle (Desktop / Tablet direct icon; mobile inside account menu) */}
          {onToggleTheme && (
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={onToggleTheme}
              aria-label="تبديل مظهر المتجر"
              className="hidden sm:flex relative p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 hover:border-[#D4AF37] text-[#E8C96D] transition-colors cursor-pointer items-center justify-center shrink-0"
              title={siteTheme === 'light' ? 'التحويل للوضع الليلي' : 'التحويل للوضع النهاري'}
            >
              {siteTheme === 'light' ? (
                <Moon className="w-4 h-4 text-[#8A6412]" />
              ) : (
                <Sun className="w-4 h-4 text-[#E8C96D]" />
              )}
            </motion.button>
          )}

          {/* Quick My Orders Button (Desktop only; mobile inside user dropdown) */}
          {user && onOpenMyOrders && (
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={onOpenMyOrders}
              aria-label="طلباتي السابقة"
              className="hidden md:flex relative p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 hover:border-[#D4AF37] text-[#E8C96D] transition-colors cursor-pointer items-center justify-center shrink-0"
              title="طلباتي السابقة وتتبع الشحن"
            >
              <Package className="w-4 h-4" />
            </motion.button>
          )}

          {/* Notification Bell Button */}
          {onOpenNotifications && (
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={onOpenNotifications}
              aria-label="التنبيهات والإشعارات"
              className="relative p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/30 hover:border-[#D4AF37] text-[#E8C96D] transition-colors cursor-pointer shrink-0 flex items-center justify-center"
              title="مركز الإشعارات والتنبيهات"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 flex items-center justify-center text-[9px] font-bold text-black gold-gradient-bg rounded-full shadow-md">
                  {unreadNotificationsCount}
                </span>
              )}
            </motion.button>
          )}

          {/* Admin Portal Button (Compact icon on mobile, label on larger screens) */}
          {onOpenAdmin && (
            <motion.button
              whileTap={{ scale: 0.92 }}
              type="button"
              onClick={onOpenAdmin}
              aria-label="مركز الإدارة"
              title="الدخول إلى مركز الإدارة ولوحة التحكم"
              className="flex items-center justify-center gap-1 p-2 sm:px-2.5 sm:py-1.5 rounded-xl bg-[#1C1A13] hover:bg-[#242430] border border-[#D4AF37]/45 hover:border-[#D4AF37] text-[#E8C96D] text-xs font-extrabold transition-colors cursor-pointer shrink-0"
            >
              <Lock className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#D4AF37]" />
              <span className="hidden sm:inline">الإدارة</span>
            </motion.button>
          )}

          {/* User Account / Profile Dropdown Menu */}
          {user ? (
            <div className="relative" ref={userMenuRef}>
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => {
                  setIsSearchOpen(false);
                  setIsUserMenuOpen(!isUserMenuOpen);
                }}
                className="flex items-center gap-1 p-2 sm:px-2.5 sm:py-1.5 text-xs font-semibold text-neutral-100 bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] rounded-xl transition-colors cursor-pointer shrink-0"
                title="الملف الشخصي والخيارات"
                aria-label="الملف الشخصي"
              >
                <UserIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#E8C96D]" />
                <span className="hidden sm:inline max-w-[90px] truncate font-bold text-xs">
                  {user.name ? user.name.split(' ')[0] : 'ملفي'}
                </span>
                <ChevronDown className={`hidden sm:block w-3.5 h-3.5 text-[#E8C96D] transition-transform duration-200 ${isUserMenuOpen ? 'rotate-180' : ''}`} />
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
                    className="absolute left-0 mt-2 w-56 rounded-2xl bg-[#121218] border border-[#D4AF37]/50 shadow-[0_20px_50px_rgba(0,0,0,0.2)] p-2 z-50 text-right space-y-1"
                  >
                    <div className="p-2.5 rounded-xl bg-[#09090B] border border-[#D4AF37]/25 mb-1 space-y-0.5">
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

                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onOpenMyOrders();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-neutral-200 hover:bg-[#09090B] rounded-xl transition-colors cursor-pointer text-right"
                    >
                      <Package className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>طلباتي السابقة وتتبع الشحن</span>
                    </button>

                    {onOpenNotifications && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsUserMenuOpen(false);
                          onOpenNotifications();
                        }}
                        className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-semibold text-neutral-200 hover:bg-[#09090B] rounded-xl transition-colors cursor-pointer text-right"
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

                    {onToggleTheme && (
                      <button
                        type="button"
                        onClick={() => onToggleTheme()}
                        className="w-full flex items-center justify-between px-2.5 py-2 text-xs font-semibold text-neutral-200 hover:bg-[#09090B] rounded-xl transition-colors cursor-pointer text-right"
                      >
                        <div className="flex items-center gap-2">
                          {siteTheme === 'light' ? (
                            <Moon className="w-3.5 h-3.5 text-[#8A6412]" />
                          ) : (
                            <Sun className="w-3.5 h-3.5 text-[#D4AF37]" />
                          )}
                          <span>مظهر المتجر: {siteTheme === 'light' ? 'الوضع الأبيض' : 'الوضع الأسود'}</span>
                        </div>
                      </button>
                    )}

                    <div className="h-[1px] bg-[#D4AF37]/20 my-1" />

                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 text-xs font-semibold text-red-500 hover:text-red-300 hover:bg-red-950/60 rounded-xl transition-colors cursor-pointer text-right"
                    >
                      <LogOut className="w-3.5 h-3.5 text-red-500" />
                      <span>تسجيل الخروج</span>
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <motion.button
              whileTap={{ scale: 0.94 }}
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-1 p-2 sm:px-3 sm:py-1.5 text-xs font-bold text-neutral-100 bg-[#09090B] border border-[#D4AF37]/35 hover:border-[#D4AF37] rounded-xl hover:text-[#E8C96D] transition-colors cursor-pointer shrink-0"
              title="تسجيل الدخول / فتح الحساب"
              aria-label="تسجيل الدخول"
            >
              <UserIcon className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-[#E8C96D]" />
              <span className="hidden sm:inline">دخول</span>
            </motion.button>
          )}

          {/* Shopping Bag Drawer Button */}
          <motion.button
            whileTap={{ scale: 0.92 }}
            type="button"
            onClick={onOpenCart}
            aria-label="حقيبة التسوق"
            className="relative p-2 rounded-xl bg-[#1C1A13] border border-[#D4AF37]/50 text-[#E8C96D] hover:border-[#D4AF37] transition-colors cursor-pointer shrink-0 flex items-center justify-center"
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

      {/* Expandable Top Quick Search Bar Panel */}
      <AnimatePresence>
        {isSearchOpen && onSearchChange && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="border-t border-[#D4AF37]/25 bg-[#121218] shadow-lg"
          >
            <div className="max-w-3xl mx-auto px-3 sm:px-6 py-3 space-y-2.5">
              <form onSubmit={handleSubmitSearch} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#D4AF37] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    placeholder="ابحث عن اسم منتج أو قسم..."
                    className="w-full pr-9 pl-8 py-2 text-xs sm:text-sm bg-[#09090B] border border-[#D4AF37]/40 focus:border-[#D4AF37] rounded-xl text-neutral-100 placeholder-neutral-400 outline-none text-right"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      aria-label="مسح البحث"
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-100 p-0.5 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-xl gold-gradient-bg text-black text-xs font-extrabold hover:brightness-110 transition cursor-pointer shrink-0"
                >
                  بحث
                </button>
              </form>

              {/* Live Instant Results */}
              {searchQuery.trim().length > 0 && (
                <div className="space-y-1.5">
                  {quickSearchMatches.length > 0 ? (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto">
                        {quickSearchMatches.map((prod) => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => {
                              setIsSearchOpen(false);
                              onSelectSearchProduct?.(prod);
                            }}
                            className="flex items-center gap-2.5 p-2 rounded-xl bg-[#09090B] border border-[#D4AF37]/20 hover:border-[#D4AF37]/60 text-right transition cursor-pointer"
                          >
                            <img
                              src={getOptimizedImageUrl(prod.image, 96, 75)}
                              alt={prod.name}
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="w-10 h-10 object-contain rounded-lg bg-[#121218] p-0.5 border border-[#D4AF37]/20 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-bold text-neutral-100 truncate">
                                {prod.name}
                              </div>
                              <div className="text-[11px] font-mono font-bold text-[#E8C96D] mt-0.5">
                                {formatPrice(prod.priceUSD, 'IQD')}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsSearchOpen(false);
                          onSearchSubmit?.();
                        }}
                        className="w-full py-1.5 text-[11px] font-bold text-[#E8C96D] hover:underline flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <span>عرض كل النتائج بالمتجر</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <div className="py-3 text-center text-xs text-neutral-400">
                      لا توجد منتجات مطابقة للبحث حالياً
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
