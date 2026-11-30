import type { ActId, ChamberId } from './chamber';

export type PalaceLevelName = 'gate' | 'courtyard' | 'corridor' | 'chamber';
export type PalaceLevelDepth = 0 | 1 | 2 | 3;

export type PalaceLocation =
  | { readonly level: 'gate' }
  | { readonly level: 'courtyard' }
  | { readonly level: 'corridor'; readonly actId: ActId }
  | { readonly level: 'chamber'; readonly actId: ActId; readonly chamberId: ChamberId };

export type TeleportTarget = PalaceLocation;

export type TransitionReason =
  | 'entry'
  | 'step-in'
  | 'step-back'
  | 'next-chamber'
  | 'prev-chamber'
  | 'teleport'
  | 'history-pop'
  | 'error-recovery'
  | 'hydrate';

export type NavigationAction =
  | { readonly type: 'ENTER_PALACE' }
  | { readonly type: 'OPEN_CORRIDOR'; readonly actId: ActId }
  | { readonly type: 'ENTER_CHAMBER'; readonly actId: ActId; readonly chamberId: ChamberId }
  | { readonly type: 'STEP_UP'; readonly reason?: TransitionReason }
  | { readonly type: 'NEXT_CHAMBER'; readonly target?: PalaceLocation }
  | { readonly type: 'PREV_CHAMBER'; readonly target?: PalaceLocation }
  | { readonly type: 'TELEPORT'; readonly target: TeleportTarget; readonly reason?: TransitionReason }
  | { readonly type: 'SYNC_FROM_HISTORY'; readonly location: PalaceLocation }
  | { readonly type: 'HYDRATE'; readonly location: PalaceLocation };

export interface NavigationState {
  readonly location: PalaceLocation;
  readonly previousLocation: PalaceLocation | null;
  readonly lastReason: TransitionReason;
  readonly transitionCount: number;
  readonly updatedAt: number;
}

export interface HistorySnapshot {
  readonly version: 1;
  readonly location: PalaceLocation;
  readonly depth: PalaceLevelDepth;
  readonly timestamp: number;
}

export interface NavigationTopologyPort {
  hasAct(actId: ActId): boolean;
  hasChamber(chamberId: ChamberId): boolean;
  getChamberActId(chamberId: ChamberId): ActId | undefined;
  getFirstActId(): ActId | undefined;
  getFirstChamberInAct(actId: ActId): ChamberId | undefined;
  getLastChamberInAct(actId: ActId): ChamberId | undefined;
  getNextActId(actId: ActId): ActId | undefined;
  getPrevActId(actId: ActId): ActId | undefined;
  getNextStep(chamberId: ChamberId): PalaceLocation | undefined;
  getPrevStep(chamberId: ChamberId): PalaceLocation | undefined;
}
