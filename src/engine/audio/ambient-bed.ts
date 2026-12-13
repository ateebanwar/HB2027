export interface MoodAudioProfile {
  readonly droneCutoffHz: number;
  readonly breezeCenterHz: number;
  readonly chimeGainScale: number;
  readonly shimmerDetuneCents: number;
}

export interface NodeLifecycleCallbacks {
  readonly onNodesCreated: (count: number) => void;
  readonly onNodesDisposed: (count: number) => void;
}

export interface NocturnalAmbientBed {
  readonly isActive: () => boolean;
  start(): void;
  setPaused(paused: boolean): void;
  setMood(periodId: string, level: string): void;
  setDuckingScale(scale: number): void;
  dispose(): void;
}

const STARLIGHT_FREQUENCIES_HZ = [587.33, 739.99, 880.0, 659.25] as const;

const PERIOD_MOOD_MAP: Record<string, MoodAudioProfile> = {
  'chandni-midnight': {
    droneCutoffHz: 340,
    breezeCenterHz: 360,
    chimeGainScale: 1.0,
    shimmerDetuneCents: 3.5,
  },
  'tahajjud-night': {
    droneCutoffHz: 295,
    breezeCenterHz: 300,
    chimeGainScale: 0.85,
    shimmerDetuneCents: 2.5,
  },
  'fajr-dawn': {
    droneCutoffHz: 395,
    breezeCenterHz: 420,
    chimeGainScale: 1.1,
    shimmerDetuneCents: 4.5,
  },
  'roz-daylight': {
    droneCutoffHz: 430,
    breezeCenterHz: 455,
    chimeGainScale: 1.15,
    shimmerDetuneCents: 5.0,
  },
  'shaam-twilight': {
    droneCutoffHz: 365,
    breezeCenterHz: 380,
    chimeGainScale: 1.0,
    shimmerDetuneCents: 4.0,
  },
};

const DEFAULT_MOOD: MoodAudioProfile = {
  droneCutoffHz: 340,
  breezeCenterHz: 360,
  chimeGainScale: 1.0,
  shimmerDetuneCents: 3.5,
};

export function resolveMoodAudioProfile(periodId: string, level: string): MoodAudioProfile {
  const base = PERIOD_MOOD_MAP[periodId] ?? DEFAULT_MOOD;
  const isCourtyard = level === 'courtyard';
  const isSheltered = level === 'corridor' || level === 'chamber';
  const droneDelta = isCourtyard ? 35 : isSheltered ? -25 : 0;
  const breezeDelta = isCourtyard ? -35 : isSheltered ? -70 : 0;

  return {
    droneCutoffHz: Math.max(220, Math.min(520, base.droneCutoffHz + droneDelta)),
    breezeCenterHz: Math.max(260, Math.min(470, base.breezeCenterHz + breezeDelta)),
    chimeGainScale: isSheltered ? base.chimeGainScale * 0.9 : base.chimeGainScale,
    shimmerDetuneCents: base.shimmerDetuneCents,
  };
}

function createSeamlessPinkBrownNoiseBuffer(ctx: AudioContext, durationSec: number = 4): AudioBuffer {
  const sampleCount = Math.max(1024, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;

  // Deterministic pseudo-random generator avoids heap churn and keeps timbre consistent.
  let seed = 0x51a79d;
  const nextSample = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < sampleCount; i += 1) {
    const white = nextSample();
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const pink = (b0 + b1 + b2 + white * 0.1848) * 0.14;
    brown = (brown + 0.022 * white) / 1.022;
    data[i] = Math.max(-0.95, Math.min(0.95, pink * 0.65 + brown * 1.35));
  }

  // Smooth crossfade over loop boundaries for seamless 4s breathing texture.
  const fadeSamples = Math.min(Math.floor(ctx.sampleRate * 0.12), Math.floor(sampleCount / 8));
  for (let i = 0; i < fadeSamples; i += 1) {
    const headIdx = i;
    const tailIdx = sampleCount - fadeSamples + i;
    const mix = i / fadeSamples;
    const blended = data[tailIdx]! * (1 - mix) + data[headIdx]! * mix;
    data[headIdx] = blended * mix;
    data[tailIdx] = blended * (1 - mix);
  }

  return buffer;
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    // Node may already be disconnected during teardown.
  }
}

function safeStop(node: AudioScheduledSourceNode): void {
  try {
    node.stop();
  } catch {
    // Source may already be stopped.
  }
}

/**
 * Synthesizes an ambient midnight Raag Yaman / Darbari inspired tanpura drone,
 * breeze bandpass texture, and sparse distant starlight chimes with zero external audio files.
 */
export function createNocturnalAmbientBed(
  ctx: AudioContext,
  targetBus: AudioNode,
  callbacks: NodeLifecycleCallbacks,
  initialPeriod: string,
  initialLevel: string
): NocturnalAmbientBed {
  let started = false;
  let paused = false;
  let disposed = false;
  let duckScale = 1.0;
  let starlightTimer: ReturnType<typeof setTimeout> | null = null;
  let activeProfile = resolveMoodAudioProfile(initialPeriod, initialLevel);

  const persistentNodes: AudioNode[] = [];
  const sourceNodes: AudioScheduledSourceNode[] = [];
  const chimeCleanups = new Set<() => void>();

  let droneLowpass: BiquadFilterNode | null = null;
  let droneGain: GainNode | null = null;
  let oscPa: OscillatorNode | null = null;
  let oscUpperSa: OscillatorNode | null = null;
  let breezeFilter: BiquadFilterNode | null = null;
  let breezeGain: GainNode | null = null;

  const clearStarlightTimer = () => {
    if (starlightTimer !== null) {
      clearTimeout(starlightTimer);
      starlightTimer = null;
    }
  };

  const triggerStarlightBell = () => {
    if (disposed || paused || !started) return;

    const noteHz =
      STARLIGHT_FREQUENCIES_HZ[Math.floor(Math.random() * STARLIGHT_FREQUENCIES_HZ.length)] ?? 587.33;
    const now = ctx.currentTime;
    const releaseSec = 2.8;

    const fundamental = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const fundamentalGain = ctx.createGain();
    const overtoneGain = ctx.createGain();

    fundamental.type = 'sine';
    fundamental.frequency.setValueAtTime(noteHz, now);

    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(noteHz * 2, now);

    const fundPeak = 0.015 * activeProfile.chimeGainScale * duckScale;
    const overPeak = 0.004 * activeProfile.chimeGainScale * duckScale;

    fundamentalGain.gain.setValueAtTime(0.0001, now);
    fundamentalGain.gain.exponentialRampToValueAtTime(fundPeak, now + 0.06);
    fundamentalGain.gain.exponentialRampToValueAtTime(0.0001, now + releaseSec);

    overtoneGain.gain.setValueAtTime(0.0001, now);
    overtoneGain.gain.exponentialRampToValueAtTime(overPeak, now + 0.05);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0001, now + releaseSec * 0.72);

    fundamental.connect(fundamentalGain);
    fundamentalGain.connect(targetBus);

    overtone.connect(overtoneGain);
    overtoneGain.connect(targetBus);

    callbacks.onNodesCreated(4);

    let cleaned = false;
    let safetyTimer: ReturnType<typeof setTimeout> | null = null;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (safetyTimer !== null) {
        clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      chimeCleanups.delete(cleanup);
      fundamental.onended = null;
      safeStop(overtone);
      safeDisconnect(fundamental);
      safeDisconnect(overtone);
      safeDisconnect(fundamentalGain);
      safeDisconnect(overtoneGain);
      callbacks.onNodesDisposed(4);
    };

    chimeCleanups.add(cleanup);
    fundamental.onended = cleanup;
    safetyTimer = setTimeout(cleanup, (releaseSec + 0.25) * 1000);

    fundamental.start(now);
    overtone.start(now);
    fundamental.stop(now + releaseSec + 0.04);
    overtone.stop(now + releaseSec * 0.76 + 0.04);
  };

  const scheduleNextStarlightBell = () => {
    clearStarlightTimer();
    if (disposed || paused || !started) return;
    const delayMs = 12000 + Math.floor(Math.random() * 6000);
    starlightTimer = setTimeout(() => {
      starlightTimer = null;
      triggerStarlightBell();
      scheduleNextStarlightBell();
    }, delayMs);
  };

  const start = () => {
    if (disposed || started) return;
    started = true;
    const now = ctx.currentTime;

    // 1. Soft Tanpura-inspired drone (Sa D2, Pa A2, upper Sa D3)
    const oscLowerSa = ctx.createOscillator();
    oscPa = ctx.createOscillator();
    oscUpperSa = ctx.createOscillator();
    const gLowerSa = ctx.createGain();
    const gPa = ctx.createGain();
    const gUpperSa = ctx.createGain();
    droneLowpass = ctx.createBiquadFilter();
    droneGain = ctx.createGain();

    oscLowerSa.type = 'sine';
    oscLowerSa.frequency.setValueAtTime(73.42, now);

    oscPa.type = 'triangle';
    oscPa.frequency.setValueAtTime(110.0, now);
    oscPa.detune.setValueAtTime(-activeProfile.shimmerDetuneCents, now);

    oscUpperSa.type = 'sine';
    oscUpperSa.frequency.setValueAtTime(146.83, now);
    oscUpperSa.detune.setValueAtTime(activeProfile.shimmerDetuneCents, now);

    gLowerSa.gain.setValueAtTime(0.45, now);
    gPa.gain.setValueAtTime(0.24, now);
    gUpperSa.gain.setValueAtTime(0.31, now);

    droneLowpass.type = 'lowpass';
    droneLowpass.frequency.setValueAtTime(activeProfile.droneCutoffHz, now);
    droneLowpass.Q.setValueAtTime(1.2, now);

    droneGain.gain.setValueAtTime(0.0001, now);
    if (!paused) {
      droneGain.gain.exponentialRampToValueAtTime(0.045, now + 1.8);
    }

    oscLowerSa.connect(gLowerSa);
    gLowerSa.connect(droneLowpass);
    oscPa.connect(gPa);
    gPa.connect(droneLowpass);
    oscUpperSa.connect(gUpperSa);
    gUpperSa.connect(droneLowpass);
    droneLowpass.connect(droneGain);
    droneGain.connect(targetBus);

    // 2. Nocturnal courtyard breeze (looped pink/brown noise through LFO-swept bandpass)
    const breezeBuffer = createSeamlessPinkBrownNoiseBuffer(ctx, 2.5);
    const breezeSource = ctx.createBufferSource();
    breezeSource.buffer = breezeBuffer;
    breezeSource.loop = true;

    breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = 'bandpass';
    breezeFilter.frequency.setValueAtTime(activeProfile.breezeCenterHz, now);
    breezeFilter.Q.setValueAtTime(1.15, now);

    breezeGain = ctx.createGain();
    breezeGain.gain.setValueAtTime(0.0001, now);
    if (!paused) {
      breezeGain.gain.exponentialRampToValueAtTime(0.014, now + 1.8);
    }

    const breezeLfo = ctx.createOscillator();
    const breezeLfoDepth = ctx.createGain();
    breezeLfo.type = 'sine';
    breezeLfo.frequency.setValueAtTime(0.08, now);
    breezeLfoDepth.gain.setValueAtTime(75, now);

    breezeLfo.connect(breezeLfoDepth);
    breezeLfoDepth.connect(breezeFilter.frequency);
    breezeSource.connect(breezeFilter);
    breezeFilter.connect(breezeGain);
    breezeGain.connect(targetBus);

    persistentNodes.push(
      oscLowerSa,
      oscPa,
      oscUpperSa,
      gLowerSa,
      gPa,
      gUpperSa,
      droneLowpass,
      droneGain,
      breezeSource,
      breezeFilter,
      breezeGain,
      breezeLfo,
      breezeLfoDepth
    );
    sourceNodes.push(oscLowerSa, oscPa, oscUpperSa, breezeSource, breezeLfo);
    callbacks.onNodesCreated(persistentNodes.length);

    oscLowerSa.start(now);
    oscPa.start(now);
    oscUpperSa.start(now);
    breezeSource.start(now);
    breezeLfo.start(now);

    if (!paused) {
      scheduleNextStarlightBell();
    }
  };

  const setPaused = (nextPaused: boolean) => {
    if (disposed || paused === nextPaused) return;
    paused = nextPaused;

    if (!started) return;
    const now = ctx.currentTime;

    if (paused) {
      clearStarlightTimer();
      droneGain?.gain.setTargetAtTime(0.0001, now, 0.06);
      breezeGain?.gain.setTargetAtTime(0.0001, now, 0.06);
    } else {
      droneGain?.gain.setTargetAtTime(0.045 * duckScale, now, 0.14);
      breezeGain?.gain.setTargetAtTime(0.014 * duckScale, now, 0.14);
      scheduleNextStarlightBell();
    }
  };

  const setDuckingScale = (scale: number) => {
    duckScale = Math.max(0.08, Math.min(1.0, scale));
    if (disposed || !started || paused) return;
    const now = ctx.currentTime;
    droneGain?.gain.setTargetAtTime(0.045 * duckScale, now, 0.22);
    breezeGain?.gain.setTargetAtTime(0.014 * duckScale, now, 0.22);
  };

  const setMood = (periodId: string, level: string) => {
    activeProfile = resolveMoodAudioProfile(periodId, level);
    if (disposed || !started) return;

    const now = ctx.currentTime;
    droneLowpass?.frequency.setTargetAtTime(activeProfile.droneCutoffHz, now, 0.35);
    breezeFilter?.frequency.setTargetAtTime(activeProfile.breezeCenterHz, now, 0.4);
    oscPa?.detune.setTargetAtTime(-activeProfile.shimmerDetuneCents, now, 0.35);
    oscUpperSa?.detune.setTargetAtTime(activeProfile.shimmerDetuneCents, now, 0.35);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    clearStarlightTimer();

    for (const cleanup of Array.from(chimeCleanups)) {
      cleanup();
    }
    chimeCleanups.clear();

    for (const src of sourceNodes) {
      safeStop(src);
    }
    sourceNodes.length = 0;

    if (persistentNodes.length > 0) {
      const disposedCount = persistentNodes.length;
      for (const node of persistentNodes) {
        safeDisconnect(node);
      }
      persistentNodes.length = 0;
      callbacks.onNodesDisposed(disposedCount);
    }

    droneLowpass = null;
    droneGain = null;
    oscPa = null;
    oscUpperSa = null;
    breezeFilter = null;
    breezeGain = null;
  };

  return {
    isActive: () => started && !paused && !disposed,
    start,
    setPaused,
    setMood,
    setDuckingScale,
    dispose,
  };
}
