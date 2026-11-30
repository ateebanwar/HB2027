import type { ActId } from './chamber';

export type CircadianPeriod =
  | 'chandni-midnight'
  | 'tahajjud-night'
  | 'fajr-dawn'
  | 'roz-daylight'
  | 'shaam-twilight';

export type CircadianOverride = 'auto' | CircadianPeriod;

export interface AtmosphereTokens {
  readonly '--atmo-bg-void': string;
  readonly '--atmo-bg-surface': string;
  readonly '--atmo-accent-primary': string;
  readonly '--atmo-accent-secondary': string;
  readonly '--atmo-glow-alpha': string;
}

export interface AtmosphereSnapshot {
  readonly period: CircadianPeriod;
  readonly activeActId: ActId | null;
  readonly isOverridden: boolean;
  readonly hour24: number;
  readonly tokens: AtmosphereTokens;
}
