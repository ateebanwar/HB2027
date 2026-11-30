import type { QualityBudget } from '@core/contracts/chamber';

export interface GpuParticleFieldStepResult {
  readonly backend: 'webgl2' | 'canvas2d';
  readonly activeParticles: number;
}

export interface GpuParticleFieldInstance {
  readonly backend: 'webgl2' | 'canvas2d';
  readonly maxParticles: number;
  step(dtMs: number, budget?: QualityBudget): GpuParticleFieldStepResult;
  dispose(): void;
  readonly isDisposed: boolean;
}

const DEFAULT_PARTICLE_COUNT = 2_500;

const VERTEX_SHADER_SRC = `#version 300 es
precision mediump float;
in vec3 a_pos;
uniform float u_scale;
void main() {
  gl_Position = vec4(a_pos.xy, 0.0, 1.0);
  gl_PointSize = max(1.0, (1.5 + a_pos.z * 1.5) * u_scale);
}
`;

const FRAGMENT_SHADER_SRC = `#version 300 es
precision mediump float;
out vec4 outColor;
void main() {
  outColor = vec4(0.15, 0.25, 0.35, 1.0);
}
`;

function compileShader(
  gl: WebGL2RenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function initWebGL2Pipeline(canvas: HTMLCanvasElement): {
  gl: WebGL2RenderingContext;
  program: WebGLProgram;
  vbo: WebGLBuffer;
  posLoc: number;
  scaleLoc: WebGLUniformLocation | null;
} | null {
  try {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      powerPreference: 'low-power',
    });
    if (!gl) return null;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }

    const vbo = gl.createBuffer();
    if (!vbo) {
      gl.deleteProgram(program);
      return null;
    }

    const posLoc = gl.getAttribLocation(program, 'a_pos');
    const scaleLoc = gl.getUniformLocation(program, 'u_scale');
    return { gl, program, vbo, posLoc, scaleLoc };
  } catch {
    return null;
  }
}

export function createGpuParticleField(
  canvas: HTMLCanvasElement,
  options?: { readonly particleCount?: number }
): GpuParticleFieldInstance {
  const maxParticles = Math.max(250, options?.particleCount ?? DEFAULT_PARTICLE_COUNT);

  // State buffer: [x, y, vx, vy] in [-1, 1] NDC space; Position buffer: [x, y, z] for GPU upload.
  let physicsState: Float32Array | null = new Float32Array(maxParticles * 4);
  let vertexPositions: Float32Array | null = new Float32Array(maxParticles * 3);

  for (let i = 0; i < maxParticles; i += 1) {
    const sIdx = i * 4;
    const pIdx = i * 3;
    const angle = (i / maxParticles) * Math.PI * 2;
    const radius = ((i * 73) % 100) / 100;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    physicsState[sIdx] = x;
    physicsState[sIdx + 1] = y;
    physicsState[sIdx + 2] = Math.cos(angle + 1.57) * 0.35;
    physicsState[sIdx + 3] = Math.sin(angle + 1.57) * 0.35;

    vertexPositions[pIdx] = x;
    vertexPositions[pIdx + 1] = y;
    vertexPositions[pIdx + 2] = (i % 10) / 10;
  }

  let glResources = initWebGL2Pipeline(canvas);
  const backend: 'webgl2' | 'canvas2d' = glResources ? 'webgl2' : 'canvas2d';
  const ctx2d = glResources ? null : canvas.getContext('2d');
  let disposed = false;

  function step(dtMs: number, budget?: QualityBudget): GpuParticleFieldStepResult {
    if (disposed || !physicsState || !vertexPositions) {
      return { backend, activeParticles: 0 };
    }

    const dtSec = Math.min(0.05, Math.max(0.001, dtMs / 1000));
    const multiplier = budget?.particleMultiplier ?? 1;
    const resScale = budget?.resolutionScale ?? 1;
    const activeParticles = Math.max(64, Math.round(maxParticles * multiplier));

    const targetW = Math.max(1, Math.round(280 * resScale));
    const targetH = Math.max(1, Math.round(64 * resScale));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    for (let i = 0; i < activeParticles; i += 1) {
      const sIdx = i * 4;
      const pIdx = i * 3;
      let x = (physicsState[sIdx] ?? 0) + (physicsState[sIdx + 2] ?? 0) * dtSec;
      let y = (physicsState[sIdx + 1] ?? 0) + (physicsState[sIdx + 3] ?? 0) * dtSec;

      if (x > 1 || x < -1) {
        physicsState[sIdx + 2] = -(physicsState[sIdx + 2] ?? 0);
        x = Math.max(-1, Math.min(1, x));
      }
      if (y > 1 || y < -1) {
        physicsState[sIdx + 3] = -(physicsState[sIdx + 3] ?? 0);
        y = Math.max(-1, Math.min(1, y));
      }

      physicsState[sIdx] = x;
      physicsState[sIdx + 1] = y;
      vertexPositions[pIdx] = x;
      vertexPositions[pIdx + 1] = y;
    }

    if (glResources) {
      const { gl, program, vbo, posLoc, scaleLoc } = glResources;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0.96, 0.96, 0.96, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        vertexPositions.subarray(0, activeParticles * 3),
        gl.DYNAMIC_DRAW
      );
      if (posLoc >= 0) {
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 3, gl.FLOAT, false, 0, 0);
      }
      if (scaleLoc) {
        gl.uniform1f(scaleLoc, resScale);
      }
      gl.drawArrays(gl.POINTS, 0, activeParticles);
    } else if (ctx2d) {
      ctx2d.clearRect(0, 0, canvas.width, canvas.height);
      ctx2d.fillStyle = '#222222';
      const halfW = canvas.width * 0.5;
      const halfH = canvas.height * 0.5;
      for (let i = 0; i < activeParticles; i += 1) {
        const pIdx = i * 3;
        const px = ((vertexPositions[pIdx] ?? 0) + 1) * halfW;
        const py = ((vertexPositions[pIdx + 1] ?? 0) + 1) * halfH;
        ctx2d.fillRect(px, py, 1.5, 1.5);
      }
    }

    return { backend, activeParticles };
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;

    if (glResources) {
      const { gl, program, vbo } = glResources;
      try {
        gl.bindBuffer(gl.ARRAY_BUFFER, null);
        gl.deleteBuffer(vbo);
        gl.deleteProgram(program);
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      } catch {
        // Ignore teardown failures on lost contexts.
      }
      glResources = null;
    }

    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      // Ignore detached canvas teardown errors.
    }

    physicsState = null;
    vertexPositions = null;
  }

  return {
    backend,
    maxParticles,
    step,
    dispose,
    get isDisposed(): boolean {
      return disposed;
    },
  };
}
