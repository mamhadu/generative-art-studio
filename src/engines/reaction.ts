import type { Clock, ParamMap, PointerState } from '../studio/types'
import {
  DoubleFBO,
  GLSL_HEADER,
  PALETTE_GLSL,
  NOISE_GLSL,
  ShaderEngine,
  createProgram,
  disposeTexture,
  drawQuad,
  pointerUV,
  setPaletteUniforms,
  setUniforms,
  uniforms,
} from './gl'

const UPDATE_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_state;
uniform ivec2 u_size;
uniform float u_feed;
uniform float u_kill;
uniform float u_dA;
uniform float u_dB;

vec2 stateAt(ivec2 p) {
  ivec2 q = clamp(p, ivec2(0), u_size - 1);
  return texelFetch(u_state, q, 0).rg;
}

void main() {
  ivec2 p = ivec2(vUv * vec2(u_size));
  vec2 s = stateAt(p);
  vec2 lap = -s;
  lap += (stateAt(p + ivec2(1, 0)) + stateAt(p - ivec2(1, 0)) + stateAt(p + ivec2(0, 1)) + stateAt(p - ivec2(0, 1))) * 0.2;
  lap += (stateAt(p + ivec2(1, 1)) + stateAt(p + ivec2(-1, 1)) + stateAt(p + ivec2(1, -1)) + stateAt(p + ivec2(-1, -1))) * 0.05;
  float a = s.x;
  float b = s.y;
  float reaction = a * b * b;
  float na = a + (u_dA * lap.x - reaction + u_feed * (1.0 - a));
  float nb = b + (u_dB * lap.y + reaction - (u_kill + u_feed) * b);
  fragColor = vec4(clamp(na, 0.0, 1.5), clamp(nb, 0.0, 1.5), 0.0, 1.0);
}
`

const SPLAT_FRAG = `${GLSL_HEADER}
${NOISE_GLSL}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_state;
uniform vec2 u_center;
uniform float u_radius;
uniform float u_aspect;
uniform float u_amount;
uniform float u_erase;

void main() {
  vec2 st = texture(u_state, vUv).rg;
  vec2 d = vUv - u_center;
  d.x *= u_aspect;
  float dist = length(d) / max(0.0001, u_radius);
  float m = 1.0 - smoothstep(0.15, 1.0, dist);
  m *= 0.72 + 0.28 * gasHash(vUv * 891.7);
  float e = m * u_amount;
  if (u_erase > 0.5) {
    // Clear back to fresh substrate so frontiers regrow into the hole.
    st.x = mix(st.x, 1.0, e);
    st.y = mix(st.y, 0.0, e);
  } else {
    st.x = mix(st.x, 0.22, e);
    st.y = max(st.y, e);
  }
  fragColor = vec4(st.x, st.y, 0.0, 1.0);
}
`

const DISPLAY_FRAG = `${GLSL_HEADER}
${PALETTE_GLSL}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_state;
uniform ivec2 u_size;
uniform float u_time;
uniform float u_exposure;

vec2 stateAt(ivec2 p) {
  ivec2 q = clamp(p, ivec2(0), u_size - 1);
  return texelFetch(u_state, q, 0).rg;
}

void main() {
  vec2 s = stateAt(ivec2(vUv * vec2(u_size)));
  float b = s.y;
  ivec2 p = ivec2(vUv * vec2(u_size));
  float gx = stateAt(p + ivec2(1, 0)).y - stateAt(p - ivec2(1, 0)).y;
  float gy = stateAt(p + ivec2(0, 1)).y - stateAt(p - ivec2(0, 1)).y;
  float shade = clamp(1.0 + (gx + gy) * 7.0, 0.55, 1.65);
  float t = clamp(b * 1.35, 0.0, 1.0);
  vec3 color = pal(pow(t, 0.92) + 0.02 * sin(u_time * 0.08));
  color *= shade * u_exposure;
  vec3 bg = pal(0.0) * 0.34;
  color = mix(bg, color, smoothstep(0.012, 0.3, b));
  // Soft luminous core for mature patterns.
  color += pal(0.9) * smoothstep(0.55, 1.1, b) * 0.22;
  fragColor = vec4(color, 1.0);
}
`

const GRID_SIZES = [192, 256, 384, 512, 768]

export function createReactionEngine(seed: number, params: ParamMap): ShaderEngine {
  return new ReactionEngine(seed, params)
}

class ReactionEngine extends ShaderEngine {
  private simW = 384
  private simH = 216
  private state: DoubleFBO | null = null
  private updateProgram: WebGLProgram
  private splatProgram: WebGLProgram
  private displayProgram: WebGLProgram
  private uUpdate: Record<string, WebGLUniformLocation | null>
  private uSplat: Record<string, WebGLUniformLocation | null>
  private uDisplay: Record<string, WebGLUniformLocation | null>
  private seed: number
  private needsInit = true
  private lastGrid = -1
  /** Time of the next ambient seed splat, keeping the field growing forever. */
  private nextAutoSplat = 0.8
  private autoSplatIndex = 0

  constructor(seed: number, params: ParamMap) {
    super()
    this.seed = seed
    this.updateProgram = createProgram(this.gl, UPDATE_FRAG)
    this.splatProgram = createProgram(this.gl, SPLAT_FRAG)
    this.displayProgram = createProgram(this.gl, DISPLAY_FRAG)
    this.uUpdate = uniforms(this.gl, this.updateProgram)
    this.uSplat = uniforms(this.gl, this.splatProgram)
    this.uDisplay = uniforms(this.gl, this.displayProgram)
    this.ensureSim(params)
  }

  protected onResize(): void {
    this.needsInit = true
    this.lastGrid = -1
  }

  protected onReset(nextSeed: number): void {
    this.seed = nextSeed
    this.needsInit = true
    this.nextAutoSplat = 0.8
    this.autoSplatIndex = 0
  }

  private ensureSim(params: ParamMap): void {
    const grid = GRID_SIZES[Math.max(0, Math.min(GRID_SIZES.length - 1, Math.round(params.resolution ?? 3)))]
    if (this.state && grid === this.lastGrid && this.simW > 0) return
    const aspect = Math.max(0.2, this.canvas.width / Math.max(1, this.canvas.height))
    let w: number
    let h: number
    if (aspect >= 1) {
      w = grid
      h = Math.max(16, Math.round(grid / aspect))
    } else {
      h = grid
      w = Math.max(16, Math.round(grid * aspect))
    }
    if (this.state) this.state.dispose()
    this.simW = w
    this.simH = h
    this.lastGrid = grid
    this.state = new DoubleFBO(this.gl, w, h, this.gl.RGBA16F, this.gl.RGBA, this.gl.HALF_FLOAT, this.gl.NEAREST)
    this.clearState()
    this.seedState()
  }

  private clearState(): void {
    if (!this.state) return
    const gl = this.gl
    for (const target of [this.state.read, this.state.write]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
      gl.viewport(0, 0, target.width, target.height)
      gl.clearColor(1, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.needsInit = false
  }

  private mulberry32(a: number): () => number {
    return () => {
      a |= 0
      a = (a + 0x6d2b79f5) | 0
      let t = Math.imul(a ^ (a >>> 15), 1 | a)
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
  }

  private splat(cx: number, cy: number, radius: number, amount: number, erase = false): void {
    if (!this.state) return
    const gl = this.gl
    const { read, write } = this.state
    gl.bindFramebuffer(gl.FRAMEBUFFER, write.fbo)
    gl.viewport(0, 0, write.width, write.height)
    gl.useProgram(this.splatProgram)
    setUniforms(gl, this.uSplat, {
      u_center: [cx, cy],
      u_radius: Math.max(0.002, radius),
      u_amount: amount,
      u_aspect: this.simW / Math.max(1, this.simH),
      u_erase: erase ? 1 : 0,
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, read.texture)
    if (this.uSplat.u_state) gl.uniform1i(this.uSplat.u_state, 0)
    drawQuad(gl, this.quad)
    this.state.swap()
  }

  private seedState(): void {
    const random = this.mulberry32(this.seed * 7919 + 17)
    const blobs = 10 + Math.floor(random() * 8)
    for (let i = 0; i < blobs; i += 1) {
      const cx = 0.1 + random() * 0.8
      const cy = 0.1 + random() * 0.8
      const radius = 0.018 + random() * 0.045
      this.splat(cx, cy, radius, 0.75 + random() * 0.25)
    }
    // A couple of arranged seeds read better than pure noise.
    this.splat(0.5, 0.5, 0.032, 1)
    this.splat(0.5 + 0.1 * Math.cos(this.seed), 0.5 + 0.08 * Math.sin(this.seed), 0.026, 1)
  }

  protected render(
    clock: Clock,
    params: ParamMap,
    pointer: PointerState,
  ): void {
    this.ensureSim(params)
    if (!this.state) return
    if (this.needsInit) this.seedState()
    const gl = this.gl

    const { read, write } = this.state
    const iterations =
      clock.dt > 0
        ? Math.min(36, Math.max(1, Math.round((params.steps ?? 8) * Math.min(clock.dt, 0.05) * 60 * Math.max(0.2, params.speed))))
        : 0

    if (iterations > 0) {
      gl.useProgram(this.updateProgram)
      setUniforms(gl, this.uUpdate, {
        u_feed: params.feed ?? 0.0367,
        u_kill: params.kill ?? 0.0649,
        u_dA: params.diffA ?? 1,
        u_dB: params.diffB ?? 0.5,
      })
      if (this.uUpdate.u_size) gl.uniform2i(this.uUpdate.u_size, this.simW, this.simH)
      if (this.uUpdate.u_state) gl.uniform1i(this.uUpdate.u_state, 0)
      for (let i = 0; i < iterations; i += 1) {
        const src = this.state.read
        const dst = this.state.write
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo)
        gl.viewport(0, 0, dst.width, dst.height)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, src.texture)
        drawQuad(gl, this.quad)
        this.state.swap()
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      void read
      void write
    }

    if (pointer.down && pointer.inside && (params.interact ?? 1) > 0.02) {
      const uv = pointerUV(pointer, this.width, this.height)
      const brush = params.brush ?? 28
      const radius = (brush / Math.max(1, this.width)) * (params.interact ?? 1)
      this.splat(uv.x, uv.y, radius, 0.85)
      if (clock.dt === 0) {
        // Draw a second dab so a single click registers visibly.
        this.splat(uv.x + 0.004, uv.y + 0.003, radius * 0.8, 0.8)
      }
    }

    // Gray–Scott fronts eventually fill and saturate a finite grid, leaving a
    // static texture. Keep the field alive forever with periodic deterministic
    // seed splats that ignite fresh growth where the pattern has settled.
    if (clock.dt > 0 && this.time >= this.nextAutoSplat) {
      const random = this.mulberry32(this.seed * 1337 + this.autoSplatIndex * 7919 + 11)
      this.autoSplatIndex += 1
      this.nextAutoSplat = this.time + 1.1 + random() * 0.7
      // Alternate clearing a soft patch with seeding fresh growth, so the
      // pattern keeps contracting and advancing instead of freezing.
      const erase = this.autoSplatIndex % 2 === 0
      const cx = 0.08 + random() * 0.84
      const cy = 0.08 + random() * 0.84
      if (erase) {
        this.splat(cx, cy, 0.06 + random() * 0.06, 1, true)
      } else {
        this.splat(cx, cy, 0.028 + random() * 0.045, 0.8 + random() * 0.2)
      }
    }

    const w = this.canvas.width
    const h = this.canvas.height
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, w, h)
    gl.useProgram(this.displayProgram)
    setPaletteUniforms(gl, this.uDisplay, clock.paletteId, params.saturation ?? 100, params.paletteShift ?? 0, false)
    setUniforms(gl, this.uDisplay, {
      u_time: this.time,
      u_exposure: 1.02,
    })
    if (this.uDisplay.u_size) gl.uniform2i(this.uDisplay.u_size, this.simW, this.simH)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.state.read.texture)
    if (this.uDisplay.u_state) gl.uniform1i(this.uDisplay.u_state, 0)
    drawQuad(gl, this.quad)
  }

  protected onDispose(): void {
    const gl = this.gl
    if (this.state) {
      this.state.dispose()
      this.state = null
    }
    gl.deleteProgram(this.updateProgram)
    gl.deleteProgram(this.splatProgram)
    gl.deleteProgram(this.displayProgram)
    void disposeTexture
  }
}
