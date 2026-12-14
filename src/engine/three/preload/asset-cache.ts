export const MANSION_CACHE_NAME = 'qasr-mansion-assets-v1';

let sharedCachePromise: Promise<Cache | null> | null = null;

async function openMansionCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') {
    return null;
  }
  if (!sharedCachePromise) {
    sharedCachePromise = caches.open(MANSION_CACHE_NAME).catch(() => null);
  }
  return sharedCachePromise;
}

async function fetchThroughCache(
  url: string,
  signal?: AbortSignal
): Promise<Response> {
  const cache = await openMansionCache();
  if (cache) {
    try {
      const matched = await cache.match(url);
      if (matched && matched.ok) {
        return matched;
      }
    } catch {
      // Fall through to network fetch if cache read fails cleanly.
    }
  }

  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Failed to fetch palace asset (${response.status}): ${url}`);
  }

  if (cache) {
    try {
      await cache.put(url, response.clone());
    } catch {
      // Ignore quota / opaque storage rejections cleanly.
    }
  }
  return response;
}

/**
 * Fetches binary asset (such as `/models/exterior.glb`) backed by persistent
 * browser Cache Storage (`qasr-mansion-assets-v1`) so subsequent visits load near-instantly.
 */
export async function fetchCachedArrayBuffer(
  url: string,
  signal?: AbortSignal
): Promise<ArrayBuffer> {
  const response = await fetchThroughCache(url, signal);
  return response.arrayBuffer();
}

export interface CachedFrameImageSource {
  readonly source: HTMLImageElement | HTMLCanvasElement;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
}

/**
 * Fetches and decodes an image asset off-thread (releasing high-resolution uncompressed
 * intermediate buffers immediately after downscaling to `maxDim`), backed by persistent
 * CacheStorage (`qasr-mansion-assets-v1`) so startup never stalls on multi-megapixel JPEGs.
 */
export async function fetchCachedFrameSource(
  url: string,
  maxDim = 1024,
  signal?: AbortSignal
): Promise<CachedFrameImageSource> {
  const response = await fetchThroughCache(url, signal);
  const blob = await response.blob();

  if (typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    let bmp: ImageBitmap | null = null;
    try {
      bmp = await createImageBitmap(blob);
      const naturalWidth = Math.max(1, bmp.width);
      const naturalHeight = Math.max(1, bmp.height);
      const scale = Math.min(1, maxDim / Math.max(naturalWidth, naturalHeight));
      const tw = Math.max(2, Math.round(naturalWidth * scale));
      const th = Math.max(2, Math.round(naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bmp, 0, 0, tw, th);
        return { source: canvas, naturalWidth, naturalHeight };
      }
    } catch {
      // Fall through cleanly to <img> decode fallback
    } finally {
      bmp?.close();
    }
  }

  const img = await fetchCachedDecodedImageFromBlob(blob, url);
  return {
    source: img,
    naturalWidth: Math.max(1, Number(img.naturalWidth || img.width || 1024)),
    naturalHeight: Math.max(1, Number(img.naturalHeight || img.height || 768)),
  };
}

async function fetchCachedDecodedImageFromBlob(blob: Blob, url: string): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Failed to decode cached image: ${url}`));
      img.src = objectUrl;
    });
    if (typeof img.decode === 'function') {
      await img.decode().catch(() => {});
    }
    return img;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Fetches and off-thread decodes an image asset backed by `qasr-mansion-assets-v1`
 * so `TextureLoader` / `THREE.Texture` creation causes zero runtime hitching.
 */
export async function fetchCachedDecodedImage(
  url: string,
  signal?: AbortSignal
): Promise<HTMLImageElement> {
  const response = await fetchThroughCache(url, signal);
  const blob = await response.blob();
  return fetchCachedDecodedImageFromBlob(blob, url);
}
