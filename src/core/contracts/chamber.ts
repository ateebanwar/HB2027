export type ActId = string;
export type ChamberId = string;

import type { AtmosphereSnapshot } from './atmosphere';
import type { ChamberBlueprint, DiwanEntry } from './blueprint';
import type { GestureEvent, TiltVector } from './input';
import type { CameraPose } from './spatial';
import type {
  AssetPrewarmHint,
  SlidingWindowSnapshot,
  StreamingTelemetryEvent,
} from './streaming';
import type { ThreeSceneTelemetry, VramSnapshot } from './three-stage';

export type PerformanceTier = 'minimal' | 'balanced' | 'high' | 'ultra';
export type InputModality = 'touch' | 'pointer' | 'hybrid';
export type ViewportClass = 'compact' | 'medium' | 'expanded' | 'ultrawide';
export type ViewportTier = 'mobile-sm' | 'mobile' | 'tablet' | 'desktop' | 'ultrawide-4k';
export type MotionPreference = 'full' | 'reduced';
export type OrientationMode = 'portrait' | 'landscape';

export interface SafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface DeviceCapabilities {
  readonly isServer: boolean;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly dpr: number;
  readonly aspectRatio: number;
  readonly orientation: OrientationMode;
  readonly viewportClass: ViewportClass;
  readonly viewportTier: ViewportTier;
  readonly inputModality: InputModality;
  readonly motionPreference: MotionPreference;
  readonly performanceTier: PerformanceTier;
  readonly webglSupported: boolean;
  readonly webgl2Supported: boolean;
  readonly hardwareConcurrency: number;
  readonly deviceMemoryGB: number | null;
  readonly maxTouchPoints: number;
  readonly safeAreaInsets: SafeAreaInsets;
}

export type HeavyLibraryId = 'gsap' | 'three' | 'framer-motion' | 'web-audio' | (string & {});

export type DisposableLike =
  | (() => void)
  | { readonly dispose: () => void }
  | { readonly kill: () => void }
  | { readonly destroy: () => void };

export type SandboxResourceKind =
  | 'raf'
  | 'timeout'
  | 'interval'
  | 'listener'
  | 'canvas'
  | 'disposable';

export interface SandboxMetrics {
  readonly chamberId: ChamberId;
  readonly activeCount: number;
  readonly totalAllocated: number;
  readonly totalDisposed: number;
  readonly byKind: Readonly<Record<SandboxResourceKind, number>>;
  readonly isDisposed: boolean;
  readonly leakDetected: boolean;
}

export type SandboxRafCallback = (
  dtMs: number,
  elapsedMs: number,
  timestampMs: number
) => void;

export interface ChamberSandbox {
  readonly chamberId: ChamberId;
  readonly isDisposed: boolean;
  registerRaf(callback: SandboxRafCallback, label?: string): () => void;
  registerTimeout(callback: () => void, delayMs: number): () => void;
  registerInterval(callback: () => void, intervalMs: number): () => void;
  registerListener<K extends keyof WindowEventMap>(
    target: Window,
    type: K,
    listener: (event: WindowEventMap[K]) => void,
    options?: AddEventListenerOptions | boolean
  ): () => void;
  registerListener(
    target: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: AddEventListenerOptions | boolean
  ): () => void;
  registerCanvas(canvas: HTMLCanvasElement): () => void;
  registerDisposable(resource: DisposableLike, label?: string): () => void;
  getMetrics(): SandboxMetrics;
  dispose(): SandboxMetrics;
}

export type QualityBudgetTier = 'ultra' | 'balanced' | 'performance';

export interface QualityBudget {
  readonly tier: QualityBudgetTier;
  readonly resolutionScale: 1 | 0.85 | 0.7;
  readonly particleMultiplier: 1 | 0.65 | 0.35;
  readonly averageFps: number;
  readonly jitterMs: number;
  readonly isPausedByVisibility: boolean;
}

export interface ChamberCapabilities {
  readonly requiresWebGL?: boolean;
  readonly supportsReducedMotion: boolean;
  readonly recommendedTier: PerformanceTier;
  readonly heavyLibraries?: readonly HeavyLibraryId[];
  readonly supportedOrientations?: readonly OrientationMode[];
}

export type ChamberLifecyclePhase =
  | 'unloaded'
  | 'loading'
  | 'mounted'
  | 'active'
  | 'paused'
  | 'disposed'
  | 'error';

export type ChamberStatus =
  | 'unloaded'
  | 'loading'
  | 'ready'
  | 'active'
  | 'paused'
  | 'completed'
  | 'error'
  | 'disposed';

export type ChamberErrorCategory =
  | 'chunk-load'
  | 'timeout'
  | 'aborted'
  | 'invalid-module'
  | 'render-crash'
  | 'runtime';

export interface ChamberErrorReport {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly category: ChamberErrorCategory;
  readonly message: string;
  readonly timestamp: number;
  readonly recoverable: boolean;
}

export type ChamberTelemetryType =
  | 'load-start'
  | 'load-success'
  | 'load-error'
  | 'mount'
  | 'complete'
  | 'dispose'
  | 'crash';

export interface ChamberTelemetryEvent {
  readonly type: ChamberTelemetryType;
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly durationMs?: number;
  readonly timestamp: number;
  readonly detail?: string;
}

export interface ChamberLifecycleHooks {
  readonly onMount?: (context: ChamberLifecycleContext) => void | Promise<void>;
  readonly onActivate?: (context: ChamberLifecycleContext) => void;
  readonly onPause?: (context: ChamberLifecycleContext) => void;
  readonly onResize?: (capabilities: DeviceCapabilities) => void;
  readonly onCapabilityChange?: (capabilities: DeviceCapabilities) => void;
  readonly onDispose?: () => void;
}

export interface ChamberLifecycleContext {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly capabilities: DeviceCapabilities;
  readonly signal: AbortSignal;
  readonly sandbox: ChamberSandbox;
}

export interface ActMetadata {
  readonly id: ActId;
  readonly order: number;
  readonly slug: string;
  readonly titleKey: string;
  readonly subtitleKey?: string;
}

export interface ActDefinition extends ActMetadata {
  readonly chamberIds: readonly ChamberId[];
}

export interface ChamberMetadata {
  readonly id: ChamberId;
  readonly actId: ActId;
  readonly slug: string;
  readonly order: number;
  readonly titleKey: string;
  readonly capabilities: ChamberCapabilities;
  readonly estimatedChunkKb?: number;
  readonly preloadHint?: 'none' | 'intent' | 'adjacent';
  readonly assetHints?: readonly AssetPrewarmHint[];
  readonly blueprint?: ChamberBlueprint;
}

export interface CoreEventMap {
  readonly 'chamber:loading': { readonly chamberId: ChamberId };
  readonly 'chamber:mounted': { readonly chamberId: ChamberId; readonly durationMs: number };
  readonly 'chamber:completed': { readonly chamberId: ChamberId; readonly actId: ActId };
  readonly 'chamber:disposed': { readonly chamberId: ChamberId };
  readonly 'chamber:error': { readonly chamberId: ChamberId; readonly message: string };
  readonly 'chamber:telemetry': ChamberTelemetryEvent;
  readonly 'sandbox:metrics': SandboxMetrics;
  readonly 'sandbox:disposed': SandboxMetrics;
  readonly 'telemetry:frame-budget': QualityBudget;
  readonly 'streaming:window-updated': SlidingWindowSnapshot;
  readonly 'streaming:telemetry': StreamingTelemetryEvent;
  readonly 'spatial:camera-updated': CameraPose;
  readonly 'input:gesture': GestureEvent;
  readonly 'input:tilt': TiltVector;
  readonly 'diwan:unlocked': DiwanEntry;
  readonly 'atmosphere:changed': AtmosphereSnapshot;
  readonly 'three:telemetry': ThreeSceneTelemetry;
  readonly 'three:vram-disposed': VramSnapshot;
  readonly 'navigation:changed': {
    readonly from: string;
    readonly to: string;
    readonly reason: string;
  };
  readonly 'device:capabilities-changed': { readonly capabilities: DeviceCapabilities };
  readonly 'stage:resized': {
    readonly width: number;
    readonly height: number;
    readonly dpr: number;
  };
  readonly 'diagnostic:ping': { readonly source: string; readonly timestamp: number };
}

export type EventUnsubscribe = () => void;

export interface ScopedEventBus<TEventMap extends object = CoreEventMap> {
  on<K extends keyof TEventMap>(
    event: K,
    handler: (payload: TEventMap[K]) => void
  ): EventUnsubscribe;
  once<K extends keyof TEventMap>(
    event: K,
    handler: (payload: TEventMap[K]) => void
  ): EventUnsubscribe;
  emit<K extends keyof TEventMap>(event: K, payload: TEventMap[K]): void;
  dispose(): void;
  readonly isDisposed: boolean;
}

export interface ChamberMountProps {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly capabilities: DeviceCapabilities;
  readonly bus: ScopedEventBus<CoreEventMap>;
  readonly sandbox: ChamberSandbox;
  readonly qualityBudget?: QualityBudget;
  readonly onReady?: () => void;
  readonly onComplete?: () => void;
  readonly onError?: (error: Error) => void;
}

export type ChamberComponent<TProps = ChamberMountProps, TResult = unknown> = (
  props: TProps
) => TResult;

export interface ChamberModule<TComponent = ChamberComponent> {
  readonly default: TComponent;
  readonly meta?: Partial<ChamberMetadata>;
  readonly lifecycle?: ChamberLifecycleHooks;
}

export interface ChamberManifestEntry<TComponent = ChamberComponent> {
  readonly meta: ChamberMetadata;
  readonly load: () => Promise<ChamberModule<TComponent>>;
}

export interface ChamberAdjacency<TComponent = ChamberComponent> {
  readonly prev: ChamberManifestEntry<TComponent> | null;
  readonly next: ChamberManifestEntry<TComponent> | null;
  readonly prevActId: ActId | null;
  readonly nextActId: ActId | null;
  readonly isFirstInAct: boolean;
  readonly isLastInAct: boolean;
}

export interface ChamberRegistry<TComponent = ChamberComponent> {
  readonly count: number;
  getAct(actId: ActId): ActDefinition | undefined;
  getActBySlug(slug: string): ActDefinition | undefined;
  listActs(): readonly ActDefinition[];
  getChamber(chamberId: ChamberId): ChamberManifestEntry<TComponent> | undefined;
  getChamberBySlug(slug: string): ChamberManifestEntry<TComponent> | undefined;
  listChambersByAct(actId: ActId): readonly ChamberManifestEntry<TComponent>[];
  getAdjacency(chamberId: ChamberId): ChamberAdjacency<TComponent> | undefined;
  hasAct(actId: ActId): boolean;
  hasChamber(chamberId: ChamberId): boolean;
  resolve(chamberId: ChamberId, options?: ResolveOptions): Promise<ChamberModule<TComponent>>;
}

export interface ResolveOptions {
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly forceReload?: boolean;
}
