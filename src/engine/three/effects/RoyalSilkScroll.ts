import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';

export interface RoyalSilkScrollContent {
  readonly entryKey: string;
  readonly dateUrdu: string;
  readonly titleUrdu: string;
  readonly storyUrdu: string;
  readonly shayariUrdu: string;
}

export interface RoyalSilkScrollHandle {
  readonly group: THREE.Group;
  getInteractiveHitMeshes(): THREE.Object3D[];
  openForContent(
    content: RoyalSilkScrollContent,
    worldAnchorPos: readonly [number, number, number],
    rotY: number,
    isWideVideoWall?: boolean
  ): void;
  close(): void;
  isOpen(): boolean;
  getActiveKey(): string | null;
  setWarmupVisible(visible: boolean): void;
  update(dtSec: number, elapsedSec: number): void;
  dispose(): void;
}

interface WrappedScrollLine {
  readonly text: string;
  readonly isShayari: boolean;
  readonly isSpacer: boolean;
  readonly charStart: number;
  readonly charEnd: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = clamp01(t);
  return 1 - Math.pow(1 - u, 3);
}

function wrapUrduParagraph(
  ctx: CanvasRenderingContext2D,
  paragraph: string,
  maxWidth: number
): string[] {
  const words = paragraph.trim().split(/\s+/);
  const out: string[] = [];
  let current = '';
  for (const word of words) {
    if (!word) continue;
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) out.push(current);
      current = word;
    }
  }
  if (current) out.push(current);
  return out;
}

/**
 * Option-B Royal Ivory-Gold Silk Scroll (`شاہی فرمان`) mounted compactly beneath
 * any Memory Gallery frame or the 4th-wall 3D video frame.
 * Features carved walnut-and-brass rollers, golden silk tassels, crisp Urdu Nastaleeq
 * typewriter reveal, and continuous smooth upward auto-scroll inside a fixed height.
 */
export function createRoyalSilkScroll(
  three: ThreeNamespace,
  maxAnisotropy = 4
): RoyalSilkScrollHandle {
  const group = new three.Group();
  group.name = 'royal-silk-scroll';
  group.visible = false;

  const SCROLL_W = 1.44;
  const SCROLL_H = 0.945; // Exact 1280:840 aspect ratio (1.5238:1)
  const LOGICAL_W = 1280;
  const LOGICAL_H = 840;
  const URDU_FONT_FAMILY = '"Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", "Urdu Typesetting", serif';

  const rollerMat = new three.MeshStandardMaterial({
    color: 0x4b2919,
    roughness: 0.42,
    metalness: 0.14,
    envMapIntensity: 0.85,
  });
  const brassMat = new three.MeshStandardMaterial({
    color: 0xe6be5a,
    roughness: 0.22,
    metalness: 0.9,
    emissive: 0x4a3308,
    emissiveIntensity: 0.28,
    envMapIntensity: 1.75,
  });
  const silkBackingMat = new three.MeshStandardMaterial({
    color: 0xe9d8b6,
    roughness: 0.72,
    metalness: 0.06,
    side: three.DoubleSide,
    envMapIntensity: 0.4,
  });

  // Static offscreen parchment cache (drawn ONCE -> single drawImage blit per dynamic frame!)
  const cachedParchmentCanvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (cachedParchmentCanvas) {
    cachedParchmentCanvas.width = LOGICAL_W;
    cachedParchmentCanvas.height = LOGICAL_H;
    const pCtx = cachedParchmentCanvas.getContext('2d');
    if (pCtx) {
      pCtx.fillStyle = '#f3e7cf';
      pCtx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);

      // Clean luminous ivory reading panel (#fdfaf3)
      pCtx.fillStyle = '#fdfaf3';
      pCtx.beginPath();
      pCtx.roundRect(24, 24, LOGICAL_W - 48, LOGICAL_H - 48, 16);
      pCtx.fill();

      // Top & bottom subtle roller shadows
      const topShade = pCtx.createLinearGradient(0, 24, 0, 56);
      topShade.addColorStop(0, 'rgba(62, 34, 14, 0.16)');
      topShade.addColorStop(1, 'rgba(62, 34, 14, 0)');
      pCtx.fillStyle = topShade;
      pCtx.fillRect(24, 24, LOGICAL_W - 48, 32);

      const botShade = pCtx.createLinearGradient(0, LOGICAL_H - 56, 0, LOGICAL_H - 24);
      botShade.addColorStop(0, 'rgba(62, 34, 14, 0)');
      botShade.addColorStop(1, 'rgba(62, 34, 14, 0.16)');
      pCtx.fillStyle = botShade;
      pCtx.fillRect(24, LOGICAL_H - 56, LOGICAL_W - 48, 32);

      // Ornate double gold Mughal borders
      pCtx.strokeStyle = '#c8982e';
      pCtx.lineWidth = 8;
      pCtx.strokeRect(28, 28, LOGICAL_W - 56, LOGICAL_H - 56);
      pCtx.strokeStyle = 'rgba(182, 134, 40, 0.72)';
      pCtx.lineWidth = 3;
      pCtx.strokeRect(42, 42, LOGICAL_W - 84, LOGICAL_H - 84);

      // Corner floral medallions
      for (const [cx, cy] of [
        [44, 44],
        [LOGICAL_W - 44, 44],
        [44, LOGICAL_H - 44],
        [LOGICAL_W - 44, LOGICAL_H - 44],
      ] as const) {
        pCtx.fillStyle = '#fdfaf3';
        pCtx.strokeStyle = '#c8982e';
        pCtx.lineWidth = 2.5;
        pCtx.beginPath();
        pCtx.arc(cx, cy, 14, 0, Math.PI * 2);
        pCtx.fill();
        pCtx.stroke();
        pCtx.fillStyle = '#6e0b22';
        pCtx.beginPath();
        pCtx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        pCtx.fill();
      }

      // Close badge chrome top-left
      pCtx.fillStyle = 'rgba(110, 11, 34, 0.08)';
      pCtx.strokeStyle = '#6e0b22';
      pCtx.lineWidth = 2.5;
      pCtx.beginPath();
      pCtx.roundRect(66, 62, 168, 46, 23);
      pCtx.fill();
      pCtx.stroke();
      pCtx.textAlign = 'center';
      pCtx.textBaseline = 'middle';
      pCtx.direction = 'rtl';
      pCtx.fillStyle = '#6e0b22';
      pCtx.font = `bold 24px ${URDU_FONT_FAMILY}`;
      pCtx.fillText('بند کریں ×', 150, 86);
      pCtx.direction = 'ltr';

      // Crisp header rule
      pCtx.strokeStyle = '#c8982e';
      pCtx.lineWidth = 2.5;
      pCtx.beginPath();
      pCtx.moveTo(96, 214);
      pCtx.lineTo(LOGICAL_W - 96, 214);
      pCtx.stroke();
    }
  }

  // Crisp 1280x840 CanvasTexture with ZERO mipmap regeneration blur/overhead!
  const canvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = LOGICAL_W;
    canvas.height = LOGICAL_H;
  }
  const scrollTex: THREE.Texture = canvas
    ? new three.CanvasTexture(canvas)
    : new three.DataTexture(new Uint8Array([253, 250, 243, 255]), 1, 1, three.RGBAFormat);
  scrollTex.colorSpace = three.SRGBColorSpace;
  scrollTex.generateMipmaps = false;
  scrollTex.minFilter = three.LinearFilter;
  scrollTex.magFilter = three.LinearFilter;
  scrollTex.anisotropy = Math.min(4, Math.max(1, maxAnisotropy));
  scrollTex.needsUpdate = true;

  const parchmentMat = new three.MeshStandardMaterial({
    map: scrollTex,
    emissiveMap: scrollTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.42,
    roughness: 0.92,
    metalness: 0.0,
    envMapIntensity: 0.05,
  });

  // Top fixed wooden roller & brass finials (local y = 0)
  const rodGeo = new three.CylinderGeometry(0.022, 0.022, SCROLL_W + 0.14, 14);
  rodGeo.rotateZ(Math.PI * 0.5);
  const finialGeo = new three.CylinderGeometry(0.032, 0.018, 0.052, 12);
  finialGeo.rotateZ(Math.PI * 0.5);
  const tasselGeo = new three.ConeGeometry(0.026, 0.09, 10);

  const topRollerGroup = new three.Group();
  const topRodMesh = new three.Mesh(rodGeo, rollerMat);
  const topCapL = new three.Mesh(finialGeo, brassMat);
  topCapL.position.x = -(SCROLL_W * 0.5 + 0.095);
  const topCapR = new three.Mesh(finialGeo, brassMat);
  topCapR.position.x = SCROLL_W * 0.5 + 0.095;
  topCapR.rotation.y = Math.PI;
  const tasselL = new three.Mesh(tasselGeo, brassMat);
  tasselL.position.set(-(SCROLL_W * 0.5 + 0.095), -0.06, 0);
  const tasselR = new three.Mesh(tasselGeo, brassMat);
  tasselR.position.set(SCROLL_W * 0.5 + 0.095, -0.06, 0);
  topRollerGroup.add(topRodMesh, topCapL, topCapR, tasselL, tasselR);

  // Unrolling parchment sheet pivot anchored at top roller (scales Y 0.02 -> 1.0 downward cleanly)
  const sheetPivot = new three.Group();
  sheetPivot.position.set(0, -0.014, 0.008);
  const backingGeo = new three.BoxGeometry(SCROLL_W, SCROLL_H, 0.006);
  backingGeo.translate(0, -SCROLL_H * 0.5, 0);
  const backingMesh = new three.Mesh(backingGeo, silkBackingMat);
  backingMesh.userData.memoryAction = 'close-scroll';

  const faceGeo = new three.PlaneGeometry(SCROLL_W - 0.02, SCROLL_H - 0.016);
  faceGeo.translate(0, -SCROLL_H * 0.5, 0.0042);
  const faceMesh = new three.Mesh(faceGeo, parchmentMat);
  faceMesh.userData.memoryAction = 'close-scroll';

  const goldBorderGeo = new three.BoxGeometry(SCROLL_W + 0.016, SCROLL_H + 0.008, 0.003);
  goldBorderGeo.translate(0, -SCROLL_H * 0.5, -0.002);
  const goldBorderMesh = new three.Mesh(goldBorderGeo, brassMat);
  sheetPivot.add(goldBorderMesh, backingMesh, faceMesh);

  // Bottom weighted rolling cylinder (translates downward matching unrolled height)
  const bottomRollerGroup = new three.Group();
  const botRodMesh = new three.Mesh(rodGeo, rollerMat);
  const botCapL = new three.Mesh(finialGeo, brassMat);
  botCapL.position.x = -(SCROLL_W * 0.5 + 0.095);
  const botCapR = new three.Mesh(finialGeo, brassMat);
  botCapR.position.x = SCROLL_W * 0.5 + 0.095;
  botCapR.rotation.y = Math.PI;
  bottomRollerGroup.add(botRodMesh, botCapL, botCapR);

  // Subtle close hit volume
  const hitMat = new three.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: three.DoubleSide,
  });
  const hitGeo = new three.BoxGeometry(SCROLL_W + 0.14, SCROLL_H + 0.12, 0.12);
  hitGeo.translate(0, -SCROLL_H * 0.5, 0.02);
  const hitMesh = new three.Mesh(hitGeo, hitMat);
  hitMesh.userData.memoryAction = 'close-scroll';

  group.add(topRollerGroup, sheetPivot, bottomRollerGroup, hitMesh);

  // Runtime animation & text layout state
  let openState = false;
  let closingState = false;
  let unrollT = 0;
  let activeContent: RoyalSilkScrollContent | null = null;
  let wrappedLines: WrappedScrollLine[] = [];
  let totalChars = 0;
  let revealedChars = 0;
  let postTypePauseSec = 0;
  let scrollOffsetPx = 0;
  let maxScrollPx = 0;
  let loopPauseSec = 0;
  let lastDrawTimeSec = -1;
  let lastDrawnChars = -1;
  let lastDrawnScroll = -1;
  let dirtyDraw = false;

  const TEXT_AREA_TOP = 232;
  const TEXT_AREA_BOTTOM = 776;
  const TEXT_VIEW_H = TEXT_AREA_BOTTOM - TEXT_AREA_TOP;
  const LINE_STEP_PX = 64; // ~1.8x line spacing for crisp 34px-36px RTL Urdu Nastaleeq
  let fontsSettled = false;
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    void document.fonts.ready.then(() => {
      fontsSettled = true;
      if (openState && activeContent) {
        buildWrappedLines(activeContent);
        dirtyDraw = true;
        redrawCanvas();
      }
    });
  }

  function buildWrappedLines(content: RoyalSilkScrollContent): void {
    wrappedLines = [];
    totalChars = 0;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const maxW = LOGICAL_W - 180;
    let cursor = 0;

    ctx.font = `700 34px ${URDU_FONT_FAMILY}`;
    const storyParas = content.storyUrdu.split('\n');
    for (const para of storyParas) {
      const lines = wrapUrduParagraph(ctx, para, maxW);
      for (const line of lines) {
        const len = line.length;
        wrappedLines.push({
          text: line,
          isShayari: false,
          isSpacer: false,
          charStart: cursor,
          charEnd: cursor + len,
        });
        cursor += len;
      }
    }

    if (content.shayariUrdu.trim().length > 0) {
      wrappedLines.push({
        text: '',
        isShayari: false,
        isSpacer: true,
        charStart: cursor,
        charEnd: cursor,
      });
      ctx.font = `bold 36px ${URDU_FONT_FAMILY}`;
      for (const verse of content.shayariUrdu.split('\n')) {
        const lines = wrapUrduParagraph(ctx, verse, maxW);
        for (const line of lines) {
          const len = line.length;
          wrappedLines.push({
            text: line,
            isShayari: true,
            isSpacer: false,
            charStart: cursor,
            charEnd: cursor + len,
          });
          cursor += len;
        }
      }
    }

    totalChars = cursor;
    const totalContentH = wrappedLines.length * LINE_STEP_PX + 36;
    maxScrollPx = Math.max(0, totalContentH - TEXT_VIEW_H);
  }

  function redrawCanvas(): void {
    if (!canvas || !activeContent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = LOGICAL_W;
    const h = LOGICAL_H;
    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // 1. Single fast blit from static offscreen parchment cache
    if (cachedParchmentCanvas) {
      ctx.drawImage(cachedParchmentCanvas, 0, 0);
    } else {
      ctx.fillStyle = '#fdfaf3';
      ctx.fillRect(0, 0, w, h);
    }

    // 2. Date & Title in solid, razor-sharp Deep Royal Crimson (#6e0b22, zero shadowBlur!)
    ctx.shadowBlur = 0;
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';

    ctx.textAlign = 'right';
    ctx.fillStyle = '#6e0b22';
    ctx.font = `bold 32px ${URDU_FONT_FAMILY}`;
    ctx.fillText(activeContent.dateUrdu, w - 76, 86);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#6e0b22';
    ctx.font = `bold 48px ${URDU_FONT_FAMILY}`;
    ctx.fillText(activeContent.titleUrdu, w * 0.5, 162);

    // 3. Clipped Auto-Scrolling RTL Urdu Typewriter Viewport (right-aligned solid Ink Black #0d0604)
    ctx.save();
    ctx.beginPath();
    ctx.rect(68, TEXT_AREA_TOP, w - 136, TEXT_VIEW_H);
    ctx.clip();

    const charLimit = Math.floor(revealedChars);
    let yCursor = TEXT_AREA_TOP + 38 - scrollOffsetPx;
    const textRightX = w - 92;

    for (let i = 0; i < wrappedLines.length; i += 1) {
      const ln = wrappedLines[i]!;
      if (ln.isSpacer) {
        if (charLimit >= ln.charStart) {
          ctx.strokeStyle = 'rgba(110, 11, 34, 0.34)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(w * 0.3, yCursor - 10);
          ctx.lineTo(w - 92, yCursor - 10);
          ctx.stroke();
        }
        yCursor += LINE_STEP_PX * 0.58;
        continue;
      }

      if (charLimit < ln.charStart) {
        break;
      }

      if (yCursor >= TEXT_AREA_TOP - 52 && yCursor <= TEXT_AREA_BOTTOM + 52) {
        const visibleCount = Math.min(ln.text.length, charLimit - ln.charStart);
        const partial =
          visibleCount >= ln.text.length ? ln.text : ln.text.slice(0, visibleCount);

        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.direction = 'rtl';
        ctx.fillStyle = '#0d0604';
        ctx.font = ln.isShayari
          ? `bold 36px ${URDU_FONT_FAMILY}`
          : `34px ${URDU_FONT_FAMILY}`;
        ctx.fillText(partial, textRightX, yCursor);
      }
      yCursor += LINE_STEP_PX;
    }
    ctx.restore();

    if (scrollOffsetPx > 4) {
      const topFade = ctx.createLinearGradient(0, TEXT_AREA_TOP, 0, TEXT_AREA_TOP + 34);
      topFade.addColorStop(0, 'rgba(253, 250, 243, 0.96)');
      topFade.addColorStop(1, 'rgba(253, 250, 243, 0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(68, TEXT_AREA_TOP, w - 136, 34);
    }
    if (maxScrollPx - scrollOffsetPx > 4) {
      const botFade = ctx.createLinearGradient(0, TEXT_AREA_BOTTOM - 38, 0, TEXT_AREA_BOTTOM);
      botFade.addColorStop(0, 'rgba(253, 250, 243, 0)');
      botFade.addColorStop(1, 'rgba(253, 250, 243, 0.96)');
      ctx.fillStyle = botFade;
      ctx.fillRect(68, TEXT_AREA_BOTTOM - 38, w - 136, 38);
    }

    ctx.direction = 'ltr';
    scrollTex.needsUpdate = true;
    lastDrawnChars = charLimit;
    lastDrawnScroll = scrollOffsetPx;
    dirtyDraw = false;
  }

  function applyUnrollGeometry(t: number): void {
    const eased = easeOutCubic(t);
    const scaleY = Math.max(0.03, eased);
    sheetPivot.scale.y = scaleY;
    bottomRollerGroup.position.set(0, -0.014 - SCROLL_H * scaleY, 0.016);
    tasselL.rotation.z = Math.sin(eased * Math.PI) * 0.14;
    tasselR.rotation.z = -Math.sin(eased * Math.PI) * 0.14;
  }

  function openForContent(
    content: RoyalSilkScrollContent,
    worldAnchorPos: readonly [number, number, number],
    rotY: number,
    isWideVideoWall = false
  ): void {
    group.position.set(worldAnchorPos[0], worldAnchorPos[1], worldAnchorPos[2]);
    group.rotation.set(0, rotY, 0);
    const widthScale = isWideVideoWall ? 1.15 : 1.0;
    group.scale.set(widthScale, 1.0, 1.0);

    const sameEntry = activeContent?.entryKey === content.entryKey && openState && !closingState;
    activeContent = content;
    openState = true;
    closingState = false;
    group.visible = true;

    if (!sameEntry) {
      buildWrappedLines(content);
      unrollT = unrollT > 0.15 ? 0.35 : 0.02;
      revealedChars = 0;
      postTypePauseSec = 0;
      scrollOffsetPx = 0;
      loopPauseSec = 0;
      lastDrawnChars = -1;
      lastDrawnScroll = -1;
      dirtyDraw = true;
      if (fontsSettled || typeof document === 'undefined' || !document.fonts?.ready) {
        redrawCanvas();
      } else {
        redrawCanvas();
        void document.fonts.ready.then(() => {
          fontsSettled = true;
          if (openState && activeContent?.entryKey === content.entryKey) {
            buildWrappedLines(activeContent);
            dirtyDraw = true;
            redrawCanvas();
          }
        });
      }
      applyUnrollGeometry(unrollT);
    }
  }

  function close(): void {
    if (!openState) return;
    closingState = true;
  }

  function setWarmupVisible(visible: boolean): void {
    if (openState) return;
    group.visible = visible;
    if (visible) {
      applyUnrollGeometry(0.85);
    }
  }

  function update(dtSec: number, elapsedSec: number): void {
    if (!openState && !closingState) return;
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    if (closingState) {
      unrollT = Math.max(0, unrollT - dt / 0.38);
      applyUnrollGeometry(unrollT);
      if (unrollT <= 0.001) {
        closingState = false;
        openState = false;
        activeContent = null;
        group.visible = false;
      }
      return;
    }

    if (unrollT < 1) {
      unrollT = Math.min(1, unrollT + dt / 0.56);
      applyUnrollGeometry(unrollT);
    }

    // Subtle silk sway when hanging open
    tasselL.rotation.z = Math.sin(elapsedSec * 2.1) * 0.045;
    tasselR.rotation.z = -Math.sin(elapsedSec * 2.1 + 0.4) * 0.045;

    // Advance Urdu typewriter reveal & automatic smooth vertical scroll
    if (unrollT > 0.35) {
      if (revealedChars < totalChars) {
        const typeSpeed = totalChars > 240 ? 36 : 26;
        revealedChars = Math.min(totalChars, revealedChars + dt * typeSpeed);

        // Find bottom pixel of active typing line and follow it smoothly once it exceeds view height
        const charIdx = Math.floor(revealedChars);
        let activeLineIdx = 0;
        for (let i = 0; i < wrappedLines.length; i += 1) {
          if (charIdx >= wrappedLines[i]!.charStart) {
            activeLineIdx = i;
          }
        }
        const activeBottomPx = (activeLineIdx + 1) * LINE_STEP_PX + 28;
        const desiredFollowPx = Math.min(
          maxScrollPx,
          Math.max(0, activeBottomPx - TEXT_VIEW_H + 46)
        );
        if (desiredFollowPx > scrollOffsetPx) {
          scrollOffsetPx += (desiredFollowPx - scrollOffsetPx) * (1 - Math.exp(-dt * 4.5));
        }
      } else if (maxScrollPx > 4) {
        // Gentle automatic reading loop after finishing typewriter
        postTypePauseSec += dt;
        if (postTypePauseSec > 1.4) {
          if (scrollOffsetPx < maxScrollPx - 0.5 && loopPauseSec <= 0) {
            scrollOffsetPx = Math.min(maxScrollPx, scrollOffsetPx + dt * 52);
          } else {
            loopPauseSec += dt;
            if (loopPauseSec >= 2.2) {
              scrollOffsetPx = 0;
              loopPauseSec = 0;
              postTypePauseSec = 0.2;
            }
          }
        }
      }

      const charDiff = Math.floor(revealedChars) !== lastDrawnChars;
      const scrollDiff = Math.abs(scrollOffsetPx - lastDrawnScroll) >= 2.2;
      const throttleOk = lastDrawTimeSec < 0 || elapsedSec - lastDrawTimeSec >= 0.065;
      if ((dirtyDraw || charDiff || scrollDiff) && throttleOk) {
        lastDrawTimeSec = elapsedSec;
        redrawCanvas();
      }
    }
  }

  function dispose(): void {
    rodGeo.dispose();
    finialGeo.dispose();
    tasselGeo.dispose();
    backingGeo.dispose();
    faceGeo.dispose();
    goldBorderGeo.dispose();
    hitGeo.dispose();
    rollerMat.dispose();
    brassMat.dispose();
    silkBackingMat.dispose();
    parchmentMat.dispose();
    hitMat.dispose();
    scrollTex.dispose();
  }

  return {
    group,
    getInteractiveHitMeshes: () => (openState && !closingState ? [hitMesh, faceMesh, backingMesh] : []),
    openForContent,
    close,
    isOpen: () => openState && !closingState,
    getActiveKey: () => activeContent?.entryKey ?? null,
    setWarmupVisible,
    update,
    dispose,
  };
}
