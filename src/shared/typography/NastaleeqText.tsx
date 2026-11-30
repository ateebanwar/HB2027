'use client';

import type { CSSProperties } from 'react';
import { computeNastaleeqMetrics } from '@core/typography/urdu-metrics';

export type NastaleeqElementTag = 'span' | 'p' | 'h1' | 'h2' | 'h3' | 'div';

export interface NastaleeqTextProps {
  readonly children: string;
  readonly as?: NastaleeqElementTag;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly goldGlow?: boolean;
}

/**
 * Renders Urdu/Arabic calligraphy with deterministic RTL direction, >= 2.18 line-height,
 * and generous vertical block padding so Nastaleeq kashish strokes and diacritics never clip.
 */
export function NastaleeqText({
  children,
  as = 'span',
  className = '',
  style,
  goldGlow = false,
}: NastaleeqTextProps) {
  const Tag = as;
  const metrics = computeNastaleeqMetrics(children);

  const computedStyle: CSSProperties = {
    direction: metrics.dir,
    unicodeBidi: metrics.hasRtlScript ? 'plaintext' : undefined,
    lineHeight: metrics.recommendedLineHeight,
    paddingBlock: `${metrics.verticalPaddingEm}em`,
    fontFamily: metrics.hasRtlScript ? 'var(--font-urdu-stack)' : undefined,
    overflow: 'visible',
    textShadow: goldGlow
      ? '0 0 18px rgba(245, 214, 132, 0.48), 0 2px 10px rgba(4, 8, 9, 0.92)'
      : undefined,
    ...style,
  };

  return (
    <Tag
      dir={metrics.dir}
      lang={metrics.hasRtlScript ? 'ur' : undefined}
      data-nastaleeq-dir={metrics.dir}
      data-nastaleeq-line-height={metrics.recommendedLineHeight}
      className={className}
      style={computedStyle}
    >
      {children}
    </Tag>
  );
}
