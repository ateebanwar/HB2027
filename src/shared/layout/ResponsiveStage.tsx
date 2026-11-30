'use client';

import { useEffect, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import type { AtmosphereTokens } from '@core/contracts/atmosphere';
import type { DeviceCapabilities } from '@core/contracts/chamber';
import type { StageMetrics } from '@core/contracts/spatial';
import {
  getBaselineCapabilities,
  getDeviceCapabilitiesSnapshot,
  subscribeDeviceCapabilities,
} from '@core/device/profiler';
import { clampUnit } from '@core/spatial/camera-math';

export interface StageRectLike {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function computeStageScale(viewportWidth: number): number {
  const clamped = Math.min(1.5, Math.max(0.75, viewportWidth / 1280));
  return Number(clamped.toFixed(3));
}

export function getStageMetricsFromCapabilities(capabilities: DeviceCapabilities): StageMetrics {
  return {
    width: capabilities.viewportWidth,
    height: capabilities.viewportHeight,
    scale: computeStageScale(capabilities.viewportWidth),
  };
}

export function normalizeStageCoordinates(
  clientX: number,
  clientY: number,
  rect: StageRectLike
): { readonly normalizedX: number; readonly normalizedY: number } {
  const safeWidth = Math.max(1, rect.width);
  const safeHeight = Math.max(1, rect.height);
  const relX = (clientX - rect.left) / safeWidth;
  const relY = (clientY - rect.top) / safeHeight;

  return {
    normalizedX: Number(clampUnit(relX * 2 - 1).toFixed(4)),
    normalizedY: Number(clampUnit(relY * 2 - 1).toFixed(4)),
  };
}

export function readStageMetricsFromDom(element?: Element | null): StageMetrics {
  if (typeof window === 'undefined') {
    return { width: 390, height: 844, scale: 0.75 };
  }
  const target =
    element ??
    (typeof document !== 'undefined' ? document.querySelector('[data-stage-root="true"]') : null);

  if (target) {
    const styles = window.getComputedStyle(target);
    const w = parseFloat(styles.getPropertyValue('--stage-width'));
    const h = parseFloat(styles.getPropertyValue('--stage-height'));
    const s = parseFloat(styles.getPropertyValue('--stage-scale'));
    if (Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0 && Number.isFinite(s) && s > 0) {
      return { width: w, height: h, scale: s };
    }
  }

  return {
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
    scale: computeStageScale(window.innerWidth),
  };
}

export interface ResponsiveStageProps {
  readonly children: ReactNode | ((capabilities: DeviceCapabilities) => ReactNode);
  readonly onCapabilitiesChange?: (capabilities: DeviceCapabilities) => void;
  readonly atmosphereTokens?: AtmosphereTokens;
  readonly immersive?: boolean;
}

export function ResponsiveStage({
  children,
  onCapabilitiesChange,
  atmosphereTokens,
  immersive = false,
}: ResponsiveStageProps) {
  const capabilities = useSyncExternalStore(
    subscribeDeviceCapabilities,
    getDeviceCapabilitiesSnapshot,
    getBaselineCapabilities
  );

  useEffect(() => {
    if (!capabilities.isServer) {
      onCapabilitiesChange?.(capabilities);
    }
  }, [capabilities, onCapabilitiesChange]);

  const stageScale = computeStageScale(capabilities.viewportWidth);
  const stageStyle: CSSProperties & Record<string, string | number> = {
    '--stage-width': `${capabilities.viewportWidth}px`,
    '--stage-height': `${capabilities.viewportHeight}px`,
    '--stage-scale': stageScale,
    '--stage-vw': `${capabilities.viewportWidth}px`,
    '--stage-vh': `${capabilities.viewportHeight}px`,
    '--stage-dpr': capabilities.dpr,
    ...(atmosphereTokens ?? {}),
  };

  return (
    <div
      className={
        immersive ? 'qasr-stage-viewport qasr-stage-viewport--immersive' : 'qasr-stage-viewport'
      }
      style={stageStyle}
      data-stage-root="true"
      data-hydrated={capabilities.isServer ? 'false' : 'true'}
      data-viewport-class={capabilities.viewportClass}
      data-viewport-tier={capabilities.viewportTier}
      data-performance-tier={capabilities.performanceTier}
      data-input-modality={capabilities.inputModality}
      data-motion={capabilities.motionPreference}
      data-orientation={capabilities.orientation}
    >
      <main
        className={
          immersive
            ? 'qasr-stage-container qasr-stage-container--immersive'
            : 'qasr-stage-container'
        }
      >
        {typeof children === 'function' ? children(capabilities) : children}
      </main>
    </div>
  );
}
