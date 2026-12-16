'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AtmosphereSnapshot, CircadianOverride } from '@core/contracts/atmosphere';
import type { AudioTelemetrySnapshot } from '@core/contracts/audio';
import type { DiwanSnapshot, UrduCouplet } from '@core/contracts/blueprint';
import type { ActDefinition, ActId, ChamberId, PerformanceTier } from '@core/contracts/chamber';
import type {
  NavigationAction,
  NavigationState,
  NavigationTopologyPort,
  PalaceLocation,
  TeleportTarget,
} from '@core/contracts/navigation';
import type {
  NetworkOverridePreset,
  NetworkProfile,
  SlidingWindowSnapshot,
  StreamingPolicy,
} from '@core/contracts/streaming';
import {
  getBaselineAtmosphereSnapshot,
  resolveAtmosphereSnapshot,
} from '@core/atmosphere/resolver';
import {
  getBaselineNetworkProfile,
  resolveNetworkProfile,
  resolveStreamingPolicy,
  subscribeNetworkProfile,
} from '@core/device/network';
import { createEmptyDiwanSnapshot, createDiwanLedger } from '@core/diwan/ledger';
import { coreEventBus } from '@core/events/bus';
import {
  createInitialNavigationState,
  decodeLocationHash,
  encodeLocationHash,
  formatLocationKey,
  getLocationDepth,
  getSpatialParent,
  isHistorySnapshot,
  locationsEqual,
  navigationReducer,
  resolveNextLocation,
  resolvePrevLocation,
  toHistorySnapshot,
  validateLocationWithTopology,
} from '@core/navigation/machine';
import {
  createEmptyProgressSnapshot,
  createProgressStore,
  type ProgressSnapshot,
  type StorageBackendMode,
} from '@core/storage/progress-store';
import {
  createSynthEngine,
  type ChimeKind,
  type SynthAudioStatus,
  type SynthEngineSnapshot,
} from '@engine/audio/synth-engine';
import { createSlidingWindowEngine } from '@engine/streaming/sliding-window';
import { chamberRegistry } from '@registry/resolver';

export interface PalaceContextValue {
  readonly state: NavigationState;
  readonly progress: ProgressSnapshot;
  readonly acts: readonly ActDefinition[];
  readonly storageBackend: StorageBackendMode;
  readonly isHydrated: boolean;
  readonly networkProfile: NetworkProfile;
  readonly networkOverride: NetworkOverridePreset;
  readonly streamingPolicy: StreamingPolicy;
  readonly slidingWindow: SlidingWindowSnapshot;
  readonly diwan: DiwanSnapshot;
  readonly atmosphere: AtmosphereSnapshot;
  readonly atmosphereOverride: CircadianOverride;
  readonly audioState: SynthEngineSnapshot;
  setNetworkOverride(preset: NetworkOverridePreset): void;
  setAtmosphereOverride(override: CircadianOverride): void;
  unlockDiwanCouplet(couplet: UrduCouplet): DiwanSnapshot;
  resetDiwan(): void;
  unlockAudio(): Promise<SynthAudioStatus>;
  playAudioChime(kind: ChimeKind, progress?: number): boolean;
  toggleAudioDrone(): boolean;
  setAudioMuted(muted: boolean): void;
  setSealChargeIntensity(progress: number): void;
  setAtmosphereMood(periodId: string, level: string): void;
  setAmbientDucking(scale: number): void;
  getAudioTelemetry(): AudioTelemetrySnapshot;
  evictWarmCache(): void;
  enterPalace(): void;
  openCorridor(actId: ActId): void;
  enterChamber(actId: ActId, chamberId: ChamberId): void;
  stepUp(): void;
  nextChamber(): void;
  prevChamber(): void;
  teleportTo(target: TeleportTarget): void;
  markChamberCompleted(chamberId: ChamberId): void;
  markChamberErrored(chamberId: ChamberId): void;
  resetProgress(): void;
}

const PalaceContext = createContext<PalaceContextValue | null>(null);

function buildAncestorChain(location: PalaceLocation): PalaceLocation[] {
  const chain: PalaceLocation[] = [];
  let cursor: PalaceLocation = location;
  chain.unshift(cursor);
  while (cursor.level !== 'gate') {
    cursor = getSpatialParent(cursor);
    chain.unshift(cursor);
  }
  return chain;
}

function syncBrowserHistory(location: PalaceLocation, mode: 'push' | 'replace'): void {
  if (typeof window === 'undefined' || !window.history) return;
  const snapshot = toHistorySnapshot(location);
  const hash = encodeLocationHash(location);
  try {
    if (mode === 'replace') {
      window.history.replaceState(snapshot, '', hash);
    } else {
      window.history.pushState(snapshot, '', hash);
    }
  } catch {
    // Ignore history exceptions in restricted embedded contexts.
  }
}

export interface PalaceProviderProps {
  readonly performanceTier?: PerformanceTier;
  readonly children: ReactNode;
}

export function PalaceProvider({
  performanceTier = 'balanced',
  children,
}: PalaceProviderProps) {
  const topology = useMemo<NavigationTopologyPort>(() => chamberRegistry.createTopologyPort(), []);
  const acts = useMemo(() => chamberRegistry.listActs(), []);
  const progressStore = useMemo(() => createProgressStore(), []);
  const diwanLedger = useMemo(() => createDiwanLedger(), []);
  const synthEngine = useMemo(() => createSynthEngine(), []);
  const slidingWindowEngine = useMemo(
    () => createSlidingWindowEngine({ registry: chamberRegistry }),
    []
  );

  const reducerWithTopology = useCallback(
    (prevState: NavigationState, action: NavigationAction) =>
      navigationReducer(prevState, action, topology),
    [topology]
  );

  const [state, dispatch] = useReducer(reducerWithTopology, undefined, () =>
    createInitialNavigationState()
  );
  const [progress, setProgress] = useState<ProgressSnapshot>(() => createEmptyProgressSnapshot());
  const [diwan, setDiwan] = useState<DiwanSnapshot>(() => createEmptyDiwanSnapshot());
  const [storageBackend, setStorageBackend] = useState<StorageBackendMode>('memory');
  const [isHydrated, setIsHydrated] = useState(false);

  const [networkOverride, setNetworkOverride] = useState<NetworkOverridePreset>('auto');
  const [networkProfile, setNetworkProfile] = useState<NetworkProfile>(getBaselineNetworkProfile);
  const [slidingWindow, setSlidingWindow] = useState<SlidingWindowSnapshot>(() =>
    slidingWindowEngine.getSnapshot()
  );

  const [atmosphereOverride, setAtmosphereOverride] = useState<CircadianOverride>('auto');
  const [clockDate, setClockDate] = useState<Date | null>(null);
  const [audioState, setAudioState] = useState<SynthEngineSnapshot>(() => synthEngine.getState());

  const streamingPolicy = useMemo(
    () => resolveStreamingPolicy(networkProfile, performanceTier),
    [networkProfile, performanceTier]
  );

  const activeActId: ActId | null =
    state.location.level === 'corridor' || state.location.level === 'chamber'
      ? state.location.actId
      : null;

  const atmosphere = useMemo<AtmosphereSnapshot>(() => {
    if (clockDate === null) {
      return getBaselineAtmosphereSnapshot();
    }
    return resolveAtmosphereSnapshot(clockDate, activeActId, atmosphereOverride);
  }, [activeActId, atmosphereOverride, clockDate]);

  useEffect(() => {
    if (clockDate !== null) {
      coreEventBus.emit('atmosphere:changed', atmosphere);
    }
  }, [atmosphere, clockDate]);

  const stateRef = useRef<NavigationState>(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const commitTransition = useCallback(
    (action: NavigationAction, historyMode: 'push' | 'replace' | 'none') => {
      const current = stateRef.current;
      const next = navigationReducer(current, action, topology);
      dispatch(action);

      if (!locationsEqual(current.location, next.location)) {
        const updatedProgress = progressStore.recordLocation(next.location);
        setProgress(updatedProgress);

        if (historyMode !== 'none') {
          syncBrowserHistory(next.location, historyMode);
        }

        coreEventBus.emit('navigation:changed', {
          from: formatLocationKey(current.location),
          to: formatLocationKey(next.location),
          reason: next.lastReason,
        });
      }
    },
    [progressStore, topology]
  );

  useEffect(() => {
    const unsubWindow = slidingWindowEngine.subscribe((snapshot) => {
      setSlidingWindow(snapshot);
    });
    const unsubAudio = synthEngine.subscribe((snapshot) => {
      setAudioState(snapshot);
    });
    const win = window as Window & {
      __QASR_GET_AUDIO_TELEMETRY__?: () => AudioTelemetrySnapshot;
    };
    win.__QASR_GET_AUDIO_TELEMETRY__ = () => synthEngine.getAudioTelemetry();

    return () => {
      if (win.__QASR_GET_AUDIO_TELEMETRY__) {
        delete win.__QASR_GET_AUDIO_TELEMETRY__;
      }
      unsubWindow();
      unsubAudio();
      slidingWindowEngine.dispose();
      synthEngine.dispose();
    };
  }, [slidingWindowEngine, synthEngine]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      setNetworkProfile(resolveNetworkProfile(networkOverride));
    });
    const unsubNetwork = subscribeNetworkProfile((profile) => {
      setNetworkProfile(profile);
    }, networkOverride);

    return () => {
      window.cancelAnimationFrame(frameId);
      unsubNetwork();
    };
  }, [networkOverride]);

  useEffect(() => {
    if (!isHydrated) return;
    slidingWindowEngine.update(state.location, streamingPolicy);
  }, [isHydrated, slidingWindowEngine, state.location, streamingPolicy]);

  useEffect(() => {
    const frameId = window.requestAnimationFrame(() => {
      const backend = progressStore.getBackendMode();
      setStorageBackend(backend);

      const loadedProgress = progressStore.load();
      setProgress(loadedProgress);
      setDiwan(diwanLedger.getSnapshot());
      setClockDate(new Date());
      setAudioState(synthEngine.syncEnvironment());

      const searchParams = new URLSearchParams(window.location.search);
      const explicitZone = searchParams.get('zone');
      const hashLocation =
        explicitZone && window.location.hash
          ? decodeLocationHash(window.location.hash, topology)
          : null;

      // Always initialize on `/` strictly at the distant exterior estate gate unless explicit `?zone=` debug param exists
      const initialTarget =
        explicitZone === 'courtyard'
          ? hashLocation ?? ({ level: 'courtyard' } as const)
          : hashLocation ?? ({ level: 'gate' } as const);

      if (!explicitZone || !isHistorySnapshot(window.history.state)) {
        const chain = buildAncestorChain(initialTarget);
        chain.forEach((loc, idx) => {
          syncBrowserHistory(loc, idx === 0 ? 'replace' : 'push');
        });
      }

      if (!locationsEqual(stateRef.current.location, initialTarget)) {
        dispatch({ type: 'HYDRATE', location: initialTarget });
        const recorded = progressStore.recordLocation(initialTarget);
        setProgress(recorded);
      }

      setIsHydrated(true);
    });

    const clockInterval = window.setInterval(() => {
      setClockDate(new Date());
    }, 60_000);

    const handlePopState = (event: PopStateEvent) => {
      if (isHistorySnapshot(event.state)) {
        const valid = validateLocationWithTopology(event.state.location, topology);
        if (valid) {
          commitTransition({ type: 'SYNC_FROM_HISTORY', location: valid }, 'none');
          return;
        }
      }

      const fromHash = window.location.hash
        ? decodeLocationHash(window.location.hash, topology)
        : null;
      if (fromHash) {
        commitTransition({ type: 'SYNC_FROM_HISTORY', location: fromHash }, 'none');
        return;
      }

      const current = stateRef.current.location;
      if (getLocationDepth(current) > 0) {
        const parent = getSpatialParent(current);
        commitTransition({ type: 'SYNC_FROM_HISTORY', location: parent }, 'replace');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.clearInterval(clockInterval);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [commitTransition, diwanLedger, progressStore, synthEngine, topology]);

  const unlockDiwanCouplet = useCallback(
    (couplet: UrduCouplet): DiwanSnapshot => {
      const next = diwanLedger.unlockCouplet(couplet);
      setDiwan(next);
      const entry = next.entries.find((e) => e.couplet.id === couplet.id);
      if (entry) {
        coreEventBus.emit('diwan:unlocked', entry);
      }
      return next;
    },
    [diwanLedger]
  );

  const resetDiwan = useCallback(() => {
    setDiwan(diwanLedger.reset());
  }, [diwanLedger]);

  const unlockAudio = useCallback(() => synthEngine.unlockAudio(), [synthEngine]);
  const playAudioChime = useCallback(
    (kind: ChimeKind, progress?: number) => synthEngine.playChime(kind, progress),
    [synthEngine]
  );
  const toggleAudioDrone = useCallback(() => {
    if (synthEngine.getState().droneActive) {
      synthEngine.stopDrone();
      return false;
    }
    return synthEngine.startDrone(110);
  }, [synthEngine]);
  const setAudioMuted = useCallback(
    (muted: boolean) => synthEngine.setMuted(muted),
    [synthEngine]
  );
  const setSealChargeIntensity = useCallback(
    (progress: number) => synthEngine.setSealChargeIntensity(progress),
    [synthEngine]
  );
  const setAtmosphereMood = useCallback(
    (periodId: string, level: string) => synthEngine.setAtmosphereMood(periodId, level),
    [synthEngine]
  );
  const setAmbientDucking = useCallback(
    (scale: number) => synthEngine.setAmbientDucking(scale),
    [synthEngine]
  );
  const getAudioTelemetry = useCallback(
    () => synthEngine.getAudioTelemetry(),
    [synthEngine]
  );

  const evictWarmCache = useCallback(() => {
    slidingWindowEngine.evictAll();
  }, [slidingWindowEngine]);

  const enterPalace = useCallback(() => {
    commitTransition({ type: 'ENTER_PALACE' }, 'push');
  }, [commitTransition]);

  const openCorridor = useCallback(
    (actId: ActId) => {
      commitTransition({ type: 'OPEN_CORRIDOR', actId }, 'push');
    },
    [commitTransition]
  );

  const enterChamber = useCallback(
    (actId: ActId, chamberId: ChamberId) => {
      commitTransition({ type: 'ENTER_CHAMBER', actId, chamberId }, 'push');
    },
    [commitTransition]
  );

  const stepUp = useCallback(() => {
    commitTransition({ type: 'STEP_UP', reason: 'step-back' }, 'push');
  }, [commitTransition]);

  const nextChamber = useCallback(() => {
    const target = resolveNextLocation(stateRef.current.location, topology);
    commitTransition({ type: 'NEXT_CHAMBER', target }, 'push');
  }, [commitTransition, topology]);

  const prevChamber = useCallback(() => {
    const target = resolvePrevLocation(stateRef.current.location, topology);
    commitTransition({ type: 'PREV_CHAMBER', target }, 'push');
  }, [commitTransition, topology]);

  const teleportTo = useCallback(
    (target: TeleportTarget) => {
      commitTransition({ type: 'TELEPORT', target, reason: 'teleport' }, 'push');
    },
    [commitTransition]
  );

  const markChamberCompleted = useCallback(
    (chamberId: ChamberId) => {
      setProgress(progressStore.markCompleted(chamberId));
    },
    [progressStore]
  );

  const markChamberErrored = useCallback(
    (chamberId: ChamberId) => {
      setProgress(progressStore.markErrored(chamberId));
    },
    [progressStore]
  );

  const resetProgress = useCallback(() => {
    const empty = progressStore.reset();
    setProgress(empty);
    commitTransition({ type: 'TELEPORT', target: { level: 'gate' }, reason: 'entry' }, 'replace');
  }, [commitTransition, progressStore]);

  const value = useMemo<PalaceContextValue>(
    () => ({
      state,
      progress,
      acts,
      storageBackend,
      isHydrated,
      networkProfile,
      networkOverride,
      streamingPolicy,
      slidingWindow,
      diwan,
      atmosphere,
      atmosphereOverride,
      audioState,
      setNetworkOverride,
      setAtmosphereOverride,
      unlockDiwanCouplet,
      resetDiwan,
      unlockAudio,
      playAudioChime,
      toggleAudioDrone,
      setAudioMuted,
      setSealChargeIntensity,
      setAtmosphereMood,
      setAmbientDucking,
      getAudioTelemetry,
      evictWarmCache,
      enterPalace,
      openCorridor,
      enterChamber,
      stepUp,
      nextChamber,
      prevChamber,
      teleportTo,
      markChamberCompleted,
      markChamberErrored,
      resetProgress,
    }),
    [
      state,
      progress,
      acts,
      storageBackend,
      isHydrated,
      networkProfile,
      networkOverride,
      streamingPolicy,
      slidingWindow,
      diwan,
      atmosphere,
      atmosphereOverride,
      audioState,
      unlockDiwanCouplet,
      resetDiwan,
      unlockAudio,
      playAudioChime,
      toggleAudioDrone,
      setAudioMuted,
      setSealChargeIntensity,
      setAtmosphereMood,
      setAmbientDucking,
      getAudioTelemetry,
      evictWarmCache,
      enterPalace,
      openCorridor,
      enterChamber,
      stepUp,
      nextChamber,
      prevChamber,
      teleportTo,
      markChamberCompleted,
      markChamberErrored,
      resetProgress,
    ]
  );

  return <PalaceContext.Provider value={value}>{children}</PalaceContext.Provider>;
}

export function usePalace(): PalaceContextValue {
  const ctx = useContext(PalaceContext);
  if (!ctx) {
    throw new Error('usePalace must be used within a PalaceProvider.');
  }
  return ctx;
}
