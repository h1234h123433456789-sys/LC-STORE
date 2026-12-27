import React, { useRef, useEffect, useMemo, useCallback } from 'react';
import { Product } from '../types';
import { getOptimizedImageUrl } from '../utils/imageCompressor';

interface FeaturedMarqueeStripProps {
  products: Product[];
  onSelectProduct: (product: Product) => void;
  isPaused?: boolean;
}

const FeaturedMarqueeStripComponent: React.FC<FeaturedMarqueeStripProps> = ({
  products,
  onSelectProduct,
  isPaused = false
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const group1Ref = useRef<HTMLDivElement>(null);
  
  const offsetRef = useRef(0);
  const halfWidthRef = useRef(0);
  const isDraggingRef = useRef(false);
  const dragLockedAxisRef = useRef<'none' | 'x' | 'y'>('none');
  const isInViewRef = useRef(true);
  const isPausedRef = useRef(isPaused);
  const isPageScrollingRef = useRef(false);
  const scrollPauseTimerRef = useRef<number | null>(null);
  const measureRafRef = useRef<number | null>(null);
  const startPointerXRef = useRef(0);
  const startPointerYRef = useRef(0);
  const startOffsetRef = useRef(0);
  const hasDraggedRef = useRef(false);
  const animFrameIdRef = useRef<number | null>(null);

  isPausedRef.current = isPaused;

  // 1. Prioritize explicitly selected products (capped at 10), fallback to first products
  const selectedProducts = useMemo(() => {
    const featured = products.filter((p) => Boolean(p && p.isFeaturedInStrip));
    if (featured.length > 0) return featured.slice(0, 10);
    return products.slice(0, 10);
  }, [products]);

  // 2. Build a compact solid block containing all products in sequence (minimum 10 items)
  const singleHalfBlock = useMemo(() => {
    if (selectedProducts.length === 0) return [];
    const list = [...selectedProducts];
    const targetMin = 10;
    const repeats = Math.max(1, Math.ceil(targetMin / list.length));
    const block: Product[] = [];
    for (let r = 0; r < repeats; r++) {
      block.push(...list);
    }
    return block;
  }, [selectedProducts]);

  // Measure single half width reliably (throttled via rAF to avoid layout thrash on image loads)
  const updateMeasurement = useCallback(() => {
    if (measureRafRef.current !== null) return;
    measureRafRef.current = requestAnimationFrame(() => {
      measureRafRef.current = null;
      if (group1Ref.current) {
        const w = group1Ref.current.offsetWidth;
        if (w > 0) {
          halfWidthRef.current = w + 10; // width + gap-2.5 (10px)
        }
      }
    });
  }, []);

  // Pause rAF loop automatically when the marquee scrolls off-screen
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        isInViewRef.current = entries.some((entry) => entry.isIntersecting);
      },
      { threshold: 0.01 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [selectedProducts.length]);

  // 3. Lightweight GPU Glide Loop (Auto-pauses when hidden, off-screen, modal open, or actively scrolling on iOS)
  useEffect(() => {
    if (singleHalfBlock.length === 0) return;
    updateMeasurement();
    const handleResize = () => updateMeasurement();
    const handleScroll = () => {
      isPageScrollingRef.current = true;
      if (scrollPauseTimerRef.current !== null) {
        window.clearTimeout(scrollPauseTimerRef.current);
      }
      scrollPauseTimerRef.current = window.setTimeout(() => {
        isPageScrollingRef.current = false;
        scrollPauseTimerRef.current = null;
      }, 120);
    };
    window.addEventListener('resize', handleResize, { passive: true });
    window.addEventListener('scroll', handleScroll, { passive: true });

    const speed = 0.85; // Continuous smooth glide speed (pixels per frame)

    const loop = () => {
      const halfW = halfWidthRef.current;

      if (
        !document.hidden &&
        !isPausedRef.current &&
        !isPageScrollingRef.current &&
        isInViewRef.current &&
        !isDraggingRef.current &&
        trackRef.current &&
        halfW > 0
      ) {
        offsetRef.current += speed;

        // Continuous wrap-around
        if (offsetRef.current >= halfW) {
          offsetRef.current -= halfW;
        } else if (offsetRef.current < 0) {
          offsetRef.current += halfW;
        }

        trackRef.current.style.transform = `translate3d(-${offsetRef.current}px, 0, 0)`;
      }

      animFrameIdRef.current = requestAnimationFrame(loop);
    };

    animFrameIdRef.current = requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll);
      if (scrollPauseTimerRef.current !== null) {
        window.clearTimeout(scrollPauseTimerRef.current);
        scrollPauseTimerRef.current = null;
      }
      if (measureRafRef.current !== null) {
        cancelAnimationFrame(measureRafRef.current);
        measureRafRef.current = null;
      }
      if (animFrameIdRef.current) cancelAnimationFrame(animFrameIdRef.current);
    };
  }, [updateMeasurement, singleHalfBlock.length]);

  // 4. Interactive Drag & Swipe Handlers (yields immediately to vertical scroll on iPhone Safari)
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingRef.current = true;
    dragLockedAxisRef.current = 'none';
    hasDraggedRef.current = false;
    startPointerXRef.current = e.clientX;
    startPointerYRef.current = e.clientY;
    startOffsetRef.current = offsetRef.current;
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !trackRef.current) return;
    const deltaX = e.clientX - startPointerXRef.current;
    const deltaY = e.clientY - startPointerYRef.current;

    if (dragLockedAxisRef.current === 'none') {
      if (Math.abs(deltaY) > 6 && Math.abs(deltaY) > Math.abs(deltaX)) {
        // User is vertically scrolling on iPhone — immediately abort marquee drag
        dragLockedAxisRef.current = 'y';
        isDraggingRef.current = false;
        return;
      }
      if (Math.abs(deltaX) > 6 && Math.abs(deltaX) > Math.abs(deltaY)) {
        dragLockedAxisRef.current = 'x';
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      } else {
        return;
      }
    }

    if (dragLockedAxisRef.current !== 'x') return;
    hasDraggedRef.current = true;

    const halfW = halfWidthRef.current || 1200;
    let newOffset = startOffsetRef.current - deltaX;

    // Normalize offset smoothly within halfW
    while (newOffset < 0) newOffset += halfW;
    while (newOffset >= halfW) newOffset -= halfW;

    offsetRef.current = newOffset;
    trackRef.current.style.transform = `translate3d(-${newOffset}px, 0, 0)`;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    isDraggingRef.current = false;
    dragLockedAxisRef.current = 'none';
    const target = e.currentTarget;
    try {
      if (target && target.hasPointerCapture(e.pointerId)) {
        target.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleCardClick = (product: Product) => {
    if (!hasDraggedRef.current) {
      onSelectProduct(product);
    }
  };

  // If no products exist, hide strip (after all hooks)
  if (selectedProducts.length === 0) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-1">
      {/* Outer Strip Frame with Luxury Gold Outline */}
      <div 
        dir="ltr"
        className="relative w-full rounded-xl bg-[#121218] border border-[#D4AF37]/40 shadow-xs overflow-hidden cursor-grab active:cursor-grabbing select-none p-1.5 sm:p-2 shrink-0"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ 
          direction: 'ltr',
          touchAction: 'pan-y',
          contain: 'content',
          transform: 'translateZ(0)'
        }}
      >
        {/* 
          Continuous Twin-Half Conveyor:
          Ultra-lightweight DOM footprint, GPU accelerated 60fps/120fps.
        */}
        <div 
          ref={trackRef}
          className="flex items-center gap-2.5"
          style={{ 
            width: 'max-content',
            willChange: 'transform',
            transform: 'translateZ(0)'
          }}
        >
          {/* Half 1 */}
          <div ref={group1Ref} className="flex items-center gap-2.5 shrink-0">
            {singleHalfBlock.map((product, idx) => (
              <div
                key={`h1-${product.id}-${idx}`}
                onClick={() => handleCardClick(product)}
                className="shrink-0 w-15 h-15 sm:w-18 sm:h-18 rounded-lg bg-[#09090B] border border-[#D4AF37]/30 hover:border-[#D4AF37] p-1 transition-transform duration-200 transform hover:scale-105 shadow-xs flex items-center justify-center cursor-pointer group"
                title={product.name}
              >
                <img
                  src={getOptimizedImageUrl(product.image, 160, 75)}
                  alt={product.name}
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  onLoad={updateMeasurement}
                  className="w-full h-full object-contain object-center rounded-md pointer-events-none md:transition-transform md:duration-200 md:group-hover:scale-110"
                />
              </div>
            ))}
          </div>

          {/* Half 2 */}
          <div className="flex items-center gap-2.5 shrink-0">
            {singleHalfBlock.map((product, idx) => (
              <div
                key={`h2-${product.id}-${idx}`}
                onClick={() => handleCardClick(product)}
                className="shrink-0 w-15 h-15 sm:w-18 sm:h-18 rounded-lg bg-[#09090B] border border-[#D4AF37]/30 hover:border-[#D4AF37] p-1 md:transition-transform md:duration-200 md:hover:scale-105 shadow-xs flex items-center justify-center cursor-pointer group"
                title={product.name}
              >
                <img
                  src={getOptimizedImageUrl(product.image, 160, 75)}
                  alt={product.name}
                  draggable={false}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain object-center rounded-md pointer-events-none md:transition-transform md:duration-200 md:group-hover:scale-110"
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const FeaturedMarqueeStrip = React.memo(FeaturedMarqueeStripComponent);
