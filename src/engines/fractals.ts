import type { Clock, ParamMap, PointerState } from '../studio/types'
import {
  GLSL_HEADER,
  PALETTE_GLSL,
  ShaderEngine,
  createProgram,
  drawQuad,
  setPaletteUniforms,
  setUniforms,
  uniforms,
} from './gl'

const FRACTAL_FRAG = `${GLSL_HEADER}
${PALETTE_GLSL}
in vec2 vUv;
out vec4 fragColor;
uniform vec2 u_res;
uniform vec2 u_center;
uniform float u_zoom;
uniform float u_rot;
uniform int u_mode;
uniform int u_max;
uniform vec2 u_julia;
uniform float u_cycles;
uniform float u_phase;
uniform float u_warp;

vec2 rot(vec2 p, float a) {
  float c = cos(a);
  float s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}

void main() {
  vec2 uv = (vUv - 0.5) * vec2(u_res.x / u_res.y, 1.0);
  uv = rot(uv, u_rot);
  uv *= 3.0 / u_zoom;
  uv += u_warp * 0.012 * vec2(
    sin(vUv.y * 14.0 + u_phase * 2.0),
    cos(vUv.x * 14.0 - u_phase * 2.0)
  );
  vec2 c;
  vec2 z;
  if (u_mode == 1) {
    z = uv * 1.45;
    c = u_julia;
  } else {
    z = vec2(0.0);
    c = uv + u_center;
  }
  float it = 0.0;
  bool escaped = false;
  float bail = 256.0;
  for (int i = 0; i < 512; i++) {
    if (i >= u_max) break;
    if (dot(z, z) > bail) {
      escaped = true;
      break;
    }
    if (u_mode == 2) z = abs(z);
    if (u_mode == 3) z.y = -z.y;
    if (u_mode == 4) {
      float xt = abs(z.x * z.x - z.y * z.y) + c.x;
      z = vec2(xt, 2.0 * z.x * z.y + c.y);
    } else {
      z = vec2(z.x * z.x - z.y * z.y, 2.0 * z.x * z.y) + c;
    }
    it += 1.0;
  }
  float m = dot(z, z);
  if (!escaped) {
    vec3 inner = pal(0.0) * 0.22;
    fragColor = vec4(inner, 1.0);
    return;
  }
  float smoothIt = it - log2(log2(m + 1e-9) + 1e-9);
  float t = smoothIt * 0.032 * u_cycles + u_phase * 0.08;
  vec3 col = pal(t);
  float glow = exp(-m * 0.02);
  col += pal(t + 0.18) * glow * 0.18;
  float edge = smoothstep(0.0, 0.35, fract(t));
  col *= 0.82 + edge * 0.28;
  fragColor = vec4(col, 1.0);
}
`

export function createFractalEngine(seed: number, params: ParamMap): ShaderEngine {
  return new FractalEngine(seed, params)
}

class FractalEngine extends ShaderEngine {
  private program: WebGLProgram
  private u: Record<string, WebGLUniformLocation | null>
  private center: [number, number] = [-0.6, 0]
  private cameraZoom = 1
  private mode = -1
  private rotation = 0
  private phase = 0

  constructor(_seed: number, _params: ParamMap) {
    super()
    this.program = createProgram(this.gl, FRACTAL_FRAG)
    this.u = uniforms(this.gl, this.program)
  }

  protected onReset(): void {
    this.center = [-0.6, 0]
    this.cameraZoom = 1
    this.mode = -1
    this.rotation = 0
    this.phase = 0
  }

  protected onDispose(): void {
    this.gl.deleteProgram(this.program)
  }

  protected render(clock: Clock, params: ParamMap, pointer: PointerState): void {
    const gl = this.gl
    const mode = Math.round(params.mode ?? 0)
    if (mode !== this.mode) {
      this.mode = mode
      this.center = mode === 0 ? [-0.6, 0] : [0, 0]
      this.cameraZoom = 1
    }

    if (pointer.down && pointer.inside && (params.interact ?? 1) > 0.03) {
      const scale = 3.0 / (this.cameraZoom * (params.zoom ?? 1))
      this.center[0] -= (pointer.dx / Math.max(1, this.width)) * scale
      this.center[1] += (pointer.dy / Math.max(1, this.height)) * scale
    }
    if (pointer.wheel) {
      this.cameraZoom *= Math.exp(-pointer.wheel * 0.0015 * (params.interact ?? 1))
      this.cameraZoom = Math.min(400, Math.max(0.02, this.cameraZoom))
    }

    const looping = clock.loop != null
    if (looping) {
      this.phase = (clock.loop ?? 0) * Math.PI * 2
      this.rotation = Math.sin(this.phase) * 0.16 * (params.interact ?? 1)
      if (clock.dt > 0) this.time += clock.dt * params.speed
    } else {
      this.phase = this.time * 0.35
      this.rotation = Math.sin(this.time * 0.05) * 0.09
    }
    const breathe = looping ? 1 + Math.sin(this.phase * 1.0) * 0.16 : 1 + Math.sin(this.time * 0.11) * 0.06

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.program)
    setPaletteUniforms(gl, this.u, clock.paletteId, params.saturation ?? 100, params.paletteShift ?? 0, true)
    setUniforms(gl, this.u, {
      u_res: [this.canvas.width, this.canvas.height],
      u_center: this.center,
      u_zoom: this.cameraZoom * (params.zoom ?? 1) * breathe,
      u_rot: this.rotation,
      u_julia: [params.juliaRe ?? -0.8, params.juliaIm ?? 0.156],
      u_cycles: params.colorCycles ?? 1.4,
      u_phase: this.phase,
      u_warp: params.warp ?? 0.15,
    })
    if (this.u.u_max) gl.uniform1i(this.u.u_max, Math.round(params.detail ?? 160))
    if (this.u.u_mode) gl.uniform1i(this.u.u_mode, mode)
    drawQuad(gl, this.quad)
  }
}
