import type { MemoryWallIndex } from '@core/contracts/memory-gallery';

export interface MemoryFrameLocalSlotSpec {
  readonly id: string;
  readonly wallIndex: MemoryWallIndex;
  readonly slotIndex: number;
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  readonly lRotY: number;
  readonly width: number;
  readonly height: number;
}

export interface MemoryVideoLocalSlotSpec {
  readonly id: string;
  readonly lx: number;
  readonly ly: number;
  readonly lz: number;
  readonly lRotY: number;
  readonly width: number;
  readonly height: number;
}

export const MEMORY_ROOM_FRAME_WIDTH = 1.45;
export const MEMORY_ROOM_FRAME_HEIGHT = 1.15;
export const MEMORY_ROOM_FRAME_EYE_Y = 1.9;

export const MEMORY_ROOM_VIDEO_WIDTH = 3.4;
export const MEMORY_ROOM_VIDEO_HEIGHT = 2.05;
export const MEMORY_ROOM_VIDEO_EYE_Y = 2.25;

/**
 * Single source of truth for all 12 eye-level couple frames across 3 walls
 * + the 4th-wall monumental 3D video frame inside ROOM_2 (`Yaadon Ki Gallery`).
 * Suite bounds: x in [-6.75..+6.75], z in [0..-14.5], exit doorway at x = -5.4, z = 0.
 */
export const MEMORY_GALLERY_LOCAL_SLOTS: readonly MemoryFrameLocalSlotSpec[] = [
  // Wall 1 (Left Wall x = -6.68, facing +X -> lRotY = +PI/2): "شروعات"
  { id: 'mem-01', wallIndex: 1, slotIndex: 0, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -2.6, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-02', wallIndex: 1, slotIndex: 1, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -5.7, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-03', wallIndex: 1, slotIndex: 2, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -8.8, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-04', wallIndex: 1, slotIndex: 3, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -11.9, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },

  // Wall 2 (Center Feature Wall z = -14.43, facing +Z -> lRotY = 0): "خاص لمحے"
  { id: 'mem-05', wallIndex: 2, slotIndex: 0, lx: -4.65, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-06', wallIndex: 2, slotIndex: 1, lx: -1.55, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-07', wallIndex: 2, slotIndex: 2, lx: 1.55, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-08', wallIndex: 2, slotIndex: 3, lx: 4.65, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },

  // Wall 3 (Exit-Door Wall z = -0.07, facing -Z -> lRotY = PI): "آنے والا کل" ending right beside exit door (-5.4)
  { id: 'mem-09', wallIndex: 3, slotIndex: 0, lx: 4.95, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-10', wallIndex: 3, slotIndex: 1, lx: 2.35, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-11', wallIndex: 3, slotIndex: 2, lx: -0.25, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-12', wallIndex: 3, slotIndex: 3, lx: -2.85, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
];

// Wall 4 (Right Wall x = +6.68, facing -X -> lRotY = -PI/2): Monumental 3D Video Frame
export const MEMORY_VIDEO_LOCAL_SLOT: MemoryVideoLocalSlotSpec = {
  id: 'video-wall',
  lx: 6.68,
  ly: MEMORY_ROOM_VIDEO_EYE_Y,
  lz: -7.25,
  lRotY: -Math.PI * 0.5,
  width: MEMORY_ROOM_VIDEO_WIDTH,
  height: MEMORY_ROOM_VIDEO_HEIGHT,
};
