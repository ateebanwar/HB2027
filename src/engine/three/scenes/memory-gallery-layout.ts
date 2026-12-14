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

export const MEMORY_ROOM_FRAME_WIDTH = 1.88;
export const MEMORY_ROOM_FRAME_HEIGHT = 1.46;
export const MEMORY_ROOM_FRAME_EYE_Y = 2.12;

export const MEMORY_ROOM_VIDEO_WIDTH = 3.6;
export const MEMORY_ROOM_VIDEO_HEIGHT = 2.15;
export const MEMORY_ROOM_VIDEO_EYE_Y = 2.38;

/**
 * Single source of truth for all 12 eye-level couple frames across 3 walls
 * + the 4th-wall monumental 3D video frame inside ROOM_2 (`Yaadon Ki Gallery`).
 * Suite bounds: x in [-6.75..+6.75], z in [0..-14.5], exit doorway centered at x = 0, z = 0.
 */
export const MEMORY_GALLERY_LOCAL_SLOTS: readonly MemoryFrameLocalSlotSpec[] = [
  // Wall 1 (Left Wall x = -6.68, facing +X -> lRotY = +PI/2): "شروعات"
  { id: 'mem-01', wallIndex: 1, slotIndex: 0, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -2.35, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-02', wallIndex: 1, slotIndex: 1, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -5.6, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-03', wallIndex: 1, slotIndex: 2, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -8.85, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-04', wallIndex: 1, slotIndex: 3, lx: -6.68, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -12.1, lRotY: Math.PI * 0.5, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },

  // Wall 2 (Center Feature Wall z = -14.43, facing +Z -> lRotY = 0): "خاص لمحے"
  { id: 'mem-05', wallIndex: 2, slotIndex: 0, lx: -4.74, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-06', wallIndex: 2, slotIndex: 1, lx: -1.58, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-07', wallIndex: 2, slotIndex: 2, lx: 1.58, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-08', wallIndex: 2, slotIndex: 3, lx: 4.74, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -14.43, lRotY: 0, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },

  // Wall 3 (Exit-Door Wall z = -0.07, facing -Z -> lRotY = PI): "آنے والا کل" symmetrical bays flanking central door (x=0)
  { id: 'mem-09', wallIndex: 3, slotIndex: 0, lx: 5.22, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-10', wallIndex: 3, slotIndex: 1, lx: 2.42, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-11', wallIndex: 3, slotIndex: 2, lx: -2.42, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
  { id: 'mem-12', wallIndex: 3, slotIndex: 3, lx: -5.22, ly: MEMORY_ROOM_FRAME_EYE_Y, lz: -0.07, lRotY: Math.PI, width: MEMORY_ROOM_FRAME_WIDTH, height: MEMORY_ROOM_FRAME_HEIGHT },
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
