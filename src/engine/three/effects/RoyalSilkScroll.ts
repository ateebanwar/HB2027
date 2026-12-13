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
export function createRoyalSilkScroll(three: ThreeNamespace): RoyalSilkScrollHandle {
  const group = new three.Group();
  group.name = 'royal-silk-scroll';
  group.visible = false;

  const SCROLL_W = 1.44;
  const SCROLL_H = 0.94;
  const LOGICAL_W = 2048;
  const LOGICAL_H = 1344;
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

  const canvas =
    typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) {
    canvas.width = 2048;
    canvas.height = 2048;
  }
  const scrollTex: THREE.Texture = canvas
    ? new three.CanvasTexture(canvas)
    : new three.DataTexture(new Uint8Array([252, 249, 242, 255]), 1, 1, three.RGBAFormat);
  scrollTex.colorSpace = three.SRGBColorSpace;
  scrollTex.minFilter = three.LinearMipmapLinearFilter;
  scrollTex.magFilter = three.LinearFilter;
  scrollTex.anisotropy = 8;
  scrollTex.needsUpdate = true;

  const parchmentMat = new three.MeshStandardMaterial({
    map: scrollTex,
    emissiveMap: scrollTex,
    emissive: 0xffffff,
    emissiveIntensity: 0.46,
    roughness: 0.9,
    metalness: 0.0,
    envMapIntensity: 0.08,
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

  const TEXT_AREA_TOP = 365;
  const TEXT_AREA_BOTTOM = 1245;
  const TEXT_VIEW_H = TEXT_AREA_BOTTOM - TEXT_AREA_TOP;
  const LINE_STEP_PX = 92;

  function buildWrappedLines(content: RoyalSilkScrollContent): void {
    wrappedLines = [];
    totalChars = 0;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, canvas.height / LOGICAL_H, 0, 0);
    const maxW = LOGICAL_W - 260;
    let cursor = 0;

    ctx.font = `700 48px ${URDU_FONT_FAMILY}`;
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
      ctx.font = `italic bold 52px ${URDU_FONT_FAMILY}`;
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
    const totalContentH = wrappedLines.length * LINE_STEP_PX + 52;
    maxScrollPx = Math.max(0, totalContentH - TEXT_VIEW_H);
  }

  function redrawCanvas(): void {
    if (!canvas || !activeContent) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = LOGICAL_W;
    const h = LOGICAL_H;
    // Uniform square scale compensation so glyphs render 1:1 on the 2048x2048 CanvasTexture
    ctx.setTransform(1, 0, 0, canvas.height / h, 0, 0);

    // Warm Luminous Ivory-Alabaster Parchment (#fcf9f2) with double gold border & subtle shadow
    ctx.fillStyle = '#f5ebd6';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.shadowColor = 'rgba(40, 20, 8, 0.22)';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#fcf9f2';
    ctx.beginPath();
    ctx.roundRect(42, 42, w - 84, h - 84, 24);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = '#c8982e';
    ctx.lineWidth = 14;
    ctx.strokeRect(46, 46, w - 92, h - 92);
    ctx.strokeStyle = 'rgba(182, 134, 40, 0.72)';
    ctx.lineWidth = 5;
    ctx.strokeRect(70, 70, w - 140, h - 140);

    // Date capsule top right in high-contrast crimson-burgundy pill
    ctx.fillStyle = '#8a112c';
    ctx.strokeStyle = '#e8c468';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.roundRect(w - 570, 92, 465, 82, 41);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.fillStyle = '#fff8e2';
    ctx.font = `bold 44px ${URDU_FONT_FAMILY}`;
    ctx.fillText(activeContent.dateUrdu, w - 338, 134);

    // Close badge top-left in high contrast crimson ink
    ctx.fillStyle = 'rgba(138, 17, 44, 0.1)';
    ctx.strokeStyle = '#8a112c';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(104, 96, 250, 74, 37);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#8a112c';
    ctx.font = `bold 40px ${URDU_FONT_FAMILY}`;
    ctx.fillText('بند کریں ×', 229, 134);

    // Hero Memory Title centered in rich royal crimson-burgundy (#8a112c)
    ctx.fillStyle = '#8a112c';
    ctx.font = `bold 68px ${URDU_FONT_FAMILY}`;
    ctx.fillText(activeContent.titleUrdu, w * 0.5, 252);

    // Divider line
    ctx.strokeStyle = '#c8982e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(160, 326);
    ctx.lineTo(w - 160, 326);
    ctx.stroke();

    // Clipped Auto-Scrolling Typewriter Viewport
    ctx.save();
    ctx.beginPath();
    ctx.rect(100, TEXT_AREA_TOP, w - 200, TEXT_VIEW_H);
    ctx.clip();

    const charLimit = Math.floor(revealedChars);
    let yCursor = TEXT_AREA_TOP + 62 - scrollOffsetPx;

    for (let i = 0; i < wrappedLines.length; i += 1) {
      const ln = wrappedLines[i]!;
      if (ln.isSpacer) {
        if (charLimit >= ln.charStart) {
          ctx.strokeStyle = 'rgba(138, 17, 44, 0.38)';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(w * 0.28, yCursor - 16);
          ctx.lineTo(w * 0.72, yCursor - 16);
          ctx.stroke();
        }
        yCursor += LINE_STEP_PX * 0.6;
        continue;
      }

      if (charLimit < ln.charStart) {
        break;
      }

      if (yCursor >= TEXT_AREA_TOP - 80 && yCursor <= TEXT_AREA_BOTTOM + 80) {
        const visibleCount = Math.min(ln.text.length, charLimit - ln.charStart);
        const partial =
          visibleCount >= ln.text.length ? ln.text : ln.text.slice(0, visibleCount);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.direction = 'rtl';
        if (ln.isShayari) {
          ctx.fillStyle = '#8a112c';
          ctx.font = `italic bold 52px ${URDU_FONT_FAMILY}`;
        } else {
          ctx.fillStyle = '#170d08';
          ctx.font = `700 48px ${URDU_FONT_FAMILY}`;
        }
        ctx.shadowBlur = 0;
        ctx.fillText(partial, w * 0.5, yCursor);
      }
      yCursor += LINE_STEP_PX;
    }
    ctx.restore();

    if (scrollOffsetPx > 4) {
      const topFade = ctx.createLinearGradient(0, TEXT_AREA_TOP, 0, TEXT_AREA_TOP + 62);
      topFade.addColorStop(0, 'rgba(252, 249, 242, 0.96)');
      topFade.addColorStop(1, 'rgba(252, 249, 242, 0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(96, TEXT_AREA_TOP, w - 192, 62);
    }
    if (maxScrollPx - scrollOffsetPx > 4) {
      const botFade = ctx.createLinearGradient(0, TEXT_AREA_BOTTOM - 68, 0, TEXT_AREA_BOTTOM);
      botFade.addColorStop(0, 'rgba(252, 249, 242, 0)');
      botFade.addColorStop(1, 'rgba(252, 249, 242, 0.96)');
      ctx.fillStyle = botFade;
      ctx.fillRect(96, TEXT_AREA_BOTTOM - 68, w - 192, 68);
    }

    ctx.direction = 'ltr';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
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
      redrawCanvas();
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
      const scrollDiff = Math.abs(scrollOffsetPx - lastDrawnScroll) >= 1.4;
      const throttleOk = lastDrawTimeSec < 0 || elapsedSec - lastDrawTimeSec >= 0.05;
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
