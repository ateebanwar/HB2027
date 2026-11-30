export interface UrduTextMetrics {
  readonly hasRtlScript: boolean;
  readonly hasUrduSpecificChars: boolean;
  readonly dir: 'rtl' | 'ltr';
  readonly recommendedLineHeight: number;
  readonly verticalPaddingEm: number;
  readonly glyphCount: number;
  readonly rtlRatio: number;
  readonly uniqueCodepoints: readonly string[];
}

export interface NastaleeqSafeStyleTokens {
  readonly direction: 'rtl' | 'ltr';
  readonly lineHeight: number;
  readonly paddingBlock: string;
}

const MIN_NASTALEEQ_LINE_HEIGHT = 2.05;
const RECOMMENDED_NASTALEEQ_LINE_HEIGHT = 2.18;
const RECOMMENDED_NASTALEEQ_PADDING_EM = 0.35;
const LATIN_LINE_HEIGHT = 1.5;

// Urdu-specific extended Arabic letters (teh marbuta/heh/yeh/tteh/ddal/rreh/noon ghunna/kaf/gaf/peh/cheh/jeh)
const URDU_SPECIFIC_CODEPOINTS = new Set<number>([
  0x0679, // ٹ
  0x067e, // پ
  0x0686, // چ
  0x0688, // ڈ
  0x0691, // ڑ
  0x0698, // ژ
  0x06a9, // ک
  0x06af, // گ
  0x06ba, // ں
  0x06be, // ھ
  0x06c1, // ہ
  0x06c2, // ۂ
  0x06c3, // ۃ
  0x06cc, // ی
  0x06d2, // ے
  0x06d3, // ۓ
]);

function isRtlScriptCodePoint(cp: number): boolean {
  return (
    (cp >= 0x0600 && cp <= 0x06ff) ||
    (cp >= 0x0750 && cp <= 0x077f) ||
    (cp >= 0x08a0 && cp <= 0x08ff) ||
    (cp >= 0xfb50 && cp <= 0xfdff) ||
    (cp >= 0xfe70 && cp <= 0xfeff)
  );
}

function formatCodePointHex(cp: number): string {
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

export function analyzeUrduText(text: string): UrduTextMetrics {
  const uniqueCodePointNumbers = new Set<number>();
  let nonWhitespaceCount = 0;
  let rtlCount = 0;
  let hasUrduSpecificChars = false;

  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) continue;

    if (!/\s/.test(ch)) {
      nonWhitespaceCount += 1;
      uniqueCodePointNumbers.add(cp);
    }

    if (isRtlScriptCodePoint(cp)) {
      rtlCount += 1;
      if (URDU_SPECIFIC_CODEPOINTS.has(cp)) {
        hasUrduSpecificChars = true;
      }
    }
  }

  const hasRtlScript = rtlCount > 0;
  const rtlRatio =
    nonWhitespaceCount > 0 ? Number((rtlCount / nonWhitespaceCount).toFixed(4)) : 0;

  const recommendedLineHeight = hasRtlScript
    ? Math.max(MIN_NASTALEEQ_LINE_HEIGHT, RECOMMENDED_NASTALEEQ_LINE_HEIGHT)
    : LATIN_LINE_HEIGHT;

  const verticalPaddingEm = hasRtlScript ? RECOMMENDED_NASTALEEQ_PADDING_EM : 0;

  const uniqueCodepoints = Array.from(uniqueCodePointNumbers)
    .sort((a, b) => a - b)
    .map(formatCodePointHex);

  return {
    hasRtlScript,
    hasUrduSpecificChars,
    dir: hasRtlScript ? 'rtl' : 'ltr',
    recommendedLineHeight,
    verticalPaddingEm,
    glyphCount: nonWhitespaceCount,
    rtlRatio,
    uniqueCodepoints,
  };
}

export function getNastaleeqSafeCssVars(metrics: UrduTextMetrics): NastaleeqSafeStyleTokens {
  return {
    direction: metrics.dir,
    lineHeight: metrics.recommendedLineHeight,
    paddingBlock: `${metrics.verticalPaddingEm}em`,
  };
}

export const computeNastaleeqMetrics = analyzeUrduText;
