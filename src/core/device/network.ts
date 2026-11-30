import type { PerformanceTier } from '../contracts/chamber';
import type {
  EffectiveConnectionType,
  NetworkOverridePreset,
  NetworkProfile,
  StreamingPolicy,
} from '../contracts/streaming';

interface NetworkInformationLike extends EventTarget {
  readonly effectiveType?: string;
  readonly saveData?: boolean;
  readonly downlink?: number;
  readonly rtt?: number;
}

interface NavigatorWithConnection extends Navigator {
  readonly connection?: NetworkInformationLike;
  readonly mozConnection?: NetworkInformationLike;
  readonly webkitConnection?: NetworkInformationLike;
}

const SSR_BASELINE_NETWORK: NetworkProfile = Object.freeze({
  isServer: true,
  isSupported: false,
  online: true,
  effectiveType: '4g',
  saveData: false,
  downlinkMbps: 10,
  rttMs: 50,
  isOverridden: false,
});

function normalizeEffectiveType(raw: string | undefined): EffectiveConnectionType {
  switch (raw) {
    case 'slow-2g':
    case '2g':
    case '3g':
    case '4g':
      return raw;
    default:
      return 'unknown';
  }
}

function getConnectionObject(): NetworkInformationLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as NavigatorWithConnection;
  return nav.connection ?? nav.mozConnection ?? nav.webkitConnection;
}

export function getBaselineNetworkProfile(): NetworkProfile {
  return SSR_BASELINE_NETWORK;
}

export function resolveNetworkProfile(
  override: NetworkOverridePreset = 'auto'
): NetworkProfile {
  if (override !== 'auto') {
    switch (override) {
      case 'fast-4g':
        return {
          isServer: false,
          isSupported: true,
          online: true,
          effectiveType: '4g',
          saveData: false,
          downlinkMbps: 25,
          rttMs: 30,
          isOverridden: true,
        };
      case 'slow-3g':
        return {
          isServer: false,
          isSupported: true,
          online: true,
          effectiveType: '3g',
          saveData: false,
          downlinkMbps: 1.2,
          rttMs: 280,
          isOverridden: true,
        };
      case 'save-data':
        return {
          isServer: false,
          isSupported: true,
          online: true,
          effectiveType: '4g',
          saveData: true,
          downlinkMbps: 5,
          rttMs: 90,
          isOverridden: true,
        };
      case 'offline':
        return {
          isServer: false,
          isSupported: true,
          online: false,
          effectiveType: 'slow-2g',
          saveData: false,
          downlinkMbps: 0,
          rttMs: null,
          isOverridden: true,
        };
    }
  }

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return SSR_BASELINE_NETWORK;
  }

  const conn = getConnectionObject();
  const online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;

  if (!conn) {
    return {
      isServer: false,
      isSupported: false,
      online,
      effectiveType: 'unknown',
      saveData: false,
      downlinkMbps: null,
      rttMs: null,
      isOverridden: false,
    };
  }

  return {
    isServer: false,
    isSupported: true,
    online,
    effectiveType: normalizeEffectiveType(conn.effectiveType),
    saveData: Boolean(conn.saveData),
    downlinkMbps: typeof conn.downlink === 'number' ? conn.downlink : null,
    rttMs: typeof conn.rtt === 'number' ? conn.rtt : null,
    isOverridden: false,
  };
}

export function resolveStreamingPolicy(
  network: NetworkProfile,
  performanceTier: PerformanceTier
): StreamingPolicy {
  if (
    !network.online ||
    network.saveData ||
    network.effectiveType === '2g' ||
    network.effectiveType === 'slow-2g'
  ) {
    const reason = !network.online
      ? 'offline'
      : network.saveData
        ? 'save-data enabled'
        : `slow connection (${network.effectiveType})`;
    return {
      mode: 'minimal',
      maxWarmEntries: 1,
      prefetchNext: false,
      prefetchPrev: false,
      prewarmAssets: false,
      reason,
    };
  }

  if (network.effectiveType === '3g' || performanceTier === 'minimal') {
    const reason =
      network.effectiveType === '3g' ? '3g connection' : 'minimal device performance tier';
    return {
      mode: 'conservative',
      maxWarmEntries: 2,
      prefetchNext: true,
      prefetchPrev: false,
      prewarmAssets: false,
      reason,
    };
  }

  return {
    mode: 'aggressive',
    maxWarmEntries: 4,
    prefetchNext: true,
    prefetchPrev: true,
    prewarmAssets: true,
    reason: network.isSupported
      ? `${network.effectiveType} network + ${performanceTier} tier`
      : `default (${performanceTier} tier)`,
  };
}

export function subscribeNetworkProfile(
  listener: (profile: NetworkProfile) => void,
  override: NetworkOverridePreset = 'auto'
): () => void {
  if (typeof window === 'undefined' || override !== 'auto') {
    return () => {};
  }

  const notify = () => {
    listener(resolveNetworkProfile('auto'));
  };

  window.addEventListener('online', notify);
  window.addEventListener('offline', notify);

  const conn = getConnectionObject();
  conn?.addEventListener?.('change', notify);

  return () => {
    window.removeEventListener('online', notify);
    window.removeEventListener('offline', notify);
    conn?.removeEventListener?.('change', notify);
  };
}
