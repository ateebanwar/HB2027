import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const EDGE_PATH = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 3198;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CDP_PORT = 9233;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function checkNoMdFiles(dir) {
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...checkNoMdFiles(full));
    else if (entry.name.toLowerCase().endsWith('.md')) found.push(full);
  }
  return found;
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message));
          else p.resolve(msg.result);
        }
      } else if (msg.method) {
        const ls = this.listeners.get(msg.method);
        if (ls) for (const fn of ls) fn(msg.params);
      }
    });
  }
  async open() {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
  }
  async evalExpr(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Eval exception: ${res.exceptionDetails.exception?.description || res.exceptionDetails.text}`
      );
    }
    return res.result?.value;
  }
  async screenshot(outFile) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(outFile, Buffer.from(data, 'base64'));
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.text();
    } catch {}
    await sleep(350);
  }
  throw new Error('Timed out waiting for Next.js production server');
}

async function main() {
  const mdFiles = checkNoMdFiles(process.cwd());
  if (mdFiles.length > 0) {
    throw new Error(`Found forbidden .md files: ${mdFiles.join(', ')}`);
  }

  const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
  const serverProc = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT)], {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const userDataDir = path.join(os.tmpdir(), `qasr-p13-edge-${Date.now()}`);
  fs.mkdirSync(userDataDir, { recursive: true });

  let edgeProc = null;
  let cdp = null;

  try {
    const htmlText = await waitForServer(BASE_URL);
    if (htmlText.toLowerCase().includes('three.module') || htmlText.includes('node_modules/three')) {
      throw new Error('Initial HTML unexpectedly references Three.js!');
    }

    edgeProc = spawn(
      EDGE_PATH,
      [
        `--remote-debugging-port=${CDP_PORT}`,
        `--user-data-dir=${userDataDir}`,
        '--headless=new',
        '--disable-gpu-sandbox',
        '--enable-webgl',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
        '--no-first-run',
        '--no-default-browser-check',
        '--window-size=1440,900',
        'about:blank',
      ],
      { stdio: 'ignore' }
    );

    let targets = null;
    for (let i = 0; i < 30; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`);
        if (res.ok) {
          targets = await res.json();
          if (Array.isArray(targets) && targets.length > 0) break;
        }
      } catch {}
      await sleep(250);
    }
    const pageTarget = targets?.find((t) => t.type === 'page') ?? targets?.[0];
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error('Failed to discover Edge CDP target');
    }

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.open();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    const consoleErrors = [];
    const failedResponses = [];
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error' || p.type === 'warning') {
        const msg = p.args.map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(`[${p.type}] ${msg}`);
      }
    });
    cdp.on('Runtime.exceptionThrown', (p) => {
      consoleErrors.push(`[exception] ${p.exceptionDetails?.exception?.description || p.exceptionDetails?.text}`);
    });
    cdp.on('Network.responseReceived', (p) => {
      const url = p.response?.url || '';
      if (p.response?.status >= 400 && !url.endsWith('/favicon.ico')) {
        failedResponses.push(`${p.response.status} ${url}`);
      }
    });

    // 1. Desktop 1440x900 initial framing & zero-legacy-overlay check
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send('Page.navigate', { url: BASE_URL });

    let ready = false;
    for (let i = 0; i < 60; i++) {
      const state = await cdp.evalExpr(`(() => {
        const slot = document.querySelector('[data-three-gate-slot="true"]');
        const t = window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.();
        return {
          ready: slot?.getAttribute('data-three-ready'),
          exteriorLoaded: Boolean(t?.exteriorLoaded),
          t,
        };
      })()`);
      if (state?.ready === 'true' && state?.exteriorLoaded) {
        ready = true;
        console.log('DESKTOP 1440x900 READY TELEMETRY:', JSON.stringify(state.t));
        break;
      }
      await sleep(300);
    }
    if (!ready) throw new Error('Timed out waiting for desktop UnifiedPalaceStage ready');

    const legacyCheck = await cdp.evalExpr(`({
      hasSeal: Boolean(document.querySelector('[data-seal-trigger]')),
      hasCipher: Boolean(document.querySelector('[data-cipher-lock]')),
      hasLegacyText: document.body.innerText.includes('مہر تھامے رکھیے'),
      hasGyroHud: Boolean(document.querySelector('[data-hud-gyro="true"]')),
    })`);
    console.log('LEGACY PURGE CHECK:', JSON.stringify(legacyCheck));
    if (legacyCheck.hasSeal || legacyCheck.hasCipher || legacyCheck.hasLegacyText) {
      throw new Error(`Legacy overlay still present: ${JSON.stringify(legacyCheck)}`);
    }
    if (!legacyCheck.hasGyroHud) {
      throw new Error('Expected HUD gyroscope toggle button');
    }

    await sleep(500);
    await cdp.screenshot('shot-p13-desktop-1440.png');

    // 2. Switch to Smartphone 360x800 & capture distant full-mansion exterior view
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 360,
      height: 800,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await sleep(500);
    const mobileInit = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    console.log('MOBILE 360x800 INITIAL TELEMETRY:', JSON.stringify(mobileInit));
    await cdp.screenshot('shot-p13-exterior-360.png');

    // 3. Tap HUD Gyro button (genuine user activation for requestPermission) & test 25-deg gyro + diagonal walk
    const gyroBox = await cdp.evalExpr(`(() => {
      const el = document.querySelector('[data-hud-gyro="true"]');
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 } : null;
    })()`);
    if (gyroBox) {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: gyroBox.x, y: gyroBox.y, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: gyroBox.x, y: gyroBox.y, button: 'left', clickCount: 1 });
      await sleep(250);
    }

    // Stream realistic smooth DeviceOrientation angle increments rotating yaw ~25 deg left
    await cdp.send('DeviceOrientation.setDeviceOrientationOverride', { alpha: 0, beta: 90, gamma: 0 });
    await sleep(120);
    for (let step = 1; step <= 14; step++) {
      const frac = step / 14;
      await cdp.send('DeviceOrientation.setDeviceOrientationOverride', {
        alpha: Number((25 * frac).toFixed(2)),
        beta: Number((90 + 2 * frac).toFixed(2)),
        gamma: 0,
      });
      await sleep(35);
    }
    // Settle remaining low-pass steps cleanly
    for (let s = 1; s <= 10; s++) {
      await cdp.send('DeviceOrientation.setDeviceOrientationOverride', {
        alpha: Number((25 + (s % 2) * 0.05).toFixed(3)),
        beta: 92,
        gamma: 0,
      });
      await sleep(30);
    }
    await cdp.send('DeviceOrientation.clearDeviceOrientationOverride');
    await sleep(250);
    const afterGyroYaw = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    const gyroDiag = await cdp.evalExpr(`({
      gyroBtnAttr: document.querySelector('[data-hud-gyro="true"]')?.getAttribute('data-gyro-enabled'),
      hasDOE: typeof window.DeviceOrientationEvent,
      hasReqPerm: typeof window.DeviceOrientationEvent?.requestPermission,
    })`);
    console.log('AFTER 25-DEG GYRO ROTATION:', { ...gyroDiag, yaw: afterGyroYaw?.fppYawRad, pitch: afterGyroYaw?.fppPitchRad, pos: afterGyroYaw?.cameraPosition });
    if (Math.abs(afterGyroYaw?.fppYawRad ?? 0) < 0.25) {
      throw new Error(`Expected gyroscope yaw rotation toward +25 deg (~0.436 rad), got ${afterGyroYaw?.fppYawRad}`);
    }

    const startPos = afterGyroYaw.cameraPosition;
    // Scroll forward while rotated ~25 deg -> confirm diagonal trajectory (-X and -Z, zero rail lock!)
    for (let i = 0; i < 6; i++) {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 180, y: 400, deltaX: 0, deltaY: 220 });
      await sleep(75);
    }
    await sleep(450);
    const afterDiagWalk = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    const moveDx = afterDiagWalk.cameraPosition[0] - startPos[0];
    const moveDz = afterDiagWalk.cameraPosition[2] - startPos[2];
    console.log('DIAGONAL GAZE-ALIGNED WALK CHECK:', { startPos, endPos: afterDiagWalk.cameraPosition, moveDx, moveDz });
    if (moveDx > -0.8 || moveDz > -1.0) {
      throw new Error(`Camera did not walk diagonally along ~25-deg gaze vector! dx=${moveDx}, dz=${moveDz}`);
    }

    // 4. Steer toward front steps & climb onto porch outside main doors
    const extWaypoints = [
      [0, 12.0],
      [0, 5.2],
    ];
    for (const targetPt of extWaypoints) {
      for (let step = 0; step < 50; step++) {
        const cur = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
        if (!cur) break;
        const [cx, , cz] = cur.cameraPosition;
        const dx = targetPt[0] - cx;
        const dz = targetPt[1] - cz;
        if (Math.hypot(dx, dz) < 1.35 || cur.approachProgress >= 0.90) break;

        const desiredYaw = Math.atan2(-dx, -dz);
        let yawErr = desiredYaw - cur.fppYawRad;
        while (yawErr > Math.PI) yawErr -= Math.PI * 2;
        while (yawErr < -Math.PI) yawErr += Math.PI * 2;
        if (Math.abs(yawErr) > 0.08) {
          const dragPx = Math.max(-130, Math.min(130, (-yawErr / 2.85) * 360));
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 180, y: 400, button: 'left', clickCount: 1 });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 180 + dragPx, y: 400, button: 'left' });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 180 + dragPx, y: 400, button: 'left', clickCount: 1 });
          await sleep(35);
        }
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 180, y: 400, deltaX: 0, deltaY: 260 });
        await sleep(55);
      }
    }
    await sleep(450);

    // Ensure camera looks cleanly straight toward door center before tapping door
    const atDoor = await cdp.evalExpr(`(() => {
      const t = window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.();
      const btn = document.querySelector('[data-gate-door-trigger="true"]');
      return { t, hasDoorPrompt: Boolean(btn) };
    })()`);
    console.log('AT FRONT DOORWAY TELEMETRY:', JSON.stringify(atDoor));
    if (!atDoor?.hasDoorPrompt) {
      throw new Error('Expected tap-to-open door prompt pill near main entrance');
    }

    // Center view toward doorway & tap door button
    const curYawAtDoor = atDoor.t.fppYawRad;
    if (Math.abs(curYawAtDoor) > 0.06) {
      const fixPx = Math.max(-130, Math.min(130, (curYawAtDoor / 2.85) * 360));
      await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 180, y: 400, button: 'left', clickCount: 1 });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 180 + fixPx, y: 400, button: 'left' });
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 180 + fixPx, y: 400, button: 'left', clickCount: 1 });
      await sleep(250);
    }

    await cdp.evalExpr(`document.querySelector('[data-gate-door-trigger="true"]')?.click()`);
    await sleep(950);

    const afterDoorTap = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    console.log('AFTER DOOR TAP TELEMETRY:', JSON.stringify(afterDoorTap));
    if (!afterDoorTap?.gateOpenedByTap || afterDoorTap.doorOpenProgress < 0.75) {
      throw new Error(`Door failed to open cleanly: ${JSON.stringify(afterDoorTap)}`);
    }
    if (afterDoorTap.floorLevel !== 'exterior') {
      throw new Error(`Camera should remain stationary outside after door tap, got ${afterDoorTap.floorLevel}`);
    }
    await cdp.screenshot('shot-p13-gate-open.png');

    // 5. Scroll forward through open archway into interior mansion hall
    for (let i = 0; i < 9; i++) {
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 180, y: 400, deltaX: 0, deltaY: 220 });
      await sleep(75);
    }
    await sleep(500);
    // Look slightly right toward fireplace/balcony
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 180, y: 400, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 115, y: 390, button: 'left' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 115, y: 390, button: 'left', clickCount: 1 });
    await sleep(350);

    const interiorTel = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    console.log('INTERIOR EYE-LEVEL TELEMETRY:', JSON.stringify(interiorTel));
    if (interiorTel?.floorLevel !== 'ground' || Math.abs((interiorTel?.cameraEyeHeightY ?? 0) - 1.65) > 0.35) {
      throw new Error(`Expected ground floor eye height ~1.65m, got ${JSON.stringify(interiorTel)}`);
    }
    await cdp.screenshot('shot-p13-interior-eye.png');

    // 6. Test 360-deg gyro yaw + upward pitch (+55..65 deg toward chandeliers) & climb left curved staircase to balcony
    await cdp.send('DeviceOrientation.setDeviceOrientationOverride', { alpha: 25, beta: 90, gamma: 0 });
    await sleep(100);
    for (let i = 1; i <= 18; i++) {
      const f = i / 18;
      await cdp.send('DeviceOrientation.setDeviceOrientationOverride', {
        alpha: Number((25 + 180 * f).toFixed(2)),
        beta: Number((90 + 58 * f).toFixed(2)),
        gamma: 0,
      });
      await sleep(35);
    }
    for (let s = 1; s <= 10; s++) {
      await cdp.send('DeviceOrientation.setDeviceOrientationOverride', {
        alpha: Number((205 + (s % 2) * 0.05).toFixed(3)),
        beta: 148,
        gamma: 0,
      });
      await sleep(30);
    }
    await sleep(220);
    await cdp.send('DeviceOrientation.clearDeviceOrientationOverride');
    await sleep(300);
    const fullSpinTel = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    console.log('GYRO 360 YAW + UPWARD PITCH:', { yaw: fullSpinTel?.fppYawRad, pitch: fullSpinTel?.fppPitchRad });
    if ((fullSpinTel?.fppPitchRad ?? 0) < 0.45) {
      throw new Error(`Expected upward pitch from gyro tilt, got ${fullSpinTel?.fppPitchRad}`);
    }

    // Re-level pitch slightly & navigate gaze-aligned up the left curved staircase
    await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 180, y: 400, button: 'left', clickCount: 1 });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 180, y: 580, button: 'left' });
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 180, y: 580, button: 'left', clickCount: 1 });
    await sleep(150);

    const stairWaypoints = [
      [-3.8, 0.9],
      [-5.6, -0.7],
      [-8.0, -2.5],
      [-9.5, -6.2],
      [-9.4, -10.8],
    ];
    let maxEyeY = 0;
    let reachedBalcony = false;
    for (const targetPt of stairWaypoints) {
      for (let step = 0; step < 14; step++) {
        const cur = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
        if (!cur) break;
        maxEyeY = Math.max(maxEyeY, cur.cameraEyeHeightY ?? 0);
        if (cur.floorLevel === 'balcony') reachedBalcony = true;

        const [cx, , cz] = cur.cameraPosition;
        const dx = targetPt[0] - cx;
        const dz = targetPt[1] - cz;
        if (Math.hypot(dx, dz) < 1.2) break;

        const desiredYaw = Math.atan2(-dx, -dz);
        let yawErr = desiredYaw - cur.fppYawRad;
        while (yawErr > Math.PI) yawErr -= Math.PI * 2;
        while (yawErr < -Math.PI) yawErr += Math.PI * 2;
        if (Math.abs(yawErr) > 0.09) {
          const dragPx = Math.max(-135, Math.min(135, (-yawErr / 3.15) * 360));
          await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 180, y: 400, button: 'left', clickCount: 1 });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 180 + dragPx, y: 400, button: 'left' });
          await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 180 + dragPx, y: 400, button: 'left', clickCount: 1 });
          await sleep(30);
        }
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 180, y: 400, deltaX: 0, deltaY: 190 });
        await sleep(55);
      }
    }
    await sleep(450);
    const balconyTel = await cdp.evalExpr(`window.__QASR_GET_PALACE_STAGE_TELEMETRY__?.()`);
    console.log('BALCONY TELEMETRY:', JSON.stringify(balconyTel), 'maxEyeY:', maxEyeY);
    if (!reachedBalcony && (balconyTel?.cameraEyeHeightY ?? 0) < 4.5) {
      throw new Error(`Did not climb curved stairs onto 2nd-floor balcony! eyeY=${balconyTel?.cameraEyeHeightY}`);
    }
    await cdp.screenshot('shot-p13-balcony.png');

    // 7. Unmount -> /?diag=1 VRAM reclamation check
    await cdp.evalExpr(`(() => {
      window.history.pushState({}, '', '/?diag=1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    })()`);
    await sleep(750);
    const vramAfter = await cdp.evalExpr(`window.__QASR_LAST_VRAM_DISPOSED__`);
    console.log('VRAM AFTER DISPOSE:', JSON.stringify(vramAfter));
    if (!vramAfter || vramAfter.geometries !== 0 || vramAfter.textures !== 0) {
      throw new Error(`VRAM leak detected: ${JSON.stringify(vramAfter)}`);
    }

    if (failedResponses.length > 0) {
      throw new Error(`Failed HTTP responses: ${failedResponses.join(' | ')}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Console warnings/errors detected: ${consoleErrors.join(' | ')}`);
    }

    console.log('ALL PHASE 13 CDP AUDIT CHECKS PASSED SUCCESSFULLY!');
  } finally {
    cdp?.close();
    try {
      if (edgeProc?.pid) execSync(`taskkill /PID ${edgeProc.pid} /T /F`, { stdio: 'ignore' });
    } catch {}
    try {
      if (serverProc?.pid) execSync(`taskkill /PID ${serverProc.pid} /T /F`, { stdio: 'ignore' });
    } catch {}
    await sleep(300);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error('AUDIT FAILED:', err);
  process.exit(1);
});
