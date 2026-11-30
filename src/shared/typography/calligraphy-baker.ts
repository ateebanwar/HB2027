import { computeNastaleeqMetrics } from '@core/typography/urdu-metrics';

export interface BakeCalligraphyOptions {
  readonly text: string;
  readonly logicalWidth?: number;
  readonly logicalHeight?: number;
  readonly dpr?: number;
  readonly fontSizePx?: number;
  readonly primaryColor?: string;
  readonly highlightColor?: string;
  readonly deepColor?: string;
  readonly glowColor?: string;
}

export interface BakedCalligraphyTexture {
  readonly canvas: HTMLCanvasElement;
  readonly dataUrl: string;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly dpr: number;
  dispose(): void;
}

function resolveUrduFontStack(): string {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return "'Noto Nastaliq Urdu', serif";
  }
  const computed = window
    .getComputedStyle(document.documentElement)
    .getPropertyValue('--font-urdu-stack')
    .trim();
  return computed || "'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif";
}

/**
 * Renders crisp liquid-gold Nastaleeq calligraphy (e.g. "رُخسار") onto a DPR-aware offscreen
 * Canvas2D surface with zero Three.js dependency, ready for Phase 9.3 3D texture binding.
 */
export async function bakeNastaleeqCalligraphyTexture(
  options: BakeCalligraphyOptions
): Promise<BakedCalligraphyTexture> {
  if (typeof document === 'undefined') {
    throw new Error('bakeNastaleeqCalligraphyTexture requires a browser DOM environment.');
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const logicalWidth = Math.max(128, Math.round(options.logicalWidth ?? 512));
  const logicalHeight = Math.max(64, Math.round(options.logicalHeight ?? 256));
  const rawDpr =
    options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const dpr = Math.min(2, Math.max(1, Number(rawDpr.toFixed(2))));

  const pixelWidth = Math.round(logicalWidth * dpr);
  const pixelHeight = Math.round(logicalHeight * dpr);

  const canvas = document.createElement('canvas');
  canvas.width = pixelWidth;
  canvas.height = pixelHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for calligraphy texture baker.');
  }

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);

  const cx = logicalWidth / 2;
  const cy = logicalHeight / 2;

  // Soft golden ambient halo centered behind calligraphy strokes
  const radialGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, logicalWidth * 0.42);
  radialGlow.addColorStop(0, options.glowColor ?? 'rgba(245, 214, 132, 0.28)');
  radialGlow.addColorStop(0.55, 'rgba(212, 175, 55, 0.08)');
  radialGlow.addColorStop(1, 'rgba(4, 8, 9, 0)');
  ctx.fillStyle = radialGlow;
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  const metrics = computeNastaleeqMetrics(options.text);
  const fontSize = Math.round(options.fontSizePx ?? logicalHeight * 0.34);
  const fontStack = resolveUrduFontStack();

  ctx.save();
  ctx.direction = metrics.dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${fontSize}px ${fontStack}`;

  const textGradient = ctx.createLinearGradient(0, cy - fontSize * 0.65, 0, cy + fontSize * 0.65);
  textGradient.addColorStop(0, options.highlightColor ?? '#fff3c4');
  textGradient.addColorStop(0.48, options.primaryColor ?? '#f5d684');
  textGradient.addColorStop(1, options.deepColor ?? '#d4af37');

  ctx.shadowColor = options.glowColor ?? 'rgba(245, 214, 132, 0.52)';
  ctx.shadowBlur = Math.max(10, Math.round(fontSize * 0.24));
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = textGradient;
  ctx.fillText(options.text, cx, cy);
  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  let disposed = false;

  return {
    canvas,
    dataUrl,
    logicalWidth,
    logicalHeight,
    pixelWidth,
    pixelHeight,
    dpr,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
