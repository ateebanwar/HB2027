export interface PhotoFrameManifestEntry {
  readonly slotId: string;
  readonly imagePath: string;
  readonly title: string;
  readonly location: 'entrance' | 'hall' | 'room';
}

/**
 * Local golden photo-frame asset manifest pointing exclusively to `/images/frames/`.
 * Replace any PNG inside `public/images/frames/` (`frame-01.png`..`frame-12.png`)
 * to swap artwork in the hall, entrance inner wall, or any of the 9 furnished rooms.
 */
export const PALACE_PHOTO_FRAME_MANIFEST: readonly PhotoFrameManifestEntry[] = [
  // Inner main entrance wall flanking the arched entrance
  {
    slotId: 'hall-entrance-left',
    imagePath: '/images/frames/frame-01.png',
    title: 'Moonlit Mihrab Courtyard',
    location: 'entrance',
  },
  {
    slotId: 'hall-entrance-right',
    imagePath: '/images/frames/frame-07.png',
    title: 'Starry Palace Dome',
    location: 'entrance',
  },

  // Grand Hall prominent feature wall frames
  {
    slotId: 'hall-west-1',
    imagePath: '/images/frames/frame-02.png',
    title: 'Twilight Cypress Garden',
    location: 'hall',
  },
  {
    slotId: 'hall-west-2',
    imagePath: '/images/frames/frame-05.png',
    title: 'Golden Girih Mandala',
    location: 'hall',
  },
  {
    slotId: 'hall-east-1',
    imagePath: '/images/frames/frame-04.png',
    title: 'Crimson Tapestry Rose',
    location: 'hall',
  },
  {
    slotId: 'hall-east-2',
    imagePath: '/images/frames/frame-08.png',
    title: 'Lantern Reflection Pool',
    location: 'hall',
  },
  {
    slotId: 'hall-rear-left',
    imagePath: '/images/frames/frame-03.png',
    title: 'Celestial Astrolabe Sphere',
    location: 'hall',
  },
  {
    slotId: 'hall-rear-right',
    imagePath: '/images/frames/frame-12.png',
    title: 'Royal Damask Medallion',
    location: 'hall',
  },

  // All 9 enclosed rooms (1-2 frames inside each chamber)
  { slotId: 'room-act-1-frame-1', imagePath: '/images/frames/frame-06.png', title: 'Amber Mountain Dawn', location: 'room' },
  { slotId: 'room-act-1-frame-2', imagePath: '/images/frames/frame-09.png', title: 'Botanical Emerald Palm', location: 'room' },
  { slotId: 'room-act-2-frame-1', imagePath: '/images/frames/frame-03.png', title: 'Celestial Astrolabe Sphere', location: 'room' },
  { slotId: 'room-act-2-frame-2', imagePath: '/images/frames/frame-10.png', title: 'Sunset Colonnade Silhouette', location: 'room' },
  { slotId: 'room-act-3-frame-1', imagePath: '/images/frames/frame-11.png', title: 'Obsidian Nocturne Crescent', location: 'room' },
  { slotId: 'room-act-3-frame-2', imagePath: '/images/frames/frame-01.png', title: 'Moonlit Mihrab Courtyard', location: 'room' },
  { slotId: 'room-act-4-frame-1', imagePath: '/images/frames/frame-04.png', title: 'Crimson Tapestry Rose', location: 'room' },
  { slotId: 'room-act-4-frame-2', imagePath: '/images/frames/frame-08.png', title: 'Lantern Reflection Pool', location: 'room' },
  { slotId: 'room-act-5-frame-1', imagePath: '/images/frames/frame-05.png', title: 'Golden Girih Mandala', location: 'room' },
  { slotId: 'room-act-5-frame-2', imagePath: '/images/frames/frame-12.png', title: 'Royal Damask Medallion', location: 'room' },
  { slotId: 'room-upper-1-frame-1', imagePath: '/images/frames/frame-02.png', title: 'Twilight Cypress Garden', location: 'room' },
  { slotId: 'room-upper-2-frame-1', imagePath: '/images/frames/frame-07.png', title: 'Starry Palace Dome', location: 'room' },
  { slotId: 'room-upper-3-frame-1', imagePath: '/images/frames/frame-10.png', title: 'Sunset Colonnade Silhouette', location: 'room' },
  { slotId: 'room-upper-4-frame-1', imagePath: '/images/frames/frame-09.png', title: 'Botanical Emerald Palm', location: 'room' },
];
