import type {
  DeviceCapabilities,
  InputModality,
  MotionPreference,
  OrientationMode,
  PerformanceTier,
  SafeAreaInsets,
  ViewportClass,
  ViewportTier,
} from '../contracts/chamber';

interface NavigatorWithDeviceMemory extends Navigator {
  readonly deviceMemory?: number;
}

const SSR_BASELINE_CAPABILITIES: DeviceCapabilities = Object.freeze({
  isServer: true,
  viewportWidth: 390,
  viewportHeight: 844,
  dpr: 1,
  aspectRatio: 390 / 844,
  orientation: 'portrait',
  viewportClass: 'compact',
  viewportTier: 'mobile',
  inputModality: 'touch',
  motionPreference: 'full',
  performanceTier: 'balanced',
  webglSupported: false,
  webgl2Supported: false,
  hardwareConcurrency: 4,
  deviceMemoryGB: null,
  maxTouchPoints: 0,
  safeAreaInsets: Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 }),
});

interface CachedWebGLProbe {
  readonly webglSupported: boolean;
  readonly webgl2Supported: boolean;
}

let cachedWebGLProbe: CachedWebGLProbe | null = null;

function probeWebGLOnce(): CachedWebGLProbe {
  if (cachedWebGLProbe) {
    return cachedWebGLProbe;
  }
  if (typeof document === 'undefined') {
    return { webglSupported: false, webgl2Supported: false };
  }

  let webglSupported = false;
  let webgl2Supported = false;

  try {
    const canvas = document.createElement('canvas');
    const gl2 = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    });
    if (gl2) {
      webgl2Supported = true;
      webglSupported = true;
      gl2.getExtension('WEBGL_lose_context')?.loseContext();
    } else {
      const gl1 =
        canvas.getContext('webgl', { alpha: false, antialias: false }) ??
        canvas.getContext('experimental-webgl');
      if (gl1 && 'getExtension' in gl1) {
        webglSupported = true;
        (gl1 as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
      }
    }
  } catch {
    webglSupported = false;
    webgl2Supported = false;
  }

  cachedWebGLProbe = { webglSupported, webgl2Supported };
  return cachedWebGLProbe;
}

export function classifyViewport(width: number): ViewportClass {
  if (width < 640) return 'compact';
  if (width < 1024) return 'medium';
  if (width < 2560) return 'expanded';
  return 'ultrawide';
}

export function classifyViewportTier(width: number): ViewportTier {
  if (width < 375) return 'mobile-sm';
  if (width < 768) return 'mobile';
  if (width < 1280) return 'tablet';
  if (width < 2560) return 'desktop';
  return 'ultrawide-4k';
}

function detectInputModality(maxTouchPoints: number): InputModality {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return maxTouchPoints > 0 ? 'touch' : 'pointer';
  }
  const hasCoarse = window.matchMedia('(any-pointer: coarse)').matches;
  const hasFine = window.matchMedia('(any-pointer: fine)').matches;

  if (hasCoarse && hasFine) return 'hybrid';
  if (hasCoarse || maxTouchPoints > 0) return 'touch';
  return 'pointer';
}

function detectMotionPreference(): MotionPreference {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'full';
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced' : 'full';
}

function classifyPerformanceTier(params: {
  hardwareConcurrency: number;
  deviceMemoryGB: number | null;
  webglSupported: boolean;
  webgl2Supported: boolean;
  dpr: number;
}): PerformanceTier {
  const { hardwareConcurrency, deviceMemoryGB, webglSupported, webgl2Supported, dpr } = params;

  if (!webglSupported || hardwareConcurrency <= 2 || (deviceMemoryGB !== null && deviceMemoryGB <= 2)) {
    return 'minimal';
  }

  if (
    webgl2Supported &&
    hardwareConcurrency >= 8 &&
    (deviceMemoryGB === null || deviceMemoryGB >= 8) &&
    dpr <= 3
  ) {
    return 'ultra';
  }

  if (webgl2Supported && hardwareConcurrency >= 4 && (deviceMemoryGB === null || deviceMemoryGB >= 4)) {
    return 'high';
  }

  return 'balanced';
}

function readSafeAreaInsets(): SafeAreaInsets {
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

export function getBaselineCapabilities(): DeviceCapabilities {
  return SSR_BASELINE_CAPABILITIES;
}

export function getDeviceCapabilities(): DeviceCapabilities {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return SSR_BASELINE_CAPABILITIES;
  }

  const viewportWidth = Math.max(1, Math.round(window.innerWidth));
  const viewportHeight = Math.max(1, Math.round(window.innerHeight));
  const dpr = Math.min(4, Math.max(1, Number((window.devicePixelRatio || 1).toFixed(2))));
  const aspectRatio = Number((viewportWidth / viewportHeight).toFixed(4));
  const orientation: OrientationMode = viewportWidth >= viewportHeight ? 'landscape' : 'portrait';

  const nav = navigator as NavigatorWithDeviceMemory;
  const hardwareConcurrency = Math.max(1, nav.hardwareConcurrency || 4);
  const deviceMemoryGB = typeof nav.deviceMemory === 'number' ? nav.deviceMemory : null;
  const maxTouchPoints = Math.max(0, nav.maxTouchPoints || 0);

  const { webglSupported, webgl2Supported } = probeWebGLOnce();
  const inputModality = detectInputModality(maxTouchPoints);
  const motionPreference = detectMotionPreference();
  const viewportClass = classifyViewport(viewportWidth);
  const viewportTier = classifyViewportTier(viewportWidth);
  const performanceTier = classifyPerformanceTier({
    hardwareConcurrency,
    deviceMemoryGB,
    webglSupported,
    webgl2Supported,
    dpr,
  });

  return {
    isServer: false,
    viewportWidth,
    viewportHeight,
    dpr,
    aspectRatio,
    orientation,
    viewportClass,
    viewportTier,
    inputModality,
    motionPreference,
    performanceTier,
    webglSupported,
    webgl2Supported,
    hardwareConcurrency,
    deviceMemoryGB,
    maxTouchPoints,
    safeAreaInsets: readSafeAreaInsets(),
  };
}

function capabilitiesEqual(a: DeviceCapabilities, b: DeviceCapabilities): boolean {
  return (
    a.isServer === b.isServer &&
    a.viewportWidth === b.viewportWidth &&
    a.viewportHeight === b.viewportHeight &&
    a.dpr === b.dpr &&
    a.orientation === b.orientation &&
    a.viewportClass === b.viewportClass &&
    a.viewportTier === b.viewportTier &&
    a.inputModality === b.inputModality &&
    a.motionPreference === b.motionPreference &&
    a.performanceTier === b.performanceTier &&
    a.webglSupported === b.webglSupported &&
    a.webgl2Supported === b.webgl2Supported
  );
}

let cachedClientSnapshot: DeviceCapabilities | null = null;

export function getDeviceCapabilitiesSnapshot(): DeviceCapabilities {
  if (typeof window === 'undefined') {
    return SSR_BASELINE_CAPABILITIES;
  }
  const next = getDeviceCapabilities();
  if (cachedClientSnapshot && capabilitiesEqual(cachedClientSnapshot, next)) {
    return cachedClientSnapshot;
  }
  cachedClientSnapshot = next;
  return next;
}

export function subscribeDeviceCapabilities(
  listener: (capabilities: DeviceCapabilities) => void
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let current = getDeviceCapabilitiesSnapshot();
  let rafId = 0;

  const scheduleNotify = () => {
    if (rafId !== 0) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = 0;
      const next = getDeviceCapabilitiesSnapshot();
      if (next !== current) {
        current = next;
        listener(next);
      }
    });
  };

  window.addEventListener('resize', scheduleNotify, { passive: true });
  window.addEventListener('orientationchange', scheduleNotify, { passive: true });

  const mediaQueries: MediaQueryList[] = [];
  if (typeof window.matchMedia === 'function') {
    const queries = [
      '(prefers-reduced-motion: reduce)',
      '(any-pointer: coarse)',
      '(any-pointer: fine)',
    ];
    for (const query of queries) {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', scheduleNotify);
      mediaQueries.push(mql);
    }
  }

  return () => {
    if (rafId !== 0) {
      window.cancelAnimationFrame(rafId);
    }
    window.removeEventListener('resize', scheduleNotify);
    window.removeEventListener('orientationchange', scheduleNotify);
    for (const mql of mediaQueries) {
      mql.removeEventListener('change', scheduleNotify);
    }
  };
}
