import type {
  AudioContextLifecycleState,
  AudioTelemetrySnapshot,
  ProceduralAudioPort,
} from '@core/contracts/audio';
import { createNocturnalAmbientBed, type NocturnalAmbientBed } from './ambient-bed';

export type SynthAudioStatus =
  | 'locked'
  | 'unlocked'
  | 'suspended'
  | 'muted'
  | 'unsupported';

export type ChimeKind =
  | 'tap'
  | 'seal'
  | 'seal-tick'
  | 'unlock'
  | 'complete'
  | 'celebration'
  | 'balloon-pop'
  | 'letter-unfold'
  | 'star-descent';

const NOCTURNAL_SCALE_HZ = [220, 277.18, 329.63, 440] as const;
const MUTE_RAMP_SEC = 0.18;

export interface SynthEngineSnapshot {
  readonly status: SynthAudioStatus;
  readonly isUnlocked: boolean;
  readonly isMuted: boolean;
  readonly droneActive: boolean;
  readonly ambientActive: boolean;
  readonly activeNodeCount: number;
  readonly totalNodesCreated: number;
  readonly totalNodesDisposed: number;
}

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface ChimeStep {
  readonly freqHz: number;
  readonly delaySec: number;
  readonly durationSec: number;
  readonly peakGain: number;
  readonly waveform: OscillatorType;
}

const CHIME_RECIPES: Record<ChimeKind, readonly ChimeStep[]> = {
  tap: [{ freqHz: 528, delaySec: 0, durationSec: 0.09, peakGain: 0.04, waveform: 'sine' }],
  seal: [
    { freqHz: 396, delaySec: 0, durationSec: 0.14, peakGain: 0.035, waveform: 'triangle' },
    { freqHz: 594, delaySec: 0.06, durationSec: 0.16, peakGain: 0.03, waveform: 'sine' },
  ],
  'seal-tick': [
    { freqHz: 220, delaySec: 0, durationSec: 0.18, peakGain: 0.036, waveform: 'sine' },
    { freqHz: 440, delaySec: 0.03, durationSec: 0.22, peakGain: 0.018, waveform: 'triangle' },
  ],
  unlock: [
    { freqHz: 440, delaySec: 0, durationSec: 0.16, peakGain: 0.045, waveform: 'sine' },
    { freqHz: 554.37, delaySec: 0.07, durationSec: 0.22, peakGain: 0.045, waveform: 'sine' },
    { freqHz: 659.25, delaySec: 0.14, durationSec: 0.32, peakGain: 0.05, waveform: 'sine' },
  ],
  complete: [
    { freqHz: 523.25, delaySec: 0, durationSec: 0.16, peakGain: 0.045, waveform: 'sine' },
    { freqHz: 659.25, delaySec: 0.08, durationSec: 0.2, peakGain: 0.045, waveform: 'sine' },
    { freqHz: 783.99, delaySec: 0.16, durationSec: 0.28, peakGain: 0.05, waveform: 'triangle' },
  ],
  celebration: [
    { freqHz: 528.0, delaySec: 0.02, durationSec: 0.24, peakGain: 0.05, waveform: 'sine' },
    { freqHz: 660.0, delaySec: 0.07, durationSec: 0.28, peakGain: 0.052, waveform: 'sine' },
    { freqHz: 792.0, delaySec: 0.13, durationSec: 0.34, peakGain: 0.054, waveform: 'triangle' },
    { freqHz: 1056.0, delaySec: 0.19, durationSec: 0.42, peakGain: 0.048, waveform: 'sine' },
    { freqHz: 1320.0, delaySec: 0.26, durationSec: 0.56, peakGain: 0.042, waveform: 'sine' },
    { freqHz: 1584.0, delaySec: 0.33, durationSec: 0.65, peakGain: 0.032, waveform: 'sine' },
  ],
  'balloon-pop': [
    { freqHz: 880.0, delaySec: 0.015, durationSec: 0.14, peakGain: 0.036, waveform: 'sine' },
    { freqHz: 1174.66, delaySec: 0.05, durationSec: 0.2, peakGain: 0.034, waveform: 'sine' },
    { freqHz: 1479.98, delaySec: 0.1, durationSec: 0.26, peakGain: 0.028, waveform: 'sine' },
  ],
  'letter-unfold': [
    { freqHz: 440, delaySec: 0.04, durationSec: 0.24, peakGain: 0.026, waveform: 'sine' },
    { freqHz: 554.37, delaySec: 0.12, durationSec: 0.32, peakGain: 0.028, waveform: 'triangle' },
    { freqHz: 659.25, delaySec: 0.2, durationSec: 0.38, peakGain: 0.024, waveform: 'sine' },
  ],
  'star-descent': [
    { freqHz: 523.25, delaySec: 0.02, durationSec: 0.38, peakGain: 0.038, waveform: 'sine' },
    { freqHz: 659.25, delaySec: 0.11, durationSec: 0.44, peakGain: 0.04, waveform: 'sine' },
    { freqHz: 783.99, delaySec: 0.20, durationSec: 0.52, peakGain: 0.036, waveform: 'triangle' },
    { freqHz: 1046.5, delaySec: 0.31, durationSec: 0.72, peakGain: 0.034, waveform: 'sine' },
  ],
};

function getAudioContextConstructor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (typeof window.AudioContext === 'function') return window.AudioContext;
  const win = window as unknown as WindowWithWebkitAudio;
  return typeof win.webkitAudioContext === 'function' ? win.webkitAudioContext : null;
}

export interface SynthEngine extends ProceduralAudioPort {
  unlockAudio(): Promise<SynthAudioStatus>;
  syncEnvironment(): SynthEngineSnapshot;
  playChime(kind: ChimeKind, progress?: number): boolean;
  startDrone(baseHz?: number): boolean;
  stopDrone(): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  setAmbientDucking(scale: number): void;
  getState(): SynthEngineSnapshot;
  subscribe(listener: (snapshot: SynthEngineSnapshot) => void): () => void;
  dispose(): void;
}

export function createSynthEngine(): SynthEngine {
  const listeners = new Set<(snapshot: SynthEngineSnapshot) => void>();
  const activeCleanups = new Set<() => void>();

  let ctx: AudioContext | null = null;
  let compressorNode: DynamicsCompressorNode | null = null;
  let masterGainNode: GainNode | null = null;
  let ambientBed: NocturnalAmbientBed | null = null;

  let sealOscFundamental: OscillatorNode | null = null;
  let sealOscFifth: OscillatorNode | null = null;
  let sealFifthMixGain: GainNode | null = null;
  let sealFilterNode: BiquadFilterNode | null = null;
  let sealHumGainNode: GainNode | null = null;

  let unlocked = false;
  let muted = false;
  let suspendedByVisibility = false;
  let droneStopper: (() => void) | null = null;
  let muteSuspendTimer: ReturnType<typeof setTimeout> | null = null;
  let activeNodeCount = 0;
  let totalNodesCreated = 0;
  let totalNodesDisposed = 0;
  let disposed = false;

  let moodPeriod = 'chandni-midnight';
  let palaceLevel = 'gate';
  let pendingChargeProgress = 0;

  // Start true on SSR/first hydration pass to prevent SSR text mismatch; syncEnvironment() updates post-mount.
  let supported = true;

  function onNodesCreated(count: number): void {
    activeNodeCount += count;
    totalNodesCreated += count;
  }

  function onNodesDisposed(count: number): void {
    activeNodeCount = Math.max(0, activeNodeCount - count);
    totalNodesDisposed += count;
  }

  function clearMuteSuspendTimer(): void {
    if (muteSuspendTimer !== null) {
      clearTimeout(muteSuspendTimer);
      muteSuspendTimer = null;
    }
  }

  function isAmbientActive(): boolean {
    return Boolean(
      !disposed && unlocked && !muted && !suspendedByVisibility && ambientBed?.isActive()
    );
  }

  function computeStatus(): SynthAudioStatus {
    if (!supported) return 'unsupported';
    if (muted) return 'muted';
    if (suspendedByVisibility) return 'suspended';
    if (!unlocked) return 'locked';
    return 'unlocked';
  }

  function getState(): SynthEngineSnapshot {
    return {
      status: computeStatus(),
      isUnlocked: unlocked,
      isMuted: muted,
      droneActive: droneStopper !== null,
      ambientActive: isAmbientActive(),
      activeNodeCount,
      totalNodesCreated,
      totalNodesDisposed,
    };
  }

  function resolveContextLifecycleState(): AudioContextLifecycleState {
    if (!supported) return 'unsupported';
    // Defer creating AudioContext until the first gesture so browsers never emit autoplay console warnings.
    if (!ctx) return 'suspended';
    if (ctx.state === 'running' || ctx.state === 'suspended' || ctx.state === 'closed') {
      return ctx.state;
    }
    return 'suspended';
  }

  function getAudioTelemetry(): AudioTelemetrySnapshot {
    const webAudioGain =
      sealHumGainNode && ctx && ctx.currentTime > 0.01
        ? Math.max(0, sealHumGainNode.gain.value - 0.0001)
        : unlocked && !muted && !suspendedByVisibility && pendingChargeProgress > 0.001
          ? Math.pow(pendingChargeProgress, 1.15) * 0.0749
          : 0;

    return {
      unlocked,
      muted,
      ambientActive: isAmbientActive(),
      contextState: resolveContextLifecycleState(),
      sealChargeGain: Number(webAudioGain.toFixed(5)),
      moodPeriod,
      palaceLevel,
    };
  }

  function notify(): void {
    const snap = getState();
    for (const listener of listeners) {
      listener(snap);
    }
  }

  function ensureMasterGraph(audioCtx: AudioContext): AudioNode {
    if (compressorNode && masterGainNode) {
      return compressorNode;
    }

    compressorNode = audioCtx.createDynamicsCompressor();
    compressorNode.threshold.setValueAtTime(-18, audioCtx.currentTime);
    compressorNode.knee.setValueAtTime(12, audioCtx.currentTime);
    compressorNode.ratio.setValueAtTime(4, audioCtx.currentTime);
    compressorNode.attack.setValueAtTime(0.01, audioCtx.currentTime);
    compressorNode.release.setValueAtTime(0.25, audioCtx.currentTime);

    masterGainNode = audioCtx.createGain();
    masterGainNode.gain.setValueAtTime(muted ? 0.0001 : 1.0, audioCtx.currentTime);

    compressorNode.connect(masterGainNode);
    masterGainNode.connect(audioCtx.destination);
    onNodesCreated(2);

    // Continuous seal charge resonance harmonic hum (D3 + A3 fifth -> resonant lowpass)
    sealOscFundamental = audioCtx.createOscillator();
    sealOscFifth = audioCtx.createOscillator();
    sealFifthMixGain = audioCtx.createGain();
    sealFilterNode = audioCtx.createBiquadFilter();
    sealHumGainNode = audioCtx.createGain();

    const now = audioCtx.currentTime;
    sealOscFundamental.type = 'sine';
    sealOscFundamental.frequency.setValueAtTime(146.83, now);

    sealOscFifth.type = 'triangle';
    sealOscFifth.frequency.setValueAtTime(220.0, now);
    sealFifthMixGain.gain.setValueAtTime(0.55, now);

    sealFilterNode.type = 'lowpass';
    sealFilterNode.frequency.setValueAtTime(260, now);
    sealFilterNode.Q.setValueAtTime(2.6, now);

    sealHumGainNode.gain.setValueAtTime(0.0001, now);

    sealOscFundamental.connect(sealFilterNode);
    sealOscFifth.connect(sealFifthMixGain);
    sealFifthMixGain.connect(sealFilterNode);
    sealFilterNode.connect(sealHumGainNode);
    sealHumGainNode.connect(compressorNode);

    sealOscFundamental.start(now);
    sealOscFifth.start(now);
    onNodesCreated(5);

    return compressorNode;
  }

  function applySealChargeNodes(progress: number): void {
    if (!ctx || !sealFilterNode || !sealHumGainNode || !sealOscFundamental || !sealOscFifth) {
      return;
    }

    const now = ctx.currentTime;
    const clamped = Math.max(0, Math.min(1, progress));
    const active = unlocked && !muted && !suspendedByVisibility && clamped > 0.001;

    const targetGain = active ? 0.0001 + Math.pow(clamped, 1.15) * 0.0749 : 0.0001;
    const targetCutoffHz = active ? 260 + clamped * (1450 - 260) : 260;
    const timeConstant = active ? 0.05 : 0.04;

    sealHumGainNode.gain.setTargetAtTime(targetGain, now, 0.08);
    sealFilterNode.frequency.setTargetAtTime(targetCutoffHz, now, timeConstant);
    sealOscFundamental.detune.setTargetAtTime(active ? clamped * 8 : 0, now, timeConstant);
    sealOscFifth.detune.setTargetAtTime(active ? -clamped * 10 : 0, now, timeConstant);
  }

  function rampMasterGain(targetGain: number, rampDurationSec: number): void {
    if (!ctx || !masterGainNode) return;
    const now = ctx.currentTime;
    const gainParam = masterGainNode.gain;
    const current = Math.max(0.0001, Math.min(1.0, gainParam.value));
    gainParam.cancelScheduledValues(now);
    gainParam.setValueAtTime(current, now);
    gainParam.exponentialRampToValueAtTime(
      Math.max(0.0001, Math.min(1.0, targetGain)),
      now + Math.max(0.02, rampDurationSec)
    );
  }

  function ensureAmbientBedStarted(): void {
    if (disposed || !ctx || muted || suspendedByVisibility || !unlocked) return;
    const bus = ensureMasterGraph(ctx);
    if (!ambientBed) {
      ambientBed = createNocturnalAmbientBed(
        ctx,
        bus,
        { onNodesCreated, onNodesDisposed },
        moodPeriod,
        palaceLevel
      );
      ambientBed.start();
    } else {
      ambientBed.setPaused(false);
    }
  }

  function suspendForLifecycle(hidden: boolean): void {
    if (disposed || !ctx || hidden === suspendedByVisibility) return;
    suspendedByVisibility = hidden;

    if (hidden) {
      clearMuteSuspendTimer();
      rampMasterGain(0.0001, 0.05);
      applySealChargeNodes(0);
      ambientBed?.setPaused(true);
      void ctx.suspend().catch(() => {});
    } else if (unlocked && !muted) {
      void ctx
        .resume()
        .then(() => {
          if (disposed || suspendedByVisibility || muted) return;
          rampMasterGain(1.0, MUTE_RAMP_SEC);
          ensureAmbientBedStarted();
          applySealChargeNodes(pendingChargeProgress);
          notify();
        })
        .catch(() => {});
    }
    notify();
  }

  const onVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    suspendForLifecycle(document.visibilityState === 'hidden');
  };

  const onPageHide = () => {
    suspendForLifecycle(true);
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide);
  }

  async function unlockAudio(): Promise<SynthAudioStatus> {
    if (typeof window !== 'undefined') {
      supported = getAudioContextConstructor() !== null;
    }
    if (disposed || !supported) {
      notify();
      return computeStatus();
    }

    const Ctor = getAudioContextConstructor();
    if (!Ctor) return 'unsupported';

    if (!ctx) {
      ctx = new Ctor();
    }

    ensureMasterGraph(ctx);

    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      unlocked = true;
      suspendedByVisibility =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';

      if (suspendedByVisibility || muted) {
        ambientBed?.setPaused(true);
        await ctx.suspend();
      } else {
        rampMasterGain(1.0, 0.08);
        ensureAmbientBedStarted();
        applySealChargeNodes(pendingChargeProgress);
      }
    } catch {
      unlocked = false;
    }

    notify();
    return computeStatus();
  }

  function trackVoiceNodes(
    osc: OscillatorNode,
    gain: GainNode,
    safetyDisposeAfterMs: number
  ): () => void {
    onNodesCreated(2);

    let cleaned = false;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (safetyTimer !== null) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      activeCleanups.delete(cleanup);
      try {
        osc.onended = null;
        osc.disconnect();
      } catch {
        // Ignore already disconnected nodes.
      }
      try {
        gain.disconnect();
      } catch {
        // Ignore already disconnected nodes.
      }
      onNodesDisposed(2);
      notify();
    };

    activeCleanups.add(cleanup);
    osc.onended = cleanup;
    if (safetyDisposeAfterMs > 0) {
      safetyTimer = setTimeout(cleanup, safetyDisposeAfterMs);
    }
    notify();
    return cleanup;
  }

  function resolveStepFrequency(
    kind: ChimeKind,
    stepIndex: number,
    defaultHz: number,
    progress?: number
  ): number {
    if (progress !== undefined && (kind === 'seal-tick' || kind === 'seal')) {
      const clamped = Math.max(0, Math.min(1, progress));
      const noteIdx = Math.min(
        NOCTURNAL_SCALE_HZ.length - 1,
        Math.floor(clamped * NOCTURNAL_SCALE_HZ.length)
      );
      const baseHz = NOCTURNAL_SCALE_HZ[noteIdx] ?? 220;
      return stepIndex === 0 ? baseHz : baseHz * 2;
    }
    return defaultHz;
  }

  function playChime(kind: ChimeKind, progress?: number): boolean {
    if (disposed || !unlocked || muted || suspendedByVisibility || !ctx) {
      return false;
    }

    const bus = ensureMasterGraph(ctx);
    const recipe = CHIME_RECIPES[kind];
    const baseTime = ctx.currentTime;

    if (kind === 'celebration' || kind === 'balloon-pop' || kind === 'letter-unfold') {
      const sampleRate = ctx.sampleRate || 44100;
      const isPaper = kind === 'letter-unfold';
      const isPop = kind === 'balloon-pop';
      const durSec = isPaper ? 0.32 : isPop ? 0.22 : 0.28;
      const frameCount = Math.max(128, Math.floor(sampleRate * durSec));
      const noiseBuf = ctx.createBuffer(1, frameCount, sampleRate);
      const ch = noiseBuf.getChannelData(0);
      for (let i = 0; i < frameCount; i += 1) {
        const t = i / frameCount;
        let env = isPaper ? Math.sin(t * Math.PI) * 0.55 : Math.exp(-t * (isPop ? 18.0 : 10.5));
        if (!isPaper) {
          // Crisp dual-stage party-popper confetti/sparkle crackle impulses
          const crackle =
            (Math.sin(t * 210) > 0.72 ? 0.42 : 0.0) * Math.exp(-t * 6.5) +
            (t < 0.045 ? 0.55 : 0.0);
          env = Math.min(1.0, env + crackle);
        }
        ch[i] = (Math.random() * 2 - 1) * env;
      }

      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuf;
      const popFilter = ctx.createBiquadFilter();
      popFilter.type = 'bandpass';
      popFilter.Q.setValueAtTime(isPaper ? 2.2 : 1.15, baseTime);
      popFilter.frequency.setValueAtTime(isPaper ? 1400 : isPop ? 2600 : 2100, baseTime);
      popFilter.frequency.exponentialRampToValueAtTime(isPaper ? 2600 : 520, baseTime + durSec * 0.85);

      const popGain = ctx.createGain();
      popGain.gain.setValueAtTime(0.0001, baseTime);
      popGain.gain.exponentialRampToValueAtTime(
        isPaper ? 0.045 : isPop ? 0.28 : 0.24,
        baseTime + (isPaper ? 0.06 : 0.003)
      );
      popGain.gain.exponentialRampToValueAtTime(0.0001, baseTime + durSec);

      noiseSrc.connect(popFilter);
      popFilter.connect(popGain);
      popGain.connect(bus);

      onNodesCreated(3);
      let cleanedBurst = false;
      let burstSafetyTimer: ReturnType<typeof setTimeout> | null = null;
      const cleanupBurst = () => {
        if (cleanedBurst) return;
        cleanedBurst = true;
        if (burstSafetyTimer !== null) {
          clearTimeout(burstSafetyTimer);
          burstSafetyTimer = null;
        }
        activeCleanups.delete(cleanupBurst);
        try {
          noiseSrc.onended = null;
          noiseSrc.disconnect();
          popFilter.disconnect();
          popGain.disconnect();
        } catch {
          // Ignore already disconnected nodes.
        }
        onNodesDisposed(3);
      };
      activeCleanups.add(cleanupBurst);
      noiseSrc.onended = cleanupBurst;
      burstSafetyTimer = setTimeout(cleanupBurst, Math.ceil(durSec * 1000) + 140);
      noiseSrc.start(baseTime);
      noiseSrc.stop(baseTime + durSec);

      if (!isPaper) {
        const thumpOsc = ctx.createOscillator();
        const thumpGain = ctx.createGain();
        thumpOsc.type = 'sine';
        thumpOsc.frequency.setValueAtTime(isPop ? 210 : 170, baseTime);
        thumpOsc.frequency.exponentialRampToValueAtTime(36, baseTime + 0.11);
        thumpGain.gain.setValueAtTime(0.0001, baseTime);
        thumpGain.gain.exponentialRampToValueAtTime(isPop ? 0.24 : 0.22, baseTime + 0.004);
        thumpGain.gain.exponentialRampToValueAtTime(0.0001, baseTime + 0.13);
        thumpOsc.connect(thumpGain);
        thumpGain.connect(bus);
        trackVoiceNodes(thumpOsc, thumpGain, 240);
        thumpOsc.start(baseTime);
        thumpOsc.stop(baseTime + 0.14);
      }
    }

    for (let i = 0; i < recipe.length; i += 1) {
      const step = recipe[i]!;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const freq = resolveStepFrequency(kind, i, step.freqHz, progress);

      osc.type = step.waveform;
      osc.frequency.setValueAtTime(freq, baseTime + step.delaySec);

      const startAt = baseTime + step.delaySec;
      const endAt = startAt + step.durationSec;

      gain.gain.setValueAtTime(0.0001, startAt);
      gain.gain.exponentialRampToValueAtTime(step.peakGain, startAt + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, endAt);

      osc.connect(gain);
      gain.connect(bus);

      trackVoiceNodes(osc, gain, Math.ceil((step.delaySec + step.durationSec) * 1000) + 120);

      osc.start(startAt);
      osc.stop(endAt + 0.01);
    }

    return true;
  }

  function stopDrone(): void {
    if (!droneStopper) return;
    const stopFn = droneStopper;
    droneStopper = null;
    stopFn();
    notify();
  }

  function startDrone(baseHz: number = 110): boolean {
    if (disposed || !unlocked || muted || suspendedByVisibility || !ctx) {
      return false;
    }
    if (droneStopper) return true;

    const bus = ensureMasterGraph(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseHz, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.025, now + 0.35);

    osc.connect(gain);
    gain.connect(bus);

    const releaseNodes = trackVoiceNodes(osc, gain, 0);
    osc.start(now);

    droneStopper = () => {
      try {
        osc.stop();
      } catch {
        // Ignore if already stopped.
      }
      releaseNodes();
    };
    notify();
    return true;
  }

  function setSealChargeIntensity(progress: number): void {
    if (disposed) return;
    pendingChargeProgress = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
    applySealChargeNodes(pendingChargeProgress);
  }

  function setAtmosphereMood(periodId: string, level: string): void {
    moodPeriod = periodId;
    palaceLevel = level;
    ambientBed?.setMood(periodId, level);
  }

  function setAmbientDucking(scale: number): void {
    ambientBed?.setDuckingScale(scale);
  }

  function setMuted(nextMuted: boolean): void {
    if (muted === nextMuted) return;
    muted = nextMuted;
    clearMuteSuspendTimer();

    if (muted) {
      stopDrone();
      applySealChargeNodes(0);
      ambientBed?.setPaused(true);
      rampMasterGain(0.0001, MUTE_RAMP_SEC);

      if (ctx && ctx.state === 'running') {
        muteSuspendTimer = setTimeout(() => {
          muteSuspendTimer = null;
          if (!disposed && muted && ctx && ctx.state === 'running') {
            void ctx.suspend().catch(() => {});
          }
        }, Math.ceil(MUTE_RAMP_SEC * 1000) + 15);
      }
    } else if (unlocked && !suspendedByVisibility && ctx) {
      const resumeAndFade = () => {
        if (disposed || muted || suspendedByVisibility) return;
        rampMasterGain(1.0, MUTE_RAMP_SEC);
        ensureAmbientBedStarted();
        applySealChargeNodes(pendingChargeProgress);
        notify();
      };

      if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(resumeAndFade)
          .catch(() => {});
      } else {
        resumeAndFade();
      }
    }

    notify();
  }

  function subscribe(listener: (snapshot: SynthEngineSnapshot) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    clearMuteSuspendTimer();
    stopDrone();

    for (const cleanup of Array.from(activeCleanups)) {
      cleanup();
    }
    activeCleanups.clear();

    ambientBed?.dispose();
    ambientBed = null;

    const persistentCleanup: AudioNode[] = [];
    for (const src of [sealOscFundamental, sealOscFifth]) {
      if (src) {
        try {
          src.stop();
        } catch {
          // Already stopped.
        }
      }
    }
    for (const node of [
      sealOscFundamental,
      sealOscFifth,
      sealFifthMixGain,
      sealFilterNode,
      sealHumGainNode,
      compressorNode,
      masterGainNode,
    ]) {
      if (node) {
        persistentCleanup.push(node);
        try {
          node.disconnect();
        } catch {
          // Already disconnected.
        }
      }
    }
    if (persistentCleanup.length > 0) {
      onNodesDisposed(persistentCleanup.length);
    }

    sealOscFundamental = null;
    sealOscFifth = null;
    sealFifthMixGain = null;
    sealFilterNode = null;
    sealHumGainNode = null;
    compressorNode = null;
    masterGainNode = null;

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide);
    }
    if (ctx) {
      void ctx.close().catch(() => {});
      ctx = null;
    }
    listeners.clear();
  }

  function syncEnvironment(): SynthEngineSnapshot {
    if (typeof window !== 'undefined') {
      supported = getAudioContextConstructor() !== null;
    }
    const snap = getState();
    notify();
    return snap;
  }

  return {
    unlockAudio,
    syncEnvironment,
    playChime,
    startDrone,
    stopDrone,
    setMuted,
    isMuted: () => muted,
    setSealChargeIntensity,
    setAtmosphereMood,
    setAmbientDucking,
    getAudioTelemetry,
    getState,
    subscribe,
    dispose,
  };
}
