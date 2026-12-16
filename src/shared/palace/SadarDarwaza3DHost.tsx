'use client';

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { DeviceCapabilities, QualityBudget } from '@core/contracts/chamber';
import type { CameraPose } from '@core/contracts/spatial';
import type { StargazingHudSnapshot } from '@core/contracts/stargazing-room';
import type {
  AvatarCompanionState,
  BirthdayMomentStage,
  CourtyardInteractionCallbacks,
  FlyBackToGateOptions,
  Gate3DTelemetry,
  GateFlyThroughOptions,
  GateFlyThroughTelemetry,
  MemoryGalleryHudSnapshot,
  PalacePreloadProgress,
  PalaceStageTelemetry,
  SadarDarwaza3DHandle,
  SealProjectedOffset,
  VramSnapshot,
} from '@core/contracts/three-stage';
import { ROOM_THEME_BLUEPRINTS } from '@core/contracts/room-themes';
import {
  bakeDoorNameplateTexture,
  bakeNastaleeqCalligraphyTexture,
  type BakedCalligraphyTexture,
} from '@shared/typography/calligraphy-baker';

export interface SealChargeBridge {
  setCharge(progress: number, engaged: boolean): void;
  triggerMilestonePulse(milestoneIndex: number): void;
  triggerSurge(): void;
  startFlyThrough(options?: GateFlyThroughOptions): boolean;
  flyBackToGate(options?: FlyBackToGateOptions): boolean;
  syncPalaceZone(zone: 'gate' | 'courtyard'): void;
  setPreloaderUnlocked?(unlocked: boolean): void;
  applyDroneScrollDelta(deltaNormalized: number): void;
  applyDroneHorizontalDelta(deltaNormalized: number): void;
  applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number): void;
  tapExteriorGate(): boolean;
  toggleExteriorGate(): boolean;
  handleCanvasTap(normalizedX: number, normalizedY: number): string | null;
  focusWingDoor(actId: string | null): void;
  closeBirthdayLetter(): boolean;
  stepMemoryVideoSlide(delta: -1 | 1): boolean;
  setMemoryCardFloating(floating: boolean): boolean;
  exitMemoryFocusLock(): boolean;
  setMemoryVideoReaderOpen(open: boolean): boolean;
  toggleMemoryVideoPlayback(): boolean;
  updateStargazingWishText(wishText: string): boolean;
  submitStargazingWishLetter(wishText: string): boolean;
  closeStargazingWishLetter(): boolean;
  setTelescopeActive(active: boolean): boolean;
  panTelescopeView(deltaYawRad: number, deltaPitchRad: number): boolean;
  setTelescopeZoom(zoom: number): boolean;
  setCourtyardCallbacks(callbacks: CourtyardInteractionCallbacks): void;
  setAvatarState(state: AvatarCompanionState): void;
  getAvatarState(): AvatarCompanionState;
  escortAlongWaypoints(
    waypoints: readonly (readonly [number, number, number])[],
    finalStandPos: readonly [number, number, number],
    userStandPos: readonly [number, number, number]
  ): void;
  getFlyThroughTelemetry(): GateFlyThroughTelemetry | null;
  getPalaceStageTelemetry(): PalaceStageTelemetry | null;
  setCameraPose(pose: CameraPose): void;
}

export interface SadarDarwaza3DHostProps {
  readonly capabilities: DeviceCapabilities;
  readonly qualityBudget: QualityBudget;
  readonly cameraPose: CameraPose;
  readonly initialZone?: 'gate' | 'courtyard';
  readonly doorOpenProgress?: number;
  readonly sealChargeBridgeRef?: MutableRefObject<SealChargeBridge | null>;
  readonly onSealScreenOffset?: (offset: SealProjectedOffset) => void;
  readonly onSceneReady?: (telemetry: Gate3DTelemetry) => void;
  readonly onTelemetryUpdate?: (telemetry: Gate3DTelemetry) => void;
  readonly onPreloadProgress?: (progress: PalacePreloadProgress) => void;
  readonly onFrameDelta?: (dtMs: number) => void;
  readonly onVramDisposed?: (snapshot: VramSnapshot) => void;
  readonly onWingDoorEnterCommit?: (actId: string) => void;
  readonly onFocusedDoorChange?: (actId: string | null, titleUrdu: string | null) => void;
  readonly onEntranceCelebration?: () => void;
  readonly onBirthdayStageChange?: (stage: BirthdayMomentStage) => void;
  readonly onMemoryGalleryStateChange?: (state: MemoryGalleryHudSnapshot) => void;
  readonly onStargazingStateChange?: (state: StargazingHudSnapshot) => void;
  readonly onExteriorPhaseChange?: CourtyardInteractionCallbacks['onExteriorPhaseChange'];
}

const WING_DOOR_PLAQUE_SPECS = Object.values(ROOM_THEME_BLUEPRINTS).map((bp) => ({
  actId: bp.actId,
  titleUrdu: bp.titleUrdu,
  subtitleEnglish: bp.titleEnglish,
}));

/**
 * Persistent pure-React Three.js stage host (zero runtime `three` imports here).
 * Loads UnifiedPalaceStage (Sadar Darwaza gate + Markazi Sehan furnished mansion),
 * bakes crisp Urdu plaques onto a GPU atlas, and disposes 100% of VRAM on full unmount.
 */
export function SadarDarwaza3DHost({
  capabilities,
  qualityBudget,
  cameraPose,
  initialZone = 'gate',
  doorOpenProgress = 0,
  sealChargeBridgeRef,
  onSealScreenOffset,
  onSceneReady,
  onTelemetryUpdate,
  onPreloadProgress,
  onFrameDelta,
  onVramDisposed,
  onWingDoorEnterCommit,
  onFocusedDoorChange,
  onEntranceCelebration,
  onBirthdayStageChange,
  onMemoryGalleryStateChange,
  onStargazingStateChange,
  onExteriorPhaseChange,
}: SadarDarwaza3DHostProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<SadarDarwaza3DHandle | null>(null);
  const capabilitiesRef = useRef(capabilities);
  const qualityBudgetRef = useRef(qualityBudget);
  const cameraPoseRef = useRef(cameraPose);
  const initialZoneRef = useRef(initialZone);
  const doorProgressRef = useRef(doorOpenProgress);
  const sealBridgeRefProp = useRef(sealChargeBridgeRef);
  const onSealOffsetRef = useRef(onSealScreenOffset);
  const onSceneReadyRef = useRef(onSceneReady);
  const onTelemetryRef = useRef(onTelemetryUpdate);
  const onPreloadProgressRef = useRef(onPreloadProgress);
  const onFrameDeltaRef = useRef(onFrameDelta);
  const onDisposedRef = useRef(onVramDisposed);
  const onWingEnterRef = useRef(onWingDoorEnterCommit);
  const onFocusedDoorRef = useRef(onFocusedDoorChange);
  const onEntranceCelebrationRef = useRef(onEntranceCelebration);
  const onBirthdayStageRef = useRef(onBirthdayStageChange);
  const onMemoryGalleryStateRef = useRef(onMemoryGalleryStateChange);
  const onStargazingStateRef = useRef(onStargazingStateChange);
  const onExteriorPhaseRef = useRef(onExteriorPhaseChange);

  const [isReady, setIsReady] = useState(false);
  const [telemetry, setTelemetry] = useState<Gate3DTelemetry | null>(null);

  useEffect(() => {
    capabilitiesRef.current = capabilities;
    qualityBudgetRef.current = qualityBudget;
    cameraPoseRef.current = cameraPose;
    initialZoneRef.current = initialZone;
    doorProgressRef.current = doorOpenProgress;
    sealBridgeRefProp.current = sealChargeBridgeRef;
    onSealOffsetRef.current = onSealScreenOffset;
    onSceneReadyRef.current = onSceneReady;
    onTelemetryRef.current = onTelemetryUpdate;
    onPreloadProgressRef.current = onPreloadProgress;
    onFrameDeltaRef.current = onFrameDelta;
    onDisposedRef.current = onVramDisposed;
    onWingEnterRef.current = onWingDoorEnterCommit;
    onFocusedDoorRef.current = onFocusedDoorChange;
    onEntranceCelebrationRef.current = onEntranceCelebration;
    onBirthdayStageRef.current = onBirthdayStageChange;
    onMemoryGalleryStateRef.current = onMemoryGalleryStateChange;
    onStargazingStateRef.current = onStargazingStateChange;
    onExteriorPhaseRef.current = onExteriorPhaseChange;

    const handle = handleRef.current;
    const container = hostRef.current;
    if (handle && container) {
      handle.syncState({
        qualityTier: qualityBudget.tier,
        deviceDpr: capabilities.dpr,
        viewportWidth: Math.max(1, container.clientWidth || capabilities.viewportWidth),
        viewportHeight: Math.max(1, container.clientHeight || capabilities.viewportHeight),
        particleMultiplier: qualityBudget.particleMultiplier,
        reducedMotion: capabilities.motionPreference === 'reduced',
        cameraPose,
      });
    }
  }, [
    capabilities,
    qualityBudget,
    cameraPose,
    initialZone,
    doorOpenProgress,
    sealChargeBridgeRef,
    onSealScreenOffset,
    onSceneReady,
    onTelemetryUpdate,
    onPreloadProgress,
    onFrameDelta,
    onVramDisposed,
    onWingDoorEnterCommit,
    onFocusedDoorChange,
    onEntranceCelebration,
    onBirthdayStageChange,
    onMemoryGalleryStateChange,
    onStargazingStateChange,
    onExteriorPhaseChange,
  ]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) {
      return;
    }

    const abortController = new AbortController();
    let active = true;
    let bakedCalligraphy: BakedCalligraphyTexture | null = null;

    const mount = async () => {
      try {
        const currentTier = qualityBudgetRef.current.tier;
        const plaqueDpr = Math.min(1.5, capabilitiesRef.current.dpr);

        const sealBakePromise = bakeNastaleeqCalligraphyTexture({
          text: 'رُخسار',
          logicalWidth: currentTier === 'performance' ? 512 : 1024,
          logicalHeight: currentTier === 'performance' ? 256 : 512,
          dpr: capabilitiesRef.current.dpr,
        });

        const plaquesBakePromise = Promise.all(
          WING_DOOR_PLAQUE_SPECS.map((spec) =>
            bakeDoorNameplateTexture({
              titleUrdu: spec.titleUrdu,
              subtitleEnglish: spec.subtitleEnglish,
              dpr: plaqueDpr,
            }).then((tex) => ({ spec, tex }))
          )
        );

        const { mountUnifiedPalaceStage } = await import(
          '@engine/three/stages/UnifiedPalaceStage'
        );
        if (!active || abortController.signal.aborted) {
          const unusedSeal = await sealBakePromise.catch(() => null);
          unusedSeal?.dispose();
          const unusedPlaques = await plaquesBakePromise.catch(() => []);
          unusedPlaques.forEach((p) => p.tex.dispose());
          return;
        }

        const stageHandle = await mountUnifiedPalaceStage(container, {
          capabilities: capabilitiesRef.current,
          qualityBudget: qualityBudgetRef.current,
          cameraPose: cameraPoseRef.current,
          initialZone: initialZoneRef.current,
          doorOpenProgress: doorProgressRef.current,
          signal: abortController.signal,
          onReady: (snapshot) => {
            if (!active) return;
            setTelemetry(snapshot);
            setIsReady(true);
            onSceneReadyRef.current?.(snapshot);
          },
          onTelemetry: (snapshot) => {
            if (!active) return;
            setTelemetry((prev) => {
              if (
                prev &&
                prev.drawCalls === snapshot.drawCalls &&
                prev.triangles === snapshot.triangles &&
                prev.geometries === snapshot.geometries &&
                prev.textures === snapshot.textures &&
                prev.qualityTier === snapshot.qualityTier &&
                prev.appliedDpr === snapshot.appliedDpr &&
                prev.sealTextureReady === snapshot.sealTextureReady &&
                Math.abs(prev.doorOpenProgress - snapshot.doorOpenProgress) < 0.05
              ) {
                return prev;
              }
              return snapshot;
            });
            onTelemetryRef.current?.(snapshot);
          },
          onFrameDelta: (dtMs) => {
            if (!active) return;
            onFrameDeltaRef.current?.(dtMs);
          },
          onPreloadProgress: (prog) => {
            if (!active) return;
            onPreloadProgressRef.current?.(prog);
          },
          onSealScreenOffset: (offset) => {
            if (!active) return;
            onSealOffsetRef.current?.(offset);
          },
          courtyardCallbacks: {
            onWingDoorEnterCommit: (actId) => {
              if (!active) return;
              onWingEnterRef.current?.(actId);
            },
            onFocusedDoorChange: (actId, titleUrdu) => {
              if (!active) return;
              onFocusedDoorRef.current?.(actId, titleUrdu);
            },
            onEntranceCelebration: () => {
              if (!active) return;
              onEntranceCelebrationRef.current?.();
            },
            onBirthdayStageChange: (stage) => {
              if (!active) return;
              onBirthdayStageRef.current?.(stage);
            },
            onMemoryGalleryStateChange: (memState) => {
              if (!active) return;
              onMemoryGalleryStateRef.current?.(memState);
            },
            onStargazingStateChange: (starState) => {
              if (!active) return;
              onStargazingStateRef.current?.(starState);
            },
            onExteriorPhaseChange: (phase) => {
              if (!active) return;
              onExteriorPhaseRef.current?.(phase);
            },
          },
        });

        if (!active || abortController.signal.aborted) {
          stageHandle.dispose();
          const unusedSeal = await sealBakePromise.catch(() => null);
          unusedSeal?.dispose();
          const unusedPlaques = await plaquesBakePromise.catch(() => []);
          unusedPlaques.forEach((p) => p.tex.dispose());
          return;
        }

        handleRef.current = stageHandle;
        stageHandle.syncPalaceZone(initialZoneRef.current);

        function readFlyThroughTelemetry(): GateFlyThroughTelemetry | null {
          return handleRef.current?.getGateFlyThroughTelemetry() ?? null;
        }
        function readPalaceStageTelemetry(): PalaceStageTelemetry | null {
          return handleRef.current?.getPalaceStageTelemetry() ?? null;
        }
        const win = window as Window & {
          __QASR_GET_FLYTHROUGH_TELEMETRY__?: () => GateFlyThroughTelemetry | null;
          __QASR_GET_PALACE_STAGE_TELEMETRY__?: () => PalaceStageTelemetry | null;
        };
        win.__QASR_GET_FLYTHROUGH_TELEMETRY__ = readFlyThroughTelemetry;
        win.__QASR_GET_PALACE_STAGE_TELEMETRY__ = readPalaceStageTelemetry;

        if (sealBridgeRefProp.current) {
          sealBridgeRefProp.current.current = {
            setCharge(progress: number, engaged: boolean) {
              stageHandle.setSealEngaged(engaged);
              stageHandle.setSealChargeProgress(progress);
            },
            triggerMilestonePulse(milestoneIndex: number) {
              stageHandle.triggerSealMilestonePulse(milestoneIndex);
            },
            triggerSurge() {
              stageHandle.triggerSealUnlockSurge();
            },
            startFlyThrough(flyOptions?: GateFlyThroughOptions) {
              stageHandle.startGateFlyThrough(flyOptions);
              return true;
            },
            flyBackToGate(backOptions?: FlyBackToGateOptions) {
              stageHandle.flyBackToGate(backOptions);
              return true;
            },
            syncPalaceZone(zone: 'gate' | 'courtyard') {
              stageHandle.syncPalaceZone(zone);
            },
            setPreloaderUnlocked(unlocked: boolean) {
              stageHandle.setPreloaderUnlocked?.(unlocked);
            },
            applyDroneScrollDelta(deltaNormalized: number) {
              stageHandle.applyDroneScrollDelta(deltaNormalized);
            },
            applyDroneHorizontalDelta(deltaNormalized: number) {
              stageHandle.applyDroneHorizontalDelta(deltaNormalized);
            },
            applyFppLookDelta(deltaYawRad: number, deltaPitchRad: number) {
              stageHandle.applyFppLookDelta(deltaYawRad, deltaPitchRad);
            },
            tapExteriorGate() {
              return stageHandle.tapExteriorGate();
            },
            toggleExteriorGate() {
              return stageHandle.toggleExteriorGate();
            },
            handleCanvasTap(normalizedX: number, normalizedY: number) {
              return stageHandle.handleCanvasTap(normalizedX, normalizedY);
            },
            focusWingDoor(actId: string | null) {
              stageHandle.focusWingDoor(actId);
            },
            closeBirthdayLetter() {
              return stageHandle.closeBirthdayLetter?.() ?? false;
            },
            stepMemoryVideoSlide(delta: -1 | 1) {
              return stageHandle.stepMemoryVideoSlide?.(delta) ?? false;
            },
            setMemoryCardFloating(floating: boolean) {
              return stageHandle.setMemoryCardFloating?.(floating) ?? false;
            },
            exitMemoryFocusLock() {
              return stageHandle.exitMemoryFocusLock?.() ?? false;
            },
            setMemoryVideoReaderOpen(open: boolean) {
              return stageHandle.setMemoryVideoReaderOpen?.(open) ?? false;
            },
            toggleMemoryVideoPlayback() {
              return stageHandle.toggleMemoryVideoPlayback?.() ?? false;
            },
            updateStargazingWishText(wishText: string) {
              return stageHandle.updateStargazingWishText?.(wishText) ?? false;
            },
            submitStargazingWishLetter(wishText: string) {
              return stageHandle.submitStargazingWishLetter?.(wishText) ?? false;
            },
            closeStargazingWishLetter() {
              return stageHandle.closeStargazingWishLetter?.() ?? false;
            },
            setTelescopeActive(active: boolean) {
              return stageHandle.setTelescopeActive?.(active) ?? false;
            },
            panTelescopeView(deltaYawRad: number, deltaPitchRad: number) {
              return stageHandle.panTelescopeView?.(deltaYawRad, deltaPitchRad) ?? false;
            },
            setTelescopeZoom(zoom: number) {
              return stageHandle.setTelescopeZoom?.(zoom) ?? false;
            },
            setCourtyardCallbacks(callbacks: CourtyardInteractionCallbacks) {
              stageHandle.setCourtyardCallbacks(callbacks);
            },
            setAvatarState(nextState: AvatarCompanionState) {
              stageHandle.setAvatarState(nextState);
            },
            getAvatarState() {
              return stageHandle.getAvatarState();
            },
            escortAlongWaypoints(
              waypoints: readonly (readonly [number, number, number])[],
              finalStandPos: readonly [number, number, number],
              userStandPos: readonly [number, number, number]
            ) {
              stageHandle.escortAlongWaypoints(waypoints, finalStandPos, userStandPos);
            },
            getFlyThroughTelemetry() {
              return stageHandle.getGateFlyThroughTelemetry();
            },
            getPalaceStageTelemetry() {
              return stageHandle.getPalaceStageTelemetry();
            },
            setCameraPose(nextPose: CameraPose) {
              cameraPoseRef.current = nextPose;
              stageHandle.syncState({
                qualityTier: qualityBudgetRef.current.tier,
                deviceDpr: capabilitiesRef.current.dpr,
                viewportWidth: Math.max(
                  1,
                  container.clientWidth || capabilitiesRef.current.viewportWidth
                ),
                viewportHeight: Math.max(
                  1,
                  container.clientHeight || capabilitiesRef.current.viewportHeight
                ),
                particleMultiplier: qualityBudgetRef.current.particleMultiplier,
                reducedMotion: capabilitiesRef.current.motionPreference === 'reduced',
                cameraPose: nextPose,
              });
            },
          };
        }

        const [nextSealBaked, nextWingPlaques] = await Promise.all([
          sealBakePromise,
          plaquesBakePromise,
        ]);
        if (!active || abortController.signal.aborted) {
          nextSealBaked.dispose();
          nextWingPlaques.forEach((p) => p.tex.dispose());
          return;
        }

        bakedCalligraphy = nextSealBaked;
        stageHandle.setSealCalligraphyCanvas(bakedCalligraphy.canvas);

        stageHandle.setWingDoorNamesCanvases(
          nextWingPlaques.map((p) => ({
            actId: p.spec.actId,
            titleUrdu: p.spec.titleUrdu,
            canvas: p.tex.canvas,
          }))
        );
        // Atlas copies pixel data synchronously; release intermediate 2D canvases immediately.
        nextWingPlaques.forEach((p) => p.tex.dispose());
      } catch (err) {
        // Fallback gracefully to the instant 2D SVG architectural silhouette if WebGL is unavailable.
        const win = window as Window & { __QASR_LAST_MOUNT_ERROR__?: string };
        win.__QASR_LAST_MOUNT_ERROR__ = err instanceof Error ? err.stack ?? err.message : String(err);
      }
    };

    void mount();

    return () => {
      active = false;
      abortController.abort();
      const win = window as Window & {
        __QASR_GET_FLYTHROUGH_TELEMETRY__?: () => GateFlyThroughTelemetry | null;
        __QASR_GET_PALACE_STAGE_TELEMETRY__?: () => PalaceStageTelemetry | null;
        __QASR_LAST_VRAM_DISPOSED__?: VramSnapshot;
      };
      if (win.__QASR_GET_FLYTHROUGH_TELEMETRY__) {
        delete win.__QASR_GET_FLYTHROUGH_TELEMETRY__;
      }
      if (win.__QASR_GET_PALACE_STAGE_TELEMETRY__) {
        delete win.__QASR_GET_PALACE_STAGE_TELEMETRY__;
      }
      if (sealBridgeRefProp.current) {
        sealBridgeRefProp.current.current = null;
      }
      const existing = handleRef.current;
      handleRef.current = null;
      if (existing) {
        const vram = existing.dispose();
        win.__QASR_LAST_VRAM_DISPOSED__ = vram;
        onDisposedRef.current?.(vram);
      }
      bakedCalligraphy?.dispose();
      bakedCalligraphy = null;
    };
  }, []);

  return (
    <div
      data-three-gate-slot="true"
      data-three-palace-persistent="true"
      data-three-ready={String(isReady)}
      data-three-seal-tex-ready={String(telemetry?.sealTextureReady ?? false)}
      data-three-backend={telemetry?.backend ?? 'loading'}
      data-three-compile-mode={telemetry?.compileMode ?? 'pending'}
      data-three-compile-ms={telemetry?.compileDurationMs ?? 0}
      data-three-draw-calls={telemetry?.drawCalls ?? 0}
      data-three-triangles={telemetry?.triangles ?? 0}
      data-three-geometries={telemetry?.geometries ?? 0}
      data-three-textures={telemetry?.textures ?? 0}
      data-three-context-lost-count={telemetry?.contextLostCount ?? 0}
      className="pointer-events-none fixed inset-0 z-0"
      style={{
        opacity: isReady ? 1 : 0,
        transition: 'opacity 550ms cubic-bezier(0.22, 1, 0.36, 1)',
      }}
    >
      <div ref={hostRef} className="h-full w-full" />
    </div>
  );
}
