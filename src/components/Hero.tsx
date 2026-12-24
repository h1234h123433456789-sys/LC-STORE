import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles, ShieldCheck, Truck, Banknote, ArrowLeft } from 'lucide-react';
import { FreeShippingConfig } from '../types';
import { formatPrice } from '../utils/formatters';

interface HeroProps {
  onExploreClick: () => void;
  hasProducts: boolean;
  freeShippingConfig?: FreeShippingConfig;
}

export const Hero: React.FC<HeroProps> = ({ onExploreClick, hasProducts, freeShippingConfig }) => {
  const isPromoActive = Boolean(freeShippingConfig?.enabled && (freeShippingConfig?.minOrderAmountIQD || 0) > 0);
  const minAmount = freeShippingConfig?.minOrderAmountIQD || 50000;

  return (
    <section className="relative z-10 w-full border-b border-[#D4AF37]/20 bg-transparent shrink-0 overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-5">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 lg:gap-5 items-center">
          
          {/* Text & Brand Statement */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            className="lg:col-span-7 space-y-2.5 text-right"
          >
            {/* Top Badges Row: Clean & Focused */}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <div className="hidden sm:inline-flex items-center gap-1.5 text-[10px] font-bold text-[#E8C96D] px-2.5 py-1 rounded-full bg-[#1C1A13] border border-[#D4AF37]/40">
                <Sparkles className="w-3 h-3 text-[#D4AF37]" />
                <span>المتجر الرسمي المعتمد</span>
              </div>

              {isPromoActive && (
                <div className="inline-flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold text-emerald-300 px-2.5 py-1 rounded-full bg-emerald-950/60 border border-emerald-500/40">
                  <Truck className="w-3 h-3 text-emerald-400" />
                  <span>توصيل مجاني للطلبات فوق <strong className="font-mono">{formatPrice(minAmount, 'IQD')}</strong></span>
                </div>
              )}
            </div>

            {/* Headline & Short Description */}
            <div className="space-y-1">
              <h1 className="text-lg sm:text-2xl lg:text-3xl font-extrabold leading-snug text-neutral-100 tracking-tight">
                أهلاً بكم في متجر <span className="gold-gradient-text font-brand">LC</span>
              </h1>
              <p className="text-[11px] sm:text-xs text-neutral-400 leading-relaxed max-w-xl">
                شحن سريع لكافة محافظات العراق والدفع نقداً عند الاستلام.
              </p>
            </div>

            {/* Single Clean Primary CTA */}
            <div className="flex items-center gap-2 pt-0.5">
              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={onExploreClick}
                className="px-4 py-2 text-xs font-extrabold text-black gold-gradient-bg rounded-xl hover:brightness-110 transition-colors flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <span>{hasProducts ? 'تصفح المعروضات الآن' : 'استعراض المتجر'}</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </motion.button>
            </div>

            {/* Compact Single-Line Trust Strip */}
            <div className="pt-1.5 grid grid-cols-3 gap-1.5 sm:gap-2">
              <div className="px-2 py-2 rounded-xl bg-[#121218] border border-[#D4AF37]/20 flex flex-col sm:flex-row items-center justify-center sm:justify-start text-center sm:text-right gap-1 sm:gap-2">
                <Banknote className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-neutral-100 text-[10px] sm:text-[11px] leading-tight truncate">الدفع عند الاستلام</div>
                  <div className="hidden sm:block text-[9.5px] text-neutral-400 leading-tight truncate mt-0.5">نقداً للمندوب</div>
                </div>
              </div>

              <div className="px-2 py-2 rounded-xl bg-[#121218] border border-[#D4AF37]/20 flex flex-col sm:flex-row items-center justify-center sm:justify-start text-center sm:text-right gap-1 sm:gap-2">
                <Truck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-neutral-100 text-[10px] sm:text-[11px] leading-tight truncate">توصيل لكل العراق</div>
                  <div className="hidden sm:block text-[9.5px] text-neutral-400 leading-tight truncate mt-0.5">شحن سريع لباب بيتك</div>
                </div>
              </div>

              <div className="px-2 py-2 rounded-xl bg-[#121218] border border-[#D4AF37]/20 flex flex-col sm:flex-row items-center justify-center sm:justify-start text-center sm:text-right gap-1 sm:gap-2">
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                <div className="min-w-0">
                  <div className="font-bold text-neutral-100 text-[10px] sm:text-[11px] leading-tight truncate">جودة مضمونة</div>
                  <div className="hidden sm:block text-[9.5px] text-neutral-400 leading-tight truncate mt-0.5">منتجات مختارة بعناية</div>
                </div>
              </div>
            </div>

          </motion.div>

          {/* Desktop-Only Brand Card (Hidden on Mobile to Reduce Clutter) */}
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 250, damping: 24, delay: 0.06 }}
            className="hidden lg:flex lg:col-span-5 relative items-center justify-end"
          >
            <div className="relative w-full max-w-[320px] rounded-2xl bg-[#121218] border border-[#D4AF37]/40 shadow-[0_14px_38px_rgba(212,175,55,0.08)] p-4 flex flex-col items-center justify-between space-y-2.5 overflow-hidden group">
              <div className="absolute top-2.5 right-2.5 w-3 h-3 border-t-2 border-r-2 border-[#D4AF37] rounded-tr-xs" />
              <div className="absolute top-2.5 left-2.5 w-3 h-3 border-t-2 border-l-2 border-[#D4AF37] rounded-tl-xs" />
              <div className="absolute bottom-2.5 right-2.5 w-3 h-3 border-b-2 border-r-2 border-[#D4AF37] rounded-br-xs" />
              <div className="absolute bottom-2.5 left-2.5 w-3 h-3 border-b-2 border-l-2 border-[#D4AF37] rounded-bl-xs" />

              <div className="flex items-center gap-3.5 py-1">
                <div className="relative shrink-0">
                  <div className="w-14 h-14 rounded-2xl bg-[#09090B] border-2 border-[#D4AF37] flex items-center justify-center shadow-[0_0_24px_rgba(212,175,55,0.14)] transition-transform duration-300 group-hover:scale-105">
                    <span className="text-3xl font-brand font-extrabold gold-gradient-text tracking-wider">
                      LC
                    </span>
                  </div>
                </div>
                <div className="text-right space-y-0.5">
                  <div className="text-sm font-extrabold text-neutral-100">متجر LC الرسمي</div>
                  <div className="text-[10px] text-neutral-400 leading-snug">الأصالة والجودة في كل تفصيلة</div>
                </div>
              </div>

              <div className="w-full pt-2 border-t border-[#D4AF37]/20 flex items-center justify-between text-[10px] text-neutral-400">
                <span className="flex items-center gap-1 text-[#E8C96D] font-bold">
                  <Banknote className="w-3 h-3 text-[#D4AF37]" />
                  <span>دفع كاش عند الاستلام</span>
                </span>
                <span>كافة المحافظات</span>
              </div>
            </div>
          </motion.div>

        </div>
      </div>
    </section>
  );
};
