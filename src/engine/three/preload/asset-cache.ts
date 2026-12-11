export const MANSION_CACHE_NAME = 'qasr-mansion-assets-v1';

async function openMansionCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') {
    return null;
  }
  try {
    return await caches.open(MANSION_CACHE_NAME);
  } catch {
    return null;
  }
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
