import type { ActId, ChamberId } from './chamber';

export type BuiltInArchetypeId =
  | 'star-map'
  | 'qalam-ink'
  | 'prism-light'
  | 'acoustic-jar'
  | 'fanoos-lantern'
  | 'shadow-theater'
  | 'silk-loom'
  | 'dua-chiragh';

export type ArchetypeId = BuiltInArchetypeId | (string & {});

export interface UrduCouplet {
  readonly id: string;
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly actOrder: number;
  readonly chamberOrder: number;
  readonly misraFirst: string;
  readonly misraSecond: string;
  readonly poet?: string;
  readonly transliteration?: string;
  readonly translation?: string;
}

export interface ChamberBlueprint<TConfig = Record<string, unknown>> {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly archetypeId: ArchetypeId;
  readonly config: TConfig;
  readonly couplet: UrduCouplet;
}

export interface DiwanEntry {
  readonly couplet: UrduCouplet;
  readonly unlockedAt: number;
}

export interface DiwanSnapshot {
  readonly version: 1;
  readonly targetTotalCouplets: number;
  readonly unlockedCount: number;
  readonly entries: readonly DiwanEntry[];
  readonly updatedAt: number;
}
