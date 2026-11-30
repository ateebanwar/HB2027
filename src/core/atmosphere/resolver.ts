import type { ActId } from '../contracts/chamber';
import type {
  AtmosphereSnapshot,
  AtmosphereTokens,
  CircadianOverride,
  CircadianPeriod,
} from '../contracts/atmosphere';

interface PeriodPalette {
  readonly bgVoid: string;
  readonly bgSurface: string;
  readonly accentPrimary: string;
  readonly accentSecondary: string;
  readonly glowAlpha: string;
}

const PERIOD_BASE_PALETTES: Record<CircadianPeriod, PeriodPalette> = {
  'chandni-midnight': {
    bgVoid: '#070913',
    bgSurface: '#10162a',
    accentPrimary: '#c9b37e',
    accentSecondary: '#6c88c4',
    glowAlpha: '0.28',
  },
  'tahajjud-night': {
    bgVoid: '#050711',
    bgSurface: '#0c1122',
    accentPrimary: '#b8a8d8',
    accentSecondary: '#5b72a8',
    glowAlpha: '0.22',
  },
  'fajr-dawn': {
    bgVoid: '#141122',
    bgSurface: '#221c38',
    accentPrimary: '#e3a98b',
    accentSecondary: '#8fb1d9',
    glowAlpha: '0.34',
  },
  'roz-daylight': {
    bgVoid: '#191612',
    bgSurface: '#28221b',
    accentPrimary: '#d8b26e',
    accentSecondary: '#7da196',
    glowAlpha: '0.24',
  },
  'shaam-twilight': {
    bgVoid: '#160d18',
    bgSurface: '#281629',
    accentPrimary: '#df8c6c',
    accentSecondary: '#9f7db8',
    glowAlpha: '0.38',
  },
};

const ACT_ACCENT_OVERRIDES: Record<
  string,
  { readonly primary: string; readonly secondary: string }
> = {
  'act-1': { primary: '#d4b475', secondary: '#7a95c9' },
  'act-2': { primary: '#9ec5e6', secondary: '#d8b482' },
  'act-3': { primary: '#c79c6e', secondary: '#7fa88e' },
  'act-4': { primary: '#c8b8d9', secondary: '#89b4c4' },
  'act-5': { primary: '#ebd197', secondary: '#c78c8c' },
};

export function resolveCircadianPeriod(date: Date): CircadianPeriod {
  const hour = date.getHours();
  if (hour >= 2 && hour <= 4) return 'tahajjud-night';
  if (hour >= 5 && hour <= 8) return 'fajr-dawn';
  if (hour >= 9 && hour <= 16) return 'roz-daylight';
  if (hour >= 17 && hour <= 20) return 'shaam-twilight';
  return 'chandni-midnight';
}

export function resolveAtmosphereSnapshot(
  date: Date,
  activeActId: ActId | null,
  overridePeriod: CircadianOverride = 'auto'
): AtmosphereSnapshot {
  const isOverridden = overridePeriod !== 'auto';
  const period = isOverridden ? overridePeriod : resolveCircadianPeriod(date);
  const base = PERIOD_BASE_PALETTES[period];
  const actPalette = activeActId ? ACT_ACCENT_OVERRIDES[activeActId] : undefined;

  const tokens: AtmosphereTokens = {
    '--atmo-bg-void': base.bgVoid,
    '--atmo-bg-surface': base.bgSurface,
    '--atmo-accent-primary': actPalette ? actPalette.primary : base.accentPrimary,
    '--atmo-accent-secondary': actPalette ? actPalette.secondary : base.accentSecondary,
    '--atmo-glow-alpha': base.glowAlpha,
  };

  return {
    period,
    activeActId,
    isOverridden,
    hour24: date.getHours(),
    tokens,
  };
}

const SSR_BASELINE_DATE = new Date(Date.UTC(2026, 0, 1, 0, 0, 0));

export function getBaselineAtmosphereSnapshot(): AtmosphereSnapshot {
  return resolveAtmosphereSnapshot(SSR_BASELINE_DATE, null, 'chandni-midnight');
}
