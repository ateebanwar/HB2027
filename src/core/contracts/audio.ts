export type AudioContextLifecycleState =
  | 'uninitialized'
  | 'suspended'
  | 'running'
  | 'closed'
  | 'unsupported';

export interface AudioTelemetrySnapshot {
  readonly unlocked: boolean;
  readonly muted: boolean;
  readonly ambientActive: boolean;
  readonly contextState: AudioContextLifecycleState;
  readonly sealChargeGain: number;
  readonly moodPeriod: string;
  readonly palaceLevel: string;
}

export interface ProceduralAudioPort {
  setSealChargeIntensity(progress: number): void;
  setAtmosphereMood(periodId: string, level: string): void;
  getAudioTelemetry(): AudioTelemetrySnapshot;
}
