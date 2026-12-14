import type { Clock, ParamMap, PointerState } from '../studio/types'
import {
  GLSL_HEADER,
  NOISE_GLSL,
  PALETTE_GLSL,
  ShaderEngine,
  createProgram,
  drawQuad,
  pointerUV,
  setPaletteUniforms,
  setUniforms,
  uniforms,
} from './gl'

const NOISE_FRAG = `${GLSL_HEADER}
${NOISE_GLSL}
${PALETTE_GLSL}
in vec2 vUv;
out vec4 fragColor;
uniform vec2 u_res;
uniform vec2 u_offset;
uniform float u_zoom;
uniform int u_mode;
uniform int u_octaves;
uniform float u_freq;
uniform float u_warp;
uniform float u_contrast;
uniform float u_cycles;
uniform float u_phase;
uniform vec2 u_pointer;
uniform float u_interact;

void main() {
  float aspect = u_res.x / u_res.y;
  vec2 uv = (vUv - 0.5) * vec2(aspect, 1.0) / u_zoom + u_offset;
  vec2 drift = vec2(cos(u_phase), sin(u_phase)) * 0.8;
  float n = 0.0;
  float v = 0.0;

  if (u_mode == 0) {
    n = gasFbm(uv * u_freq + drift, u_octaves);
  } else if (u_mode == 1) {
    vec2 p = uv * u_freq;
    float q = gasFbm(p + drift * 0.5, u_octaves);
    float r = gasFbm(p + q * u_warp + vec2(3.4, 1.7) + drift * 0.75, u_octaves);
    n = gasFbm(p + r * u_warp * 1.25 + drift, u_octaves);
  } else if (u_mode == 2) {
    float sum = 0.0;
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      vec2 pos = vec2(
        0.5 + 0.36 * cos(fi * 2.399 + u_phase * (1.0 + fi * 0.2)),
        0.5 + 0.3 * sin(fi * 3.117 + u_phase * 0.8)
      );
      pos = (pos - 0.5) * vec2(aspect, 1.0) / u_zoom + u_offset;
      float d = length((uv - pos) * vec2(1.0, 1.0));
      sum += sin(d * u_freq * 18.0 - u_phase * 2.0 + fi);
    }
    n = sum / 10.0 + 0.5;
    v = sum;
  } else if (u_mode == 3) {
    n = gasFbm(uv * u_freq + drift, u_octaves);
    float contour = abs(fract(n * 7.0 + 0.5) - 0.5);
    float line = smoothstep(0.055, 0.0, contour);
    v = line;
  } else if (u_mode == 4) {
    vec2 p = uv * u_freq + drift;
    float base = gasFbm(p, u_octaves);
    float veins = sin((uv.x + uv.y * 0.7) * u_freq * 3.3 + base * u_warp * 9.0 + u_phase * 1.5);
    n = (base * 0.58 + veins * 0.42) * 0.5 + 0.5;
  } else {
    vec2 p = uv - u_offset;
    p.x *= aspect;
    float r = length(p);
    float a = atan(p.y, p.x);
    float wave = sin(r * u_freq * 26.0 - u_phase * 2.0 + sin(a * 8.0) * u_warp * 1.8);
    float rings = sin(a * 12.0 + r * u_freq * 4.0 + u_phase);
    n = (wave * 0.62 + rings * 0.38) * 0.5 + 0.5;
    v = wave * rings;
  }

  vec2 dp = (uv - u_pointer) * vec2(aspect, 1.0);
  float pd = length(dp);
  n += 0.18 * exp(-pd * 9.0) * sin(pd * 38.0 - u_phase * 3.0) * u_interact;

  n = clamp((n - 0.5) * u_contrast + 0.5, 0.0, 1.0);
  vec3 col = pal(n * u_cycles);
  if (u_mode == 3) {
    col *= 0.6 + smoothstep(0.0, 0.2, v) * 1.1;
  }
  col += pal(n * u_cycles + 0.35) * smoothstep(0.72, 1.0, n) * 0.2;
  col = pow(max(col, 0.0), vec3(0.94));
  fragColor = vec4(col, 1.0);
}
`

export function createNoiseEngine(seed: number, params: ParamMap): ShaderEngine {
  return new NoiseEngine(seed, params)
}

class NoiseEngine extends ShaderEngine {
  private program: WebGLProgram
  private u: Record<string, WebGLUniformLocation | null>
  private offset: [number, number] = [0, 0]
  private cameraZoom = 1
  private phase = 0

  constructor(_seed: number, _params: ParamMap) {
    super()
    this.program = createProgram(this.gl, NOISE_FRAG)
    this.u = uniforms(this.gl, this.program)
  }

  protected onReset(): void {
    this.offset = [0, 0]
    this.cameraZoom = 1
  }

  protected onDispose(): void {
    this.gl.deleteProgram(this.program)
  }

  protected render(clock: Clock, params: ParamMap, pointer: PointerState): void {
    if (pointer.down && pointer.inside && (params.interact ?? 1) > 0.03) {
      const scale = 1.1 / this.cameraZoom
      this.offset[0] -= (pointer.dx / Math.max(1, this.width)) * scale
      this.offset[1] += (pointer.dy / Math.max(1, this.height)) * scale
    }
    if (pointer.wheel) {
      this.cameraZoom *= Math.exp(-pointer.wheel * 0.0015 * (params.interact ?? 1))
      this.cameraZoom = Math.min(12, Math.max(0.15, this.cameraZoom))
    }
    if (clock.loop != null) this.phase = clock.loop * Math.PI * 2
    else this.phase = this.time * 0.9
    const uv = pointerUV(pointer, this.width, this.height)
    const aspect = this.canvas.width / Math.max(1, this.canvas.height)
    // Convert pointer into the shader's panned/zoomed coordinate space.
    const px = (uv.x - 0.5) * aspect / this.cameraZoom + this.offset[0]
    const py = (uv.y - 0.5) / this.cameraZoom + this.offset[1]

    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.program)
    setPaletteUniforms(gl, this.u, clock.paletteId, params.saturation ?? 100, params.paletteShift ?? 0, true)
    setUniforms(gl, this.u, {
      u_res: [this.canvas.width, this.canvas.height],
      u_offset: this.offset,
      u_zoom: this.cameraZoom,
      u_freq: params.frequency ?? 2,
      u_warp: params.warp ?? 1.1,
      u_contrast: params.contrast ?? 1,
      u_cycles: params.colorCycles ?? 1.2,
      u_phase: this.phase,
      u_pointer: [px, py],
      u_interact: params.interact ?? 1,
    })
    if (this.u.u_mode) gl.uniform1i(this.u.u_mode, Math.round(params.mode ?? 1))
    if (this.u.u_octaves) gl.uniform1i(this.u.u_octaves, Math.round(params.detail ?? 5))
    drawQuad(gl, this.quad)
  }
}
