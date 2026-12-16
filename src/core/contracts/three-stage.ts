import type { QualityBudget } from './chamber';
import type { CameraPose } from './spatial';
import type { StargazingHudSnapshot } from './stargazing-room';

export type ThreeQualityTier = QualityBudget['tier'];

export interface ThreeQualitySpec {
  readonly tier: ThreeQualityTier;
  readonly maxPixelRatio: number;
  readonly antialias: boolean;
  readonly shadowsEnabled: boolean;
  readonly particleMultiplier: number;
}

export interface VramSnapshot {
  readonly geometries: number;
  readonly textures: number;
  readonly programs: number;
  readonly triangles: number;
  readonly calls: number;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly disposedObjectCount: number;
  readonly disposedResourceCount: number;
  readonly contextLost: boolean;
}

export type ThreeRenderBackend = 'webgl2' | 'webgl1' | 'unavailable';
export type ThreeCompileMode = 'compileAsync' | 'compileSync' | 'skipped';

export interface ThreeSceneTelemetry {
  readonly backend: ThreeRenderBackend;
  readonly compileMode: ThreeCompileMode;
  readonly compileDurationMs: number;
  readonly loadDurationMs: number;
  readonly appliedDpr: number;
  readonly qualityTier: ThreeQualityTier;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly vram: VramSnapshot;
  readonly contextLostCount: number;
  readonly contextRestoredCount: number;
  readonly activeDrawLimit: number;
  readonly withinDrawCallBudget: boolean;
}

export interface ThreeAssetLoadOptions {
  readonly url: string;
  readonly dracoDecoderPath?: string;
  readonly ktx2TranscoderPath?: string;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

export interface ThreeStageSyncInput {
  readonly qualityTier: ThreeQualityTier;
  readonly deviceDpr: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly particleMultiplier?: number;
  readonly reducedMotion?: boolean;
  readonly cameraPose?: CameraPose;
}

export type ThreeLifecycleStatus =
  | 'idle'
  | 'loading'
  | 'compiling'
  | 'ready'
  | 'context-lost'
  | 'disposed'
  | 'error';

export interface Gate3DTelemetry {
  readonly backend: ThreeRenderBackend;
  readonly compileMode: ThreeCompileMode;
  readonly compileDurationMs: number;
  readonly loadDurationMs: number;
  readonly appliedDpr: number;
  readonly qualityTier: ThreeQualityTier;
  readonly drawCalls: number;
  readonly triangles: number;
  readonly geometries: number;
  readonly textures: number;
  readonly contextLostCount: number;
  readonly doorOpenProgress: number;
  readonly sealChargeProgress: number;
  readonly sealTextureReady: boolean;
}

export interface SealProjectedOffset {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly scale: number;
}

export interface GateFlyThroughOptions {
  readonly reducedMotion?: boolean;
  readonly onProgress?: (progress: number) => void;
  readonly onThresholdCrossed?: () => void;
}

export interface GateFlyThroughTelemetry {
  readonly active: boolean;
  readonly progress: number;
  readonly doorOpenProgress: number;
  readonly cameraZ: number;
}

export type PalaceZone = 'gate' | 'entering' | 'courtyard' | 'exiting-to-gate';

export interface WingDoorAnchor {
  readonly actId: string;
  readonly titleUrdu: string;
  readonly worldPosition: readonly [number, number, number];
  readonly focusTarget: readonly [number, number, number];
}

export interface WingDoorPlaqueCanvasEntry {
  readonly actId: string;
  readonly titleUrdu: string;
  readonly canvas: HTMLCanvasElement;
}

export interface FlyBackToGateOptions {
  readonly reducedMotion?: boolean;
  readonly onProgress?: (progress: number) => void;
  readonly onGateRestored?: () => void;
}

export type PalaceFloorLevel = 'exterior' | 'ground' | 'balcony';

export type SpatialStreamZone =
  | 'EXTERIOR_ESTATE'
  | 'GRAND_HALL'
  | 'ROOM_1'
  | 'ROOM_2'
  | 'ROOM_3'
  | 'ROOM_4'
  | 'ROOM_5'
  | 'ROOM_6'
  | 'ROOM_7'
  | 'ROOM_8'
  | 'ROOM_9';

export type AvatarCompanionState =
  | 'hidden'
  | 'entrance_welcome'
  | 'kneeling_rose'
  | 'reciting_ghazal'
  | 'escorting'
  | 'idle_beside';

export type BirthdayMomentStage =
  | 'idle'
  | 'balloon_ready'
  | 'popping'
  | 'letter_floating'
  | 'letter_unfolded';

export interface PalacePreloadProgress {
  readonly percent: number;
  readonly stageLabel: string;
  readonly stageLabelUrdu: string;
  readonly complete: boolean;
}

export interface MemoryActiveFrameDetail {
  readonly id: string;
  readonly titleUrdu: string;
  readonly dateUrdu: string;
  readonly storyUrdu: string;
  readonly shayariUrdu: string;
  readonly imageUrl: string;
  readonly aspectRatio: number;
}

export interface MemoryVideoSlideDetail {
  readonly id: string;
  readonly titleUrdu: string;
  readonly storyUrdu: string;
  readonly posterUrl: string;
  readonly videoUrl: string;
  readonly aspectRatio: number;
}

export interface MemoryGalleryHudSnapshot {
  readonly active: boolean;
  readonly roomTitleUrdu: string;
  readonly nearFrameId: string | null;
  readonly nearFrameTitleUrdu: string | null;
  readonly focusedFrameId: string | null;
  readonly cardFloating: boolean;
  readonly focusedFrame: MemoryActiveFrameDetail | null;
  readonly nearVideoWall: boolean;
  readonly videoReaderOpen: boolean;
  readonly videoPlaying: boolean;
  readonly videoSlideIndex: number;
  readonly videoSlideCount: number;
  readonly videoSlideTitleUrdu: string | null;
  readonly videoSlideDetail: MemoryVideoSlideDetail | null;
  readonly videoAudioDucked: boolean;
}

export interface PalaceStageTelemetry {
  readonly activeZone: PalaceZone;
  readonly streamZone: SpatialStreamZone;
  readonly flyProgress: number;
  readonly doorOpenProgress: number;
  readonly cameraPosition: readonly [number, number, number];
  readonly cameraEyeHeightY: number;
  readonly fppYawRad: number;
  readonly fppPitchRad: number;
  readonly doorDepthSpreadZ: number;
  readonly visibleWingDoorsCount: number;
  readonly mansionRendered: boolean;
  readonly exteriorLoaded: boolean;
  readonly grandHallLoaded: boolean;
  readonly grandHallVisible: boolean;
  readonly activeRoomId: string | null;
  readonly loadedRoomIds: readonly string[];
  readonly activeShadowCasters: number;
  readonly avatarPersistentInScene: boolean;
  readonly avatarState: AvatarCompanionState;
  readonly avatarPosition: readonly [number, number, number];
  readonly exteriorSizeMeters: readonly [number, number, number];
  readonly approachProgress: number;
  readonly gateOpenedByTap: boolean;
  readonly entryProgress: number;
  readonly onStaircase: boolean;
  readonly floorLevel: PalaceFloorLevel;
  readonly stairProgress: number;
  readonly groundFloorY: number;
  readonly droneScrollProgress: number;
  readonly focusedActId: string | null;
  readonly doorEntryProgress: number;
  readonly cameraBankRad: number;
  readonly ibEnvironmentReady: boolean;
  readonly autoWalking?: boolean;
  readonly autoWalkTargetId?: string | null;
  readonly entranceCelebrationActive?: boolean;
  readonly birthdayStage?: BirthdayMomentStage;
  readonly preloadPercent?: number;
  readonly preloadComplete?: boolean;
  readonly avatarAnchors?: PalaceAvatarAnchorSnapshot;
  readonly memoryGalleryState?: MemoryGalleryHudSnapshot;
  readonly stargazingState?: StargazingHudSnapshot;
}

export interface PalaceAvatarAnchorSnapshot {
  readonly entranceGreetingPosition: readonly [number, number, number];
  readonly entranceCelebrationPosition: readonly [number, number, number];
  readonly companionGuidePosition: readonly [number, number, number];
  readonly companionGuideYawRad: number;
  readonly ceilingBlastEmitterPosition: readonly [number, number, number];
}

export interface CourtyardInteractionCallbacks {
  readonly onWingDoorEnterCommit?: (actId: string) => void;
  readonly onFocusedDoorChange?: (actId: string | null, titleUrdu: string | null) => void;
  readonly onEntranceCelebration?: () => void;
  readonly onBirthdayStageChange?: (stage: BirthdayMomentStage) => void;
  readonly onMemoryGalleryStateChange?: (state: MemoryGalleryHudSnapshot) => void;
  readonly onStargazingStateChange?: (state: StargazingHudSnapshot) => void;
  readonly onExteriorPhaseChange?: (phase: {
    readonly approachProgress: number;
    readonly gateOpenedByTap: boolean;
    readonly entryProgress: number;
    readonly enteredMansion: boolean;
  }) => void;
}

export interface SadarDarwaza3DHandle {
  setDoorOpenProgress(progress: number): void;
  setSealCalligraphyCanvas(canvas: HTMLCanvasElement): void;
  setSealChargeProgress(progress: number): void;
  setSealEngaged(engaged: boolean): void;
  triggerSealMilestonePulse(milestoneIndex: number): void;
  triggerSealUnlockSurge(): void;
  startGateFlyThrough(options?: GateFlyThroughOptions): void;
  getGateFlyThroughTelemetry(): GateFlyThroughTelemetry;
  flyBackToGate(options?: FlyBackToGateOptions): void;
  setPreloaderUnlocked?(unlocked: boolean): void;
  setWingDoorNamesCanvases(entries: readonly WingDoorPlaqueCanvasEntry[]): void;
  getPalaceStageTelemetry(): PalaceStageTelemetry;
  syncPalaceZone(zone: 'gate' | 'courtyard'): void;
  applyDroneScrollDelta(deltaNormalized: number): void;
  applyDroneHorizontalDelta(deltaNormalized: number): void;
  applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void;
  tapExteriorGate(): boolean;
  toggleExteriorGate(): boolean;
  handleCanvasTap(normalizedX: number, normalizedY: number): string | null;
  focusWingDoor(actId: string | null): void;
  closeBirthdayLetter?(): boolean;
  stepMemoryVideoSlide?(delta: -1 | 1): boolean;
  setMemoryCardFloating?(floating: boolean): boolean;
  exitMemoryFocusLock?(): boolean;
  setMemoryVideoReaderOpen?(open: boolean): boolean;
  toggleMemoryVideoPlayback?(): boolean;
  updateStargazingWishText?(wishText: string): boolean;
  submitStargazingWishLetter?(wishText: string): boolean;
  closeStargazingWishLetter?(): boolean;
  setTelescopeActive?(active: boolean): boolean;
  panTelescopeView?(deltaYawRad: number, deltaPitchRad: number): boolean;
  setTelescopeZoom?(zoom: number): boolean;
  setCourtyardCallbacks(callbacks: CourtyardInteractionCallbacks): void;
  setAvatarState(state: AvatarCompanionState): void;
  getAvatarState(): AvatarCompanionState;
  escortAlongWaypoints(
    waypoints: readonly (readonly [number, number, number])[],
    finalStandPos: readonly [number, number, number],
    userStandPos: readonly [number, number, number]
  ): void;
  syncState(input: ThreeStageSyncInput): void;
  getTelemetry(): Gate3DTelemetry;
  dispose(): VramSnapshot;
}

export type UnifiedPalace3DHandle = SadarDarwaza3DHandle;

export const THREE_QUALITY_SPECS: Readonly<Record<ThreeQualityTier, ThreeQualitySpec>> = {
  ultra: {
    tier: 'ultra',
    maxPixelRatio: 2.0,
    antialias: true,
    shadowsEnabled: true,
    particleMultiplier: 1.0,
  },
  balanced: {
    tier: 'balanced',
    maxPixelRatio: 1.25,
    antialias: true,
    shadowsEnabled: false,
    particleMultiplier: 0.65,
  },
  performance: {
    tier: 'performance',
    maxPixelRatio: 0.85,
    antialias: false,
    shadowsEnabled: false,
    particleMultiplier: 0.35,
  },
};

export const THREE_TARGET_DRAW_CALL_LIMIT = 30;
export const THREE_INSTANCED_PROVING_TRIANGLE_FLOOR = 100_000;

export function resolveThreePixelRatio(deviceDpr: number, tier: ThreeQualityTier): number {
  const safeDpr = Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1;
  const spec = THREE_QUALITY_SPECS[tier];
  return Number(Math.min(safeDpr, spec.maxPixelRatio).toFixed(3));
}
