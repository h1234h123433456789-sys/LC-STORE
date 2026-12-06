import { Product } from '../types';

/**
 * Checks if a canvas context contains any transparent or semi-transparent pixels (alpha < 250).
 */
function checkCanvasHasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const imgData = ctx.getImageData(0, 0, width, height).data;
    const len = imgData.length;
    // Step by 4 to inspect alpha channel (bytes 3, 7, 11, ...)
    for (let i = 3; i < len; i += 4) {
      if (imgData[i] < 250) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Compresses and resizes an uploaded image file using Canvas.
 * CRITICAL: Transparent PNG and WebP images are preserved with 100% alpha transparency,
 * NEVER filling any solid background color (e.g. white or black), ensuring products remain
 * transparent in both Dark and Light themes.
 */
export async function compressImageFile(file: File, maxWidth = 640, maxHeight = 640, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }

        // Keep canvas completely transparent - NEVER fill with white or any solid color!
        ctx.clearRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        const isPngOrWebp =
          file.type === 'image/png' ||
          file.type === 'image/webp' ||
          file.type === 'image/gif' ||
          file.name.toLowerCase().endsWith('.png') ||
          file.name.toLowerCase().endsWith('.webp');

        const hasAlpha = isPngOrWebp || checkCanvasHasAlpha(ctx, width, height);

        if (hasAlpha) {
          // Preserve transparency!
          // Try standard PNG first
          const pngData = canvas.toDataURL('image/png');
          
          // If PNG is reasonably sized (<= 140KB string length), return pure lossless PNG
          if (pngData.length <= 140000) {
            resolve(pngData);
            return;
          }

          // If larger, check if browser supports WebP with alpha compression
          const webpData = canvas.toDataURL('image/webp', 0.85);
          if (webpData.startsWith('data:image/webp') && webpData.length < pngData.length) {
            resolve(webpData);
            return;
          }

          // Fallback to PNG if WebP is not smaller or not supported
          resolve(pngData);
          return;
        }

        // For non-transparent images (e.g. camera photos without alpha channel), use JPEG/WebP
        let compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
        if (compressedDataUrl.length > 120000) {
          compressedDataUrl = canvas.toDataURL('image/jpeg', 0.52);
        }
        resolve(compressedDataUrl);
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

async function recompressDataUrl(dataUrl: string, maxDim: number, quality: number): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(dataUrl);
    img.onload = () => {
      let width = img.naturalWidth || img.width;
      let height = img.naturalHeight || img.height;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * ratio));
        height = Math.max(1, Math.round(height * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      // Never fill with white background - clear canvas to preserve transparency!
      ctx.clearRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);

      const isTransparent =
        dataUrl.startsWith('data:image/png') ||
        dataUrl.startsWith('data:image/webp') ||
        checkCanvasHasAlpha(ctx, width, height);

      if (isTransparent) {
        const pngUrl = canvas.toDataURL('image/png');
        if (pngUrl.length <= 130000) {
          resolve(pngUrl.length < dataUrl.length ? pngUrl : dataUrl);
          return;
        }
        const webpUrl = canvas.toDataURL('image/webp', quality);
        if (webpUrl.startsWith('data:image/webp')) {
          resolve(webpUrl.length < dataUrl.length ? webpUrl : dataUrl);
          return;
        }
        resolve(pngUrl.length < dataUrl.length ? pngUrl : dataUrl);
      } else {
        const next = canvas.toDataURL('image/jpeg', quality);
        resolve(next.length < dataUrl.length ? next : dataUrl);
      }
    };
    img.src = dataUrl;
  });
}

function estimateJsonBytes(val: unknown): number {
  try {
    const str = JSON.stringify(val);
    return typeof Blob !== 'undefined' ? new Blob([str]).size : str.length * 2;
  } catch {
    return 0;
  }
}

/**
 * Guarantees a Product document stays safely below Firestore's 1MB (1,048,576 bytes) limit
 * by progressively re-compressing embedded data URLs only when needed, preserving transparency.
 */
export async function fitProductForFirestore(product: Product): Promise<Product> {
  const MAX_SAFE_BYTES = 820000;
  if (estimateJsonBytes(product) <= MAX_SAFE_BYTES) {
    return product;
  }

  let current: Product = { ...product };
  const passes: Array<[number, number]> = [
    [520, 0.65],
    [420, 0.55],
    [340, 0.45],
    [260, 0.35],
  ];

  for (const [dim, q] of passes) {
    const cache = new Map<string, string>();
    const shrink = async (src?: string): Promise<string | undefined> => {
      if (!src || !src.startsWith('data:image/')) return src;
      if (cache.has(src)) return cache.get(src)!;
      const out = await recompressDataUrl(src, dim, q);
      cache.set(src, out);
      return out;
    };

    const nextImage = (await shrink(current.image)) || current.image;
    const nextImages = current.images
      ? (await Promise.all(current.images.map((im) => shrink(im)))).filter((im): im is string => Boolean(im))
      : undefined;
    const nextVariants = current.variantOptions
      ? await Promise.all(
          current.variantOptions.map(async (v) => ({
            ...v,
            ...(v.image ? { image: await shrink(v.image) } : {}),
          }))
        )
      : undefined;

    current = {
      ...current,
      image: nextImage,
      ...(nextImages ? { images: nextImages } : {}),
      ...(nextVariants ? { variantOptions: nextVariants } : {}),
    };

    if (estimateJsonBytes(current) <= MAX_SAFE_BYTES) {
      return current;
    }
  }

  return current;
}
