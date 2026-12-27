import React, { useState, useMemo } from 'react';
import { Eye, ShoppingBag, Zap, Maximize2, Images, Package } from 'lucide-react';
import { Product, FreeShippingConfig, getProductVariants } from '../types';
import { formatPrice } from '../utils/formatters';
import { getOptimizedImageUrl } from '../utils/imageCompressor';
import { ImageLightboxModal } from './ImageLightboxModal';

interface ProductCardProps {
  product: Product;
  currency: 'USD' | 'IQD';
  freeShippingConfig?: FreeShippingConfig;
  index?: number;
  onQuickView: (product: Product) => void;
  onAddToCart: (product: Product, selectedOption?: string) => void;
  onBuyNow: (product: Product, selectedOption?: string) => void;
  onOpenZoom?: (images: string[], initialIndex: number, title: string) => void;
}

const ProductCardComponent: React.FC<ProductCardProps> = ({
  product,
  currency,
  freeShippingConfig,
  onQuickView,
  onAddToCart,
  onBuyNow,
  onOpenZoom
}) => {
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);

  const variants = useMemo(() => getProductVariants(product), [product]);
  const firstAvailableVariant = variants.find((v) => v.stockCount > 0) || variants[0];

  const [selectedOption, setSelectedOption] = useState<string>(() => firstAvailableVariant?.name || '');

  // Keep selectedOption valid if product options change
  const activeVariant =
    variants.length > 0
      ? variants.find((v) => v.name === selectedOption) || firstAvailableVariant
      : undefined;

  const effectiveSelectedOption = activeVariant?.name;

  // Build complete image list including variant images
  const imagesList = useMemo(() => {
    const baseImages = product.images && product.images.length > 0 ? product.images : [product.image];
    return Array.from(
      new Set([
        ...baseImages,
        ...variants.map((v) => v.image).filter((img): img is string => Boolean(img && img.trim()))
      ])
    );
  }, [product.images, product.image, variants]);

  // Switch displayed card image immediately if the selected variant has a linked image
  const displayedImage = activeVariant?.image || product.image;
  const optimizedCardImage = getOptimizedImageUrl(displayedImage, 480, 75);

  const isFreeShippingPromoActive = Boolean(freeShippingConfig?.enabled && (freeShippingConfig?.minOrderAmountIQD || 0) > 0);

  const totalProductStock =
    variants.length > 0
      ? variants.reduce((sum, v) => sum + Math.max(0, v.stockCount), 0)
      : product.inStock === false
      ? 0
      : typeof product.stockCount === 'number'
      ? Math.max(0, product.stockCount)
      : 10;

  const stockCount = activeVariant ? Math.max(0, activeVariant.stockCount) : totalProductStock;
  const isEntireProductOutOfStock = totalProductStock <= 0;
  const isSelectedOptionOutOfStock = stockCount <= 0;

  const handleOpenLightbox = (e: React.MouseEvent) => {
    e.stopPropagation();
    const initialIdx = Math.max(0, imagesList.indexOf(displayedImage));
    if (onOpenZoom) {
      onOpenZoom(imagesList, initialIdx, product.name);
    } else {
      setIsLightboxOpen(true);
    }
  };

  return (
    <>
      <div
        onClick={() => onQuickView(product)}
        className="perf-card group relative flex flex-col bg-[#121218] rounded-2xl border border-[#D4AF37]/30 hover:border-[#D4AF37]/80 transition-colors duration-200 overflow-hidden cursor-pointer shadow-xs md:hover:-translate-y-0.5 md:transition-transform"
      >
        {/* Product Image Stage (Compact & Proportional) */}
        <div className="relative w-full aspect-[4/3] max-h-[185px] sm:max-h-[200px] bg-transparent overflow-hidden flex items-center justify-center p-2.5 border-b border-[#D4AF37]/20">
          <img
            src={optimizedCardImage}
            alt={product.name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className={`w-full h-full object-contain object-center md:transition-transform md:duration-300 md:ease-out md:group-hover:scale-105 ${isEntireProductOutOfStock ? 'opacity-50 grayscale-[45%]' : ''}`}
          />

          {/* Top-Right Category Label */}
          <div className="absolute top-2.5 right-2.5 text-[10px] font-bold tracking-wide text-[#E8C96D] bg-[#0A0A0E]/92 px-2 py-0.5 rounded-md border border-[#D4AF37]/40 shadow-xs">
            {product.categoryLabel}
          </div>

          {/* Out of stock overlay badge */}
          {isEntireProductOutOfStock && (
            <div className="absolute inset-0 bg-black/65 flex items-center justify-center z-10 pointer-events-none">
              <span className="px-3 py-1 rounded-full bg-red-950/85 text-red-300 text-xs font-extrabold shadow-sm border border-red-500/40">
                نفذت الكمية من المخزون
              </span>
            </div>
          )}

          {/* Multi-image badge if product has multiple photos */}
          {imagesList.length > 1 && (
            <div className="absolute bottom-2 right-2.5 z-10 flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#0A0A0E]/92 border border-[#D4AF37]/40 text-[9.5px] font-mono text-[#E8C96D] font-bold shadow-xs">
              <Images className="w-2.5 h-2.5 text-[#D4AF37]" />
              <span>{imagesList.length} صور</span>
            </div>
          )}

          {/* Fullscreen image icon button */}
          <button
            type="button"
            onClick={handleOpenLightbox}
            className="absolute top-2.5 left-2.5 z-10 p-1.5 rounded-lg bg-[#0A0A0E]/92 hover:bg-[#D4AF37] text-[#E8C96D] hover:text-black border border-[#D4AF37]/40 hover:border-[#D4AF37] transition-colors shadow-xs active:scale-90 cursor-pointer"
            title="توسيع ومعاينة الصورة كاملة"
          >
            <Maximize2 className="w-3 h-3" />
          </button>

          {/* Quick View Overlay on Desktop Hover */}
          <div className="absolute inset-0 hidden md:flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-black/70 z-20">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickView(product);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold text-black gold-gradient-bg rounded-lg hover:brightness-110 active:scale-95 transition-all shadow-md cursor-pointer"
            >
              <Eye className="w-3 h-3 fill-black" />
              <span>تفاصيل المنتج</span>
            </button>

            <button
              type="button"
              onClick={handleOpenLightbox}
              className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold text-[#E8C96D] bg-[#0A0A0E]/95 border border-[#D4AF37] rounded-lg hover:bg-[#D4AF37] hover:text-black active:scale-95 transition-all shadow-sm cursor-pointer"
              title="توسيع الصورة"
            >
              <Maximize2 className="w-3 h-3" />
              <span>تكبير</span>
            </button>
          </div>
        </div>

        {/* Product Details Section (Compact & Sleek) */}
        <div className="p-3 sm:p-3.5 flex-1 flex flex-col justify-between space-y-2.5">
          
          <div className="space-y-1.5 text-right min-w-0 w-full">
            {/* Metadata Row: Category & Live Stock Availability */}
            <div className="flex items-center justify-between text-[10px] text-neutral-400 gap-2 min-w-0">
              <span className="truncate font-medium">
                {product.categoryLabel}
              </span>
              {isSelectedOptionOutOfStock ? (
                <span className="text-[9.5px] text-red-300 font-bold shrink-0 flex items-center gap-1 bg-red-950/60 px-1.5 py-0.5 rounded border border-red-500/40">
                  <span className="w-1.5 h-1.5 rounded-full bg-red-500 inline-block" />
                  <span>{activeVariant ? `نفذ (${activeVariant.name})` : 'نفذ من المخزون'}</span>
                </span>
              ) : (
                <span className="text-[9.5px] text-emerald-300 font-bold shrink-0 flex items-center gap-1 bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-500/40">
                  <Package className="w-2.5 h-2.5 text-emerald-500" />
                  <span>{activeVariant ? `${activeVariant.name}: متوفر` : 'متوفر للطلب'}</span>
                </span>
              )}
            </div>

            {/* Product Title */}
            <h3 
              className="text-sm sm:text-[15px] font-extrabold text-neutral-100 group-hover:text-[#E8C96D] transition-colors line-clamp-1 leading-snug break-words min-w-0"
              title={product.name}
            >
              {product.name}
            </h3>

            {/* Short Description */}
            {product.shortDesc && product.shortDesc.trim() !== product.name.trim() && (
              <p className="text-[11px] text-neutral-400 line-clamp-1 leading-relaxed break-words min-w-0">
                {product.shortDesc}
              </p>
            )}

            {/* Custom Product Options / Variants Selector (Shown ONLY if admin added options) */}
            {variants.length > 0 && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="pt-1 space-y-1"
              >
                <span className="text-[10px] font-bold text-[#E8C96D] block">
                  {product.customOptionLabel?.trim() || 'اختر اللون / النوع المطلوب'}:
                </span>
                <div className="flex flex-wrap gap-1">
                  {variants.map((v) => {
                    const isSelected = effectiveSelectedOption === v.name;
                    const isVarOut = v.stockCount <= 0;
                    return (
                      <button
                        key={v.name}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedOption(v.name);
                        }}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition-colors cursor-pointer flex items-center gap-1 ${
                          isSelected
                            ? 'gold-gradient-bg text-black border-[#D4AF37] font-extrabold'
                            : isVarOut
                            ? 'bg-[#1C1C24] text-neutral-400 border-neutral-800 line-through'
                            : 'bg-[#09090B] text-neutral-200 border-[#D4AF37]/30 hover:border-[#D4AF37]'
                        }`}
                        title={isVarOut ? `${v.name} (نفذ من المخزون)` : `${v.name} (متوفر)`}
                      >
                        {v.image && (
                          <img
                            src={getOptimizedImageUrl(v.image, 80, 70)}
                            alt={v.name}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-3.5 h-3.5 rounded-xs object-contain bg-[#121218] border border-neutral-800 shrink-0"
                          />
                        )}
                        <span>{v.name}</span>
                        {isVarOut && (
                          <span className="text-[9px] font-mono text-red-500">
                            (نفذ)
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Pricing & Actions */}
          <div className="pt-2 border-t border-[#D4AF37]/20 space-y-2">
            {/* Compact Delivery notice above price */}
            <div className="text-[9.5px] text-[#E8C96D] font-semibold flex items-center justify-between bg-[#09090B] px-2 py-1 rounded-md border border-[#D4AF37]/25">
              <span>التوصيل: 5,000 د.ع</span>
              {isFreeShippingPromoActive ? (
                <span className="text-[9px] text-emerald-300 font-bold">
                  مجاني فوق {formatPrice(freeShippingConfig?.minOrderAmountIQD, 'IQD')}
                </span>
              ) : (
                <span className="text-[9px] text-neutral-400">كافة المحافظات</span>
              )}
            </div>

            {/* Price display */}
            <div className="flex items-baseline justify-between">
              <span className="text-[11px] text-neutral-400 font-semibold">السعر:</span>
              <div className="flex items-baseline gap-1.5">
                {product.originalPriceUSD && (
                  <span className="text-[11px] text-neutral-400 line-through tabular-nums font-mono">
                    {formatPrice(product.originalPriceUSD, currency)}
                  </span>
                )}
                <span className="text-base sm:text-lg font-extrabold gold-gradient-text tabular-nums font-mono">
                  {formatPrice(product.priceUSD, currency)}
                </span>
              </div>
            </div>

            {/* Action Buttons: Add to Cart & Buy Now */}
            <div className="grid grid-cols-2 gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={isSelectedOptionOutOfStock}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isSelectedOptionOutOfStock) {
                    onAddToCart(product, effectiveSelectedOption);
                  }
                }}
                className={`w-full flex items-center justify-center gap-1 py-2 px-2 text-[11px] font-bold rounded-lg transition-colors active:scale-95 ${
                  isSelectedOptionOutOfStock
                    ? 'bg-[#1C1C24] text-neutral-400 border border-neutral-800 cursor-not-allowed'
                    : 'text-[#E8C96D] bg-[#1C1A13] border border-[#D4AF37]/50 hover:border-[#D4AF37] hover:bg-[#242430] cursor-pointer'
                }`}
                title={isSelectedOptionOutOfStock ? 'نفذت الكمية من المخزون' : 'إضافة إلى حقيبة التسوق'}
              >
                <ShoppingBag className={`w-3 h-3 shrink-0 ${isSelectedOptionOutOfStock ? 'text-neutral-400' : 'text-[#E8C96D]'}`} />
                <span className="truncate">{isSelectedOptionOutOfStock ? 'نفذ المخزون' : 'إضافة للسلة'}</span>
              </button>

              <button
                type="button"
                disabled={isSelectedOptionOutOfStock}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isSelectedOptionOutOfStock) {
                    onBuyNow(product, effectiveSelectedOption);
                  }
                }}
                className={`w-full flex items-center justify-center gap-1 py-2 px-2 text-[11px] font-extrabold rounded-lg transition-all active:scale-95 ${
                  isSelectedOptionOutOfStock
                    ? 'bg-[#1C1C24] text-neutral-400 border border-neutral-800 cursor-not-allowed'
                    : 'text-black gold-gradient-bg hover:brightness-110 cursor-pointer'
                }`}
                title={isSelectedOptionOutOfStock ? 'نفذت الكمية من المخزون' : 'طلب فوري كاش'}
              >
                <Zap className={`w-3 h-3 shrink-0 ${isSelectedOptionOutOfStock ? 'text-neutral-400' : 'fill-black'}`} />
                <span className="truncate">{isSelectedOptionOutOfStock ? 'غير متوفر' : 'شراء الآن'}</span>
              </button>
            </div>
          </div>

        </div>
      </div>

      {!onOpenZoom && (
        <ImageLightboxModal
          isOpen={isLightboxOpen}
          images={imagesList}
          title={product.name}
          onClose={() => setIsLightboxOpen(false)}
        />
      )}
    </>
  );
};

export const ProductCard = React.memo(ProductCardComponent);
