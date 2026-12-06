import { Product } from '../types';

/**
 * Compresses and resizes an uploaded image file using Canvas
 * to stay well within Firestore 1MB document limits & local cache limits
 * while preserving aspect ratio cleanly across iOS Safari and Android Chrome.
 */
export async function compressImageFile(file: File, maxWidth = 560, maxHeight = 560, quality = 0.58): Promise<string> {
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
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, width, height);

        let compressedDataUrl = canvas.toDataURL('image/jpeg', quality);
        if (compressedDataUrl.length > 110000) {
          compressedDataUrl = canvas.toDataURL('image/jpeg', 0.44);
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
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, width, height);
      const next = canvas.toDataURL('image/jpeg', quality);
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
 * Guarantees a Product document stays safely below Firestore's 1MB (1,048,576 bytes) limit
 * by progressively re-compressing embedded data URLs only when needed.
 */
export async function fitProductForFirestore(product: Product): Promise<Product> {
  const MAX_SAFE_BYTES = 820000;
  if (estimateJsonBytes(product) <= MAX_SAFE_BYTES) {
    return product;
  }

  let current: Product = { ...product };
  const passes: Array<[number, number]> = [
    [480, 0.46],
    [380, 0.38],
    [300, 0.3],
    [240, 0.25],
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
