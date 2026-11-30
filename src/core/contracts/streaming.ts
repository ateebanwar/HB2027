import type { ActId, ChamberId } from './chamber';

export type EffectiveConnectionType = 'slow-2g' | '2g' | '3g' | '4g' | 'unknown';

export type NetworkOverridePreset = 'auto' | 'fast-4g' | 'slow-3g' | 'save-data' | 'offline';

export interface NetworkProfile {
  readonly isServer: boolean;
  readonly isSupported: boolean;
  readonly online: boolean;
  readonly effectiveType: EffectiveConnectionType;
  readonly saveData: boolean;
  readonly downlinkMbps: number | null;
  readonly rttMs: number | null;
  readonly isOverridden: boolean;
}

export type StreamingMode = 'aggressive' | 'conservative' | 'minimal';

export interface StreamingPolicy {
  readonly mode: StreamingMode;
  readonly maxWarmEntries: 1 | 2 | 4;
  readonly prefetchNext: boolean;
  readonly prefetchPrev: boolean;
  readonly prewarmAssets: boolean;
  readonly reason: string;
}

export type AssetHintKind = 'chunk' | 'image' | 'audio' | 'shader' | 'data';

export interface AssetPrewarmHint {
  readonly key: string;
  readonly kind: AssetHintKind;
  readonly url?: string;
  readonly priority?: 'high' | 'normal' | 'low';
}

export type SlidingWindowSlotRole = 'current' | 'next' | 'prev' | 'entry';
export type SlidingWindowSlotState = 'warm' | 'prefetching' | 'evicted' | 'error';

export interface SlidingWindowEntry {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly role: SlidingWindowSlotRole;
  readonly state: SlidingWindowSlotState;
  readonly assetsWarmed: number;
  readonly lastTouchedAt: number;
}

export interface SlidingWindowSnapshot {
  readonly maxCapacity: 4;
  readonly locationKey: string;
  readonly policy: StreamingPolicy;
  readonly targetIds: readonly ChamberId[];
  readonly warmEntries: readonly SlidingWindowEntry[];
  readonly activePrefetchCount: number;
  readonly totalPrefetched: number;
  readonly totalEvicted: number;
  readonly totalAborted: number;
  readonly lastEvictedIds: readonly ChamberId[];
}

export type StreamingTelemetryType =
  | 'window-updated'
  | 'prefetch-start'
  | 'prefetch-done'
  | 'prefetch-abort'
  | 'evict'
  | 'asset-warm';

export interface StreamingTelemetryEvent {
  readonly type: StreamingTelemetryType;
  readonly chamberId?: ChamberId;
  readonly detail: string;
  readonly timestamp: number;
}
