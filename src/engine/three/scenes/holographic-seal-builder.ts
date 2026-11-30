import type * as THREE from 'three';
import type { ThreeNamespace } from '../loader';
import type { PalaceMaterialBundle } from '../materials/palace-materials';

export interface HolographicSeal3DHandle {
  readonly group: THREE.Group;
  setCalligraphyCanvas(canvas: HTMLCanvasElement): void;
  setChargeProgress(progress: number): void;
  setEngaged(engaged: boolean): void;
  triggerMilestonePulse(milestoneIndex: number): void;
  triggerUnlockSurge(): void;
  setUnlockBurst(progress: number): void;
  hasCalligraphyTexture(): boolean;
  update(
    elapsedSec: number,
    dtSec: number,
    parallaxX: number,
    parallaxY: number,
    baseScale?: number
  ): void;
  dispose(): void;
}

function createRubElHizbHollowShape(
  three: ThreeNamespace,
  outerRadius: number,
  thickness: number
): THREE.Shape {
  const shape = new three.Shape();
  const points = 16;
  for (let i = 0; i < points; i += 1) {
    const angle = (i * Math.PI) / 8;
    // Star tips at outerRadius, concave valleys at outerRadius * cos(pi/8) ~ 0.84
    const r = i % 2 === 0 ? outerRadius : outerRadius * 0.78;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const hole = new three.Path();
  const innerBase = Math.max(0.15, outerRadius - thickness);
  for (let i = 0; i < points; i += 1) {
    const angle = (i * Math.PI) / 8;
    const r = i % 2 === 0 ? innerBase : innerBase * 0.78;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  shape.holes.push(hole);
  return shape;
}

/**
 * Builds the 3D Holographic Liquid-Gold Astrolabe & "رُخسار" Nastaleeq emblem inside
 * 5 lightweight draw calls, featuring GLSL charge-arc shaders and gyroscope-reactive rings.
 */
export function buildHolographicSeal3D(
  three: ThreeNamespace,
  materials: PalaceMaterialBundle
): HolographicSeal3DHandle {
  const group = new three.Group();
  group.name = 'holographic-rukhsar-seal';

  let spinPhase = 0;
  let chargeProgress = 0;
  let engaged = false;
  let pulseIntensity = 0;
  let surgeActive = false;
  let surgeElapsed = 0;
  let unlockBurst = 0;
  let manualBurstControlled = false;
  let hasCustomTexture = false;

  // 1. Warm dynamic golden glow casting specular light onto the obsidian doors
  const sealLight = new three.PointLight(0xf6cf68, 5.5, 8.5, 1.4);
  sealLight.position.set(0, 0, 0.75);
  group.add(sealLight);

  // 2. Outer Celestial Astrolabe Ring (1 draw call) + 72 instanced degree ticks (1 draw call)
  const outerRingGroup = new three.Group();
  outerRingGroup.rotation.x = 0.28; // ~16 deg tilt for 3D depth
  group.add(outerRingGroup);

  const outerTorusGeo = new three.TorusGeometry(1.12, 0.032, 18, 84);
  const outerTorusMesh = new three.Mesh(outerTorusGeo, materials.liquidGold);
  outerRingGroup.add(outerTorusMesh);

  const tickCount = 72;
  const tickGeo = new three.BoxGeometry(0.02, 0.08, 0.025);
  const tickInstanced = new three.InstancedMesh(tickGeo, materials.girihTrim, tickCount);
  const dummy = new three.Object3D();
  for (let i = 0; i < tickCount; i += 1) {
    const theta = (i / tickCount) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const radius = 1.02;
    dummy.position.set(Math.cos(theta) * radius, Math.sin(theta) * radius, 0);
    dummy.rotation.set(0, 0, theta - Math.PI * 0.5);
    dummy.scale.set(isMajor ? 1.4 : 0.8, isMajor ? 1.35 : 0.75, 1);
    dummy.updateMatrix();
    tickInstanced.setMatrixAt(i, dummy.matrix);
  }
  tickInstanced.instanceMatrix.needsUpdate = true;
  outerRingGroup.add(tickInstanced);

  // 3. Middle Rub-el-Hizb 8-pointed star gimbal rotating on opposing tilted axis (1 draw call)
  const middleGimbalGroup = new three.Group();
  middleGimbalGroup.rotation.x = -0.36;
  middleGimbalGroup.rotation.y = 0.22;
  group.add(middleGimbalGroup);

  const octagramGeo = new three.ExtrudeGeometry(createRubElHizbHollowShape(three, 0.94, 0.065), {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.008,
    bevelSegments: 2,
  });
  octagramGeo.center();
  const octagramMesh = new three.Mesh(octagramGeo, materials.liquidGold);
  middleGimbalGroup.add(octagramMesh);

  // 4. Inner Holographic Fresnel Glow + GLSL Radial Press-and-Hold Charge Arc (1 draw call)
  const chargeUniforms = {
    uTime: { value: 0 },
    uCharge: { value: 0 },
    uEngaged: { value: 0 },
    uPulse: { value: 0 },
    uSurge: { value: 0 },
    uUnlockBurst: { value: 0 },
  };

  const chargeArcGeo = new three.PlaneGeometry(2.65, 2.65);
  const chargeArcMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: three.AdditiveBlending,
    uniforms: chargeUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uCharge;
      uniform float uEngaged;
      uniform float uPulse;
      uniform float uSurge;
      uniform float uUnlockBurst;

      void main() {
        float dist = length(vUv);
        if (dist > 1.0) discard;

        // Soft emerald-teal to warm liquid-gold core halo
        float coreAura = exp(-dist * dist * 4.2) * (0.28 + uCharge * 0.48 + uEngaged * 0.14 + uPulse * 0.22);

        // Inner Fresnel holographic ring
        float fresnelBand = smoothstep(0.032, 0.0, abs(dist - 0.61));
        float pulse = 0.72 + 0.28 * sin(uTime * 2.4 + atan(vUv.y, vUv.x) * 4.0);

        // Clockwise charge progress arc starting at top (+Y) with bright leading spark
        float angle = mod(atan(vUv.x, vUv.y) + 6.2831853, 6.2831853);
        float maxAngle = clamp(uCharge, 0.0, 1.0) * 6.2831853;
        float arcMask = step(angle, maxAngle) * step(0.001, uCharge);
        float arcBand = smoothstep(0.028, 0.0, abs(dist - 0.88));
        float arcTrack = smoothstep(0.015, 0.0, abs(dist - 0.88)) * 0.16;
        float sparkTip = smoothstep(0.08, 0.0, abs(angle - maxAngle))
          * smoothstep(0.052, 0.0, abs(dist - 0.88))
          * step(0.02, uCharge);

        // Expanding radial shockwave ripple fired at each 20% charge milestone
        float rippleRadius = mix(0.24, 0.98, 1.0 - clamp(uPulse, 0.0, 1.0));
        float milestoneWave = smoothstep(0.055, 0.0, abs(dist - rippleRadius)) * uPulse;

        // Expansion ripple on unlock surge
        float surgeRing = uSurge > 0.01
          ? smoothstep(0.06, 0.0, abs(dist - clamp(uSurge, 0.0, 1.0))) * (1.0 - uSurge)
          : 0.0;

        vec3 goldBright = vec3(1.0, 0.94, 0.76);
        vec3 goldWarm = vec3(0.84, 0.68, 0.22);
        vec3 tealTint = vec3(0.16, 0.52, 0.54);

        vec3 color = mix(tealTint, goldWarm, 0.45 + 0.55 * uCharge) * coreAura;
        color += goldBright * fresnelBand * pulse * (0.45 + uCharge * 0.55);
        color += goldWarm * arcTrack;
        color += goldBright * arcBand * arcMask * (1.1 + 0.4 * sin(uTime * 8.0));
        color += goldBright * sparkTip * 1.45;
        color += goldBright * milestoneWave * 1.25;
        color += goldBright * surgeRing * 1.4;
        color = mix(color, vec3(1.0, 0.984, 0.902) * 1.65, smoothstep(0.0, 0.45, uUnlockBurst));

        float burstFade = 1.0 - smoothstep(0.28, 0.96, uUnlockBurst);
        float alpha = clamp(
          coreAura + fresnelBand * 0.65 + arcTrack + arcBand * arcMask + sparkTip + milestoneWave + surgeRing,
          0.0,
          1.0
        ) * burstFade;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
  const chargeArcMesh = new three.Mesh(chargeArcGeo, chargeArcMat);
  chargeArcMesh.position.z = -0.04;
  group.add(chargeArcMesh);

  // 5. Crisp Liquid-Gold Nastaleeq "رُخسار" CanvasTexture Core (1 draw call)
  const fallbackPixel = new Uint8Array([0, 0, 0, 0]);
  let activeTexture: THREE.Texture = new three.DataTexture(fallbackPixel, 1, 1, three.RGBAFormat);
  activeTexture.needsUpdate = true;

  const calligraphyUniforms = {
    uMap: { value: activeTexture },
    uTime: { value: 0 },
    uCharge: { value: 0 },
    uPulse: { value: 0 },
    uHasMap: { value: 0 },
    uUnlockBurst: { value: 0 },
  };

  const calligraphyGeo = new three.PlaneGeometry(1.52, 0.76);
  const calligraphyMat = new three.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: calligraphyUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uCharge;
      uniform float uPulse;
      uniform float uHasMap;
      uniform float uUnlockBurst;

      void main() {
        if (uHasMap < 0.5) discard;
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.02) discard;

        // Animated diagonal liquid-gold metallic sheen sweep across the strokes
        float sweepCoord = vUv.x * 0.85 - vUv.y * 0.35 - fract(uTime * 0.24) * 2.2 + 0.6;
        float sweep = exp(-sweepCoord * sweepCoord * 28.0) * (0.45 + uCharge * 0.65);

        vec3 incandescence = mix(tex.rgb, vec3(1.0, 0.96, 0.80), uCharge * 0.42 + uPulse * 0.28);
        vec3 litGold = incandescence + vec3(1.0, 0.94, 0.72) * sweep;
        litGold *= 1.0 + uCharge * 0.38 + uPulse * 0.25;
        litGold = mix(litGold, vec3(1.0, 0.984, 0.902) * 1.5, smoothstep(0.0, 0.42, uUnlockBurst));
        float burstFade = 1.0 - smoothstep(0.24, 0.92, uUnlockBurst);
        gl_FragColor = vec4(litGold, tex.a * burstFade);
      }
    `,
  });

  const calligraphyMesh = new three.Mesh(calligraphyGeo, calligraphyMat);
  calligraphyMesh.position.z = 0.08;
  group.add(calligraphyMesh);

  function setCalligraphyCanvas(canvas: HTMLCanvasElement): void {
    const previous = activeTexture;
    const canvasTex = new three.CanvasTexture(canvas);
    canvasTex.colorSpace = three.SRGBColorSpace;
    canvasTex.minFilter = three.LinearFilter;
    canvasTex.magFilter = three.LinearFilter;
    canvasTex.generateMipmaps = false;
    canvasTex.needsUpdate = true;

    activeTexture = canvasTex;
    calligraphyUniforms.uMap.value = canvasTex;
    calligraphyUniforms.uHasMap.value = 1;
    hasCustomTexture = true;
    previous.dispose();
  }

  function setChargeProgress(progress: number): void {
    chargeProgress = Math.max(0, Math.min(1, progress));
    chargeUniforms.uCharge.value = chargeProgress;
    calligraphyUniforms.uCharge.value = chargeProgress;
  }

  function setEngaged(nextEngaged: boolean): void {
    engaged = nextEngaged;
    chargeUniforms.uEngaged.value = nextEngaged ? 1 : 0;
  }

  function triggerMilestonePulse(milestoneIndex: number): void {
    const strength = Math.min(1, 0.72 + Math.max(0, milestoneIndex) * 0.07);
    pulseIntensity = strength;
    chargeUniforms.uPulse.value = strength;
    calligraphyUniforms.uPulse.value = strength;
  }

  function triggerUnlockSurge(): void {
    surgeActive = true;
    surgeElapsed = 0;
    pulseIntensity = 1.0;
  }

  function setUnlockBurst(progress: number): void {
    manualBurstControlled = true;
    unlockBurst = Math.max(0, Math.min(1, progress));
    if (unlockBurst === 0) {
      surgeActive = false;
      surgeElapsed = 0;
      outerRingGroup.visible = true;
      middleGimbalGroup.visible = true;
      chargeArcMesh.visible = true;
      calligraphyMesh.visible = true;
    }
  }

  function update(
    elapsedSec: number,
    dtSec: number,
    parallaxX: number,
    parallaxY: number,
    baseScale = 1
  ): void {
    const clampedDt = Math.min(0.05, Math.max(0.001, dtSec));
    const speedMultiplier = 1.0 + chargeProgress * 5.5 + (engaged ? 0.35 : 0);
    spinPhase += clampedDt * 0.42 * speedMultiplier;

    if (pulseIntensity > 0.001) {
      pulseIntensity *= Math.exp(-clampedDt * 4.8);
    } else {
      pulseIntensity = 0;
    }
    chargeUniforms.uPulse.value = pulseIntensity;
    calligraphyUniforms.uPulse.value = pulseIntensity;

    outerRingGroup.rotation.z = spinPhase;
    outerRingGroup.rotation.x = 0.28 + parallaxY * 0.22;
    outerRingGroup.rotation.y = parallaxX * 0.26;

    middleGimbalGroup.rotation.z = -spinPhase * 1.35;
    middleGimbalGroup.rotation.x = -0.36 - parallaxY * 0.18;
    middleGimbalGroup.rotation.y = 0.22 - parallaxX * 0.22;

    calligraphyMesh.position.y = Math.sin(elapsedSec * 1.4) * 0.022;
    calligraphyMesh.rotation.y = parallaxX * 0.12;
    calligraphyMesh.rotation.x = -parallaxY * 0.1;

    chargeUniforms.uTime.value = elapsedSec;
    calligraphyUniforms.uTime.value = elapsedSec;

    let burstScale = 1;
    let activeBurst = unlockBurst;
    if (surgeActive && !manualBurstControlled) {
      surgeElapsed += clampedDt;
      activeBurst = Math.min(1, surgeElapsed / 0.4);
    }

    if (activeBurst > 0.001 || surgeActive) {
      chargeUniforms.uSurge.value = activeBurst;
      chargeUniforms.uUnlockBurst.value = activeBurst;
      calligraphyUniforms.uUnlockBurst.value = activeBurst;
      burstScale = 1 + activeBurst * 0.45;
      outerRingGroup.scale.setScalar(1 + activeBurst * 0.24);
      middleGimbalGroup.scale.setScalar(1 + activeBurst * 0.36);
      // Hide visual seal meshes without toggling group/sealLight visibility so NUM_POINT_LIGHTS stays constant (zero mid-flight PBR shader recompile).
      const meshVisible = activeBurst < 0.94;
      outerRingGroup.visible = meshVisible;
      middleGimbalGroup.visible = meshVisible;
      chargeArcMesh.visible = meshVisible;
      calligraphyMesh.visible = meshVisible;
    } else {
      chargeUniforms.uSurge.value = 0;
      chargeUniforms.uUnlockBurst.value = 0;
      calligraphyUniforms.uUnlockBurst.value = 0;
      outerRingGroup.scale.setScalar(1);
      middleGimbalGroup.scale.setScalar(1);
      outerRingGroup.visible = true;
      middleGimbalGroup.visible = true;
      chargeArcMesh.visible = true;
      calligraphyMesh.visible = true;
    }
    group.scale.setScalar(baseScale * burstScale);

    sealLight.intensity =
      (2.4 + chargeProgress * 9.5 + pulseIntensity * 4.5 + (activeBurst > 0 ? Math.sin(activeBurst * Math.PI) * 16 : 0)) *
      (1 - activeBurst);
  }

  function dispose(): void {
    outerTorusGeo.dispose();
    tickGeo.dispose();
    tickInstanced.dispose();
    octagramGeo.dispose();
    chargeArcGeo.dispose();
    chargeArcMat.dispose();
    calligraphyGeo.dispose();
    calligraphyMat.dispose();
    activeTexture.dispose();
  }

  return {
    group,
    setCalligraphyCanvas,
    setChargeProgress,
    setEngaged,
    triggerMilestonePulse,
    triggerUnlockSurge,
    setUnlockBurst,
    hasCalligraphyTexture: () => hasCustomTexture,
    update,
    dispose,
  };
}
