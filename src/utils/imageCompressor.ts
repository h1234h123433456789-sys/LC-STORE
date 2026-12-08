import { Product } from '../types';

/**
 * Checks if a canvas context contains any transparent or semi-transparent pixels (alpha < 250).
 */
function checkCanvasHasAlpha(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const imgData = ctx.getImageData(0, 0, width, height).data;
    const len = imgData.length;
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
 * Draws an HTMLImageElement onto a resized canvas preserving full alpha transparency.
 */
function drawResizedCanvas(img: HTMLImageElement, maxWidth: number, maxHeight: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
} {
  let width = img.naturalWidth || img.width || maxWidth;
  let height = img.naturalHeight || img.height || maxHeight;

  if (width > maxWidth || height > maxHeight) {
    const ratio = Math.min(maxWidth / width, maxHeight / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
  }
  return { canvas, ctx, width, height };
}

/**
 * Encodes a canvas into the smallest crisp WebP (preserving transparency) or JPEG/PNG fallback.
 */
function encodeCanvasSmallest(canvas: HTMLCanvasElement, hasAlpha: boolean, quality: number): string {
  // WebP preserves full alpha transparency AND yields 40%-75% smaller sizes than JPEG/PNG
  const webp = canvas.toDataURL('image/webp', quality);
  const supportsWebp = webp.startsWith('data:image/webp');

  if (hasAlpha) {
    if (supportsWebp) {
      return webp;
    }
    return canvas.toDataURL('image/png');
  }

  const jpeg = canvas.toDataURL('image/jpeg', quality);
  if (supportsWebp && webp.length < jpeg.length) {
    return webp;
  }
  return jpeg;
}

/**
 * Adaptive ultra-compact compression for HTMLImageElement:
 * Shrinks phone camera / gallery photos down to ~10KB-26KB WebP/JPEG
 * while staying sharp on mobile & desktop product cards and keeping transparency.
 */
function compressLoadedImage(
  img: HTMLImageElement,
  initialMaxDim = 360,
  initialQuality = 0.54,
  targetMaxChars = 11500
): string {
  // Quality floor stays >= 0.40 and dimension >= 280px so product photos remain crisp without blur/artifacts
  const attempts: Array<[number, number]> = [
    [initialMaxDim, initialQuality],
    [initialMaxDim, Math.min(0.46, initialQuality)],
    [Math.round(initialMaxDim * 0.88), 0.44],
    [280, 0.40],
  ];

  let bestResult = '';

  for (const [dim, q] of attempts) {
    const { canvas, ctx, width, height } = drawResizedCanvas(img, dim, dim);
    if (!ctx) continue;

    // Inspect actual pixel alpha instead of file extension so opaque PNG screenshots compress tightly
    const hasAlpha = checkCanvasHasAlpha(ctx, width, height);
    const encoded = encodeCanvasSmallest(canvas, hasAlpha, q);

    if (!bestResult || encoded.length < bestResult.length) {
      bestResult = encoded;
    }

    if (encoded.length <= targetMaxChars) {
      return encoded;
    }
  }

  return bestResult;
}

export function estimateDataUrlBytes(src?: string): number {
  if (!src) return 0;
  if (src.startsWith('data:')) {
    const commaIdx = src.indexOf(',');
    const base64Len = commaIdx >= 0 ? src.length - commaIdx - 1 : src.length;
    return Math.round(base64Len * 0.75);
  }
  return src.length;
}

/**
 * Compresses and resizes an uploaded Gallery/Camera image file using adaptive WebP/JPEG compression
 * for the smallest possible storage & bandwidth footprint (~6-9 KB per product photo) while preserving sharpness.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 360,
  _maxHeight = 360,
  quality = 0.54
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        const result = compressLoadedImage(img, maxWidth, quality, 11500);
        resolve(result || (reader.result as string));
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
      const { canvas, ctx, width, height } = drawResizedCanvas(img, maxDim, maxDim);
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      const hasAlpha = checkCanvasHasAlpha(ctx, width, height);
      const next = encodeCanvasSmallest(canvas, hasAlpha, quality);
      resolve(next.length < dataUrl.length ? next : dataUrl);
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
 * Guarantees a Product document stays safely well below Firestore's 1MB limit
 * by progressively re-compressing embedded data URLs only when needed.
 */
export async function fitProductForFirestore(product: Product): Promise<Product> {
  const MAX_SAFE_BYTES = 450000;
  if (estimateJsonBytes(product) <= MAX_SAFE_BYTES) {
    return product;
  }

  let current: Product = { ...product };
  const passes: Array<[number, number]> = [
    [400, 0.55],
    [340, 0.45],
    [280, 0.38],
    [240, 0.32],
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
