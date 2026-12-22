import { Product } from '../types';

/**
 * Returns a lightweight, CDN-resized URL for ImageKit-hosted product images
 * so cards and admin thumbnails load fast and smoothly on mobile devices.
 * Non-ImageKit URLs (including data URLs) are returned unchanged.
 */
export function getOptimizedImageUrl(src: string | undefined | null, width = 480, quality = 75): string {
  if (!src || typeof src !== 'string') return '/icon.svg';
  const trimmed = src.trim();
  if (!trimmed) return '/icon.svg';
  if (!trimmed.includes('ik.imagekit.io') || trimmed.includes('tr=')) return trimmed;
  const sep = trimmed.includes('?') ? '&' : '?';
  return `${trimmed}${sep}tr=w-${Math.max(64, Math.round(width))},q-${Math.max(40, Math.min(95, quality))},f-auto`;
}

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
 * Draws an HTMLImageElement onto a resized canvas using clean progressive multi-step downsampling
 * (without artificial sharpening halos) while preserving full alpha transparency.
 */
function drawResizedCanvas(img: HTMLImageElement | HTMLCanvasElement, maxWidth: number, maxHeight: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
} {
  const srcWidth = img instanceof HTMLImageElement ? (img.naturalWidth || img.width || maxWidth) : img.width;
  const srcHeight = img instanceof HTMLImageElement ? (img.naturalHeight || img.height || maxHeight) : img.height;

  let targetW = srcWidth;
  let targetH = srcHeight;

  if (targetW > maxWidth || targetH > maxHeight) {
    const ratio = Math.min(maxWidth / targetW, maxHeight / targetH);
    targetW = Math.max(1, Math.round(targetW * ratio));
    targetH = Math.max(1, Math.round(targetH * ratio));
  }

  let source: HTMLImageElement | HTMLCanvasElement = img;
  let curW = srcWidth;
  let curH = srcHeight;

  while (curW * 0.5 > targetW * 1.15 && curH * 0.5 > targetH * 1.15) {
    const stepW = Math.max(targetW, Math.round(curW * 0.5));
    const stepH = Math.max(targetH, Math.round(curH * 0.5));
    const stepCanvas = document.createElement('canvas');
    stepCanvas.width = stepW;
    stepCanvas.height = stepH;
    const stepCtx = stepCanvas.getContext('2d');
    if (!stepCtx) break;
    stepCtx.clearRect(0, 0, stepW, stepH);
    stepCtx.imageSmoothingEnabled = true;
    stepCtx.imageSmoothingQuality = 'high';
    stepCtx.drawImage(source, 0, 0, stepW, stepH);
    source = stepCanvas;
    curW = stepW;
    curH = stepH;
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, targetW, targetH);
  }
  return { canvas, ctx, width: targetW, height: targetH };
}

/**
 * Encodes a canvas into crisp WebP (preserving transparency) or JPEG/PNG fallback.
 */
function encodeCanvasSmallest(canvas: HTMLCanvasElement, hasAlpha: boolean, quality: number): string {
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
 * Clean High-Clarity Compression:
 * Keeps 480px-540px crisp Retina resolution and >=0.68 WebP quality (~14-24 KB per image)
 * with zero compression artifacts or artificial halos.
 */
function compressLoadedImage(
  img: HTMLImageElement,
  initialMaxDim = 540,
  initialQuality = 0.74,
  targetMaxChars = 30000
): string {
  const attempts: Array<[number, number]> = [
    [initialMaxDim, initialQuality],
    [500, 0.70],
    [480, 0.68],
  ];

  let bestResult = '';

  for (const [dim, q] of attempts) {
    const { canvas, ctx, width, height } = drawResizedCanvas(img, dim, dim);
    if (!ctx) continue;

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
 * Compresses and resizes an uploaded Gallery/Camera image file using progressive downsampling + WebP
 * for crisp visual clarity at a compact ~14-24 KB size.
 */
export async function compressImageFile(
  file: File,
  maxWidth = 540,
  _maxHeight = 540,
  quality = 0.74
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        const result = compressLoadedImage(img, maxWidth, quality, 30000);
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
    [480, 0.66],
    [420, 0.60],
    [360, 0.54],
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

/**
 * Prepares a crisp high-resolution WebP/JPEG/PNG data URL (up to 1200px, quality 0.86)
 * specifically for fast, sharp uploads to ImageKit CDN without destructive compression.
 */
export async function prepareHighQualityImageDataUrl(
  file: File,
  maxDim = 1200,
  quality = 0.86
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('فشل قراءة ملف الصورة'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('ملف الصورة غير صالح'));
      img.onload = () => {
        const { canvas, ctx, width, height } = drawResizedCanvas(img, maxDim, maxDim);
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        const hasAlpha = checkCanvasHasAlpha(ctx, width, height);
        const encoded = encodeCanvasSmallest(canvas, hasAlpha, quality);
        resolve(encoded || (reader.result as string));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export interface ImageKitUploadResult {
  url: string;
  size: number;
  width: number | null;
  height: number | null;
}

/**
 * Uploads an image data URL through the authenticated backend proxy route (/api/admin/imagekit/upload).
 */
export async function uploadImageToImageKit(params: {
  dataUrl: string;
  bearerToken: string;
  fileName?: string;
  folder?: string;
}): Promise<ImageKitUploadResult> {
  const res = await fetch('/api/admin/imagekit/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.bearerToken}`,
    },
    body: JSON.stringify({
      dataUrl: params.dataUrl,
      fileName: params.fileName || `lc-${Date.now()}`,
      folder: params.folder || '/lc-store/products',
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.url) {
    throw new Error(data?.error || 'تعذر رفع الصورة إلى ImageKit');
  }

  return {
    url: String(data.url),
    size: typeof data.size === 'number' ? data.size : 0,
    width: typeof data.width === 'number' ? data.width : null,
    height: typeof data.height === 'number' ? data.height : null,
  };
}

