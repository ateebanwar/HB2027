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

export interface BakeDoorNameplateOptions {
  readonly titleUrdu: string;
  readonly subtitleEnglish: string;
  readonly dpr?: number;
}

/**
 * Renders a crisp high-DPI royal emerald & liquid-gold arched doorway nameplate
 * (`1024x256` logical) with Urdu Nastaleeq primary calligraphy and subtle English subtitle.
 */
export async function bakeDoorNameplateTexture(
  options: BakeDoorNameplateOptions
): Promise<BakedCalligraphyTexture> {
  if (typeof document === 'undefined') {
    throw new Error('bakeDoorNameplateTexture requires a browser DOM environment.');
  }
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const logicalWidth = 1024;
  const logicalHeight = 256;
  const rawDpr =
    options.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
  const dpr = Math.min(1.5, Math.max(1, Number(rawDpr.toFixed(2))));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalWidth * dpr);
  canvas.height = Math.round(logicalHeight * dpr);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to acquire 2D context for door nameplate baker.');
  }

  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, logicalWidth, logicalHeight);

  // Ornate royal emerald velvet cartouche card with rounded Mughal corners
  const r = 34;
  const pad = 10;
  const bw = logicalWidth - pad * 2;
  const bh = logicalHeight - pad * 2;

  const bgGrad = ctx.createLinearGradient(0, pad, 0, pad + bh);
  bgGrad.addColorStop(0, '#103b36');
  bgGrad.addColorStop(0.5, '#072220');
  bgGrad.addColorStop(1, '#041414');
  ctx.fillStyle = bgGrad;
  ctx.beginPath();
  ctx.roundRect(pad, pad, bw, bh, r);
  ctx.fill();

  // Outer liquid-gold & inner rose-gold hairline borders
  const borderGrad = ctx.createLinearGradient(0, 0, logicalWidth, logicalHeight);
  borderGrad.addColorStop(0, '#e8c468');
  borderGrad.addColorStop(0.5, '#fff0c0');
  borderGrad.addColorStop(1, '#b6862c');
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(pad, pad, bw, bh, r);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(245, 214, 132, 0.52)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(pad + 14, pad + 14, bw - 28, bh - 28, r - 10);
  ctx.stroke();

  // Side Mughal diamond rosettes
  for (const dx of [pad + 46, logicalWidth - pad - 46]) {
    ctx.fillStyle = '#f2cc6e';
    ctx.beginPath();
    ctx.moveTo(dx, logicalHeight * 0.5 - 12);
    ctx.lineTo(dx + 12, logicalHeight * 0.5);
    ctx.lineTo(dx, logicalHeight * 0.5 + 12);
    ctx.lineTo(dx - 12, logicalHeight * 0.5);
    ctx.closePath();
    ctx.fill();
  }

  const fontStack = resolveUrduFontStack();
  const metrics = computeNastaleeqMetrics(options.titleUrdu);

  // Primary Urdu Nastaleeq Title
  ctx.save();
  ctx.direction = metrics.dir;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 72px ${fontStack}`;
  const goldText = ctx.createLinearGradient(0, 44, 0, 146);
  goldText.addColorStop(0, '#fff7dc');
  goldText.addColorStop(0.55, '#f6d680');
  goldText.addColorStop(1, '#d3a23c');
  ctx.fillStyle = goldText;
  ctx.shadowColor = 'rgba(245, 214, 132, 0.5)';
  ctx.shadowBlur = 12;
  ctx.fillText(options.titleUrdu, logicalWidth * 0.5, 98);
  ctx.restore();

  // Delicate gold separator line + clean English subtitle
  ctx.strokeStyle = 'rgba(232, 196, 104, 0.45)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(logicalWidth * 0.25, 166);
  ctx.lineTo(logicalWidth * 0.75, 166);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(248, 234, 200, 0.9)';
  ctx.font = '600 24px Georgia, "Times New Roman", serif';
  ctx.fillText(options.subtitleEnglish.toUpperCase(), logicalWidth * 0.5, 200);

  let disposed = false;
  return {
    canvas,
    dataUrl: '',
    logicalWidth,
    logicalHeight,
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
    dpr,
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}
