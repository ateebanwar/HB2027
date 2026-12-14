import { PALACE_PHOTO_FRAME_MANIFEST, type PhotoFrameManifestEntry } from './photo-frames';

export interface HallFrameManifestEntry {
  readonly slotId: string;
  readonly imagePath: string;
  readonly title: string;
  readonly location: 'entrance' | 'hall' | 'room';
}

export interface HallFramesManifest {
  readonly frames: readonly HallFrameManifestEntry[];
}

export const DEFAULT_HALL_FRAMES_MANIFEST: HallFramesManifest = {
  frames: PALACE_PHOTO_FRAME_MANIFEST.map((entry: PhotoFrameManifestEntry) => ({
    slotId: entry.slotId,
    imagePath: entry.imagePath,
    title: entry.title,
    location: entry.location,
  })),
};

export function normalizeHallFramesManifest(raw: unknown): HallFramesManifest {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_HALL_FRAMES_MANIFEST;
  }
  const obj = raw as Partial<{ frames: unknown }>;
  const rawList = Array.isArray(obj.frames) ? obj.frames : [];
  if (rawList.length === 0) {
    return DEFAULT_HALL_FRAMES_MANIFEST;
  }

  const fallbackBySlot = new Map(
    DEFAULT_HALL_FRAMES_MANIFEST.frames.map((entry) => [entry.slotId, entry])
  );
  const bySlot = new Map<string, HallFrameManifestEntry>();

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<HallFrameManifestEntry>;
    const slotId = typeof rec.slotId === 'string' && rec.slotId.trim() ? rec.slotId.trim() : '';
    if (!slotId) continue;
    const fb = fallbackBySlot.get(slotId);
    const loc =
      rec.location === 'entrance' || rec.location === 'hall' || rec.location === 'room'
        ? rec.location
        : fb?.location ?? 'hall';
    bySlot.set(slotId, {
      slotId,
      imagePath:
        typeof rec.imagePath === 'string' && rec.imagePath.trim()
          ? rec.imagePath.trim()
          : fb?.imagePath ?? '/images/frames/frame-01.jpg',
      title:
        typeof rec.title === 'string' && rec.title.trim()
          ? rec.title.trim()
          : fb?.title ?? 'سنہری تصویر',
      location: loc,
    });
  }

  const merged: HallFrameManifestEntry[] = DEFAULT_HALL_FRAMES_MANIFEST.frames.map(
    (fb) => bySlot.get(fb.slotId) ?? fb
  );
  for (const [slotId, custom] of bySlot.entries()) {
    if (!fallbackBySlot.has(slotId)) {
      merged.push(custom);
    }
  }

  return { frames: merged };
}
