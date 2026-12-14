import type { Clock, ParamMap, PointerState } from '../studio/types'
import { samplePalette } from '../studio/palettes'
import {
  DoubleFBO,
  GLSL_HEADER,
  PALETTE_GLSL,
  ShaderEngine,
  createProgram,
  createTexture,
  disposeTexture,
  drawQuad,
  pointerUV,
  setPaletteUniforms,
  setUniforms,
  uniforms,
  type GLTexture,
} from './gl'

const ADVECT_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_velocity;
uniform sampler2D u_source;
uniform float u_dt;
uniform float u_dissipation;
uniform vec2 u_texel;
void main() {
  vec2 vel = texture(u_velocity, vUv).xy;
  vel = clamp(vel, vec2(-3000.0), vec2(3000.0));
  vec2 coord = vUv - u_dt * vel * u_texel;
  vec4 result = texture(u_source, coord);
  if (any(isnan(result)) || any(isinf(result))) result = vec4(0.0);
  result = clamp(result, vec4(-3000.0), vec4(8.0));
  fragColor = result / (1.0 + u_dissipation * u_dt);
}
`

const SPLAT_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_target;
uniform vec2 u_point;
uniform vec3 u_value;
uniform float u_radius;
uniform float u_aspect;
void main() {
  vec2 d = vUv - u_point;
  d.x *= u_aspect;
  float g = exp(-dot(d, d) / max(1e-7, u_radius * u_radius));
  vec3 base = texture(u_target, vUv).xyz;
  if (any(isnan(base)) || any(isinf(base))) base = vec3(0.0);
  vec3 value = base + u_value * g;
  value = clamp(value, vec3(-4000.0), vec3(8.0));
  // Keep the field bounded so the projection stays stable.
  if (length(value.xy) > 3000.0) value.xy = normalize(value.xy) * 3000.0;
  fragColor = vec4(value, 1.0);
}
`

const DIVERGENCE_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_velocity;
uniform vec2 u_texel;
void main() {
  float L = texture(u_velocity, vUv - vec2(u_texel.x, 0.0)).x;
  float R = texture(u_velocity, vUv + vec2(u_texel.x, 0.0)).x;
  float T = texture(u_velocity, vUv + vec2(0.0, u_texel.y)).y;
  float B = texture(u_velocity, vUv - vec2(0.0, u_texel.y)).y;
  float div = 0.5 * (R - L + T - B);
  fragColor = vec4(div, 0.0, 0.0, 1.0);
}
`

const CURL_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_velocity;
uniform vec2 u_texel;
void main() {
  float L = texture(u_velocity, vUv - vec2(u_texel.x, 0.0)).y;
  float R = texture(u_velocity, vUv + vec2(u_texel.x, 0.0)).y;
  float T = texture(u_velocity, vUv + vec2(0.0, u_texel.y)).x;
  float B = texture(u_velocity, vUv - vec2(0.0, u_texel.y)).x;
  fragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
}
`

const VORTICITY_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_velocity;
uniform sampler2D u_curl;
uniform vec2 u_texel;
uniform float u_curlAmount;
uniform float u_dt;
void main() {
  float L = texture(u_curl, vUv - vec2(u_texel.x, 0.0)).x;
  float R = texture(u_curl, vUv + vec2(u_texel.x, 0.0)).x;
  float T = texture(u_curl, vUv + vec2(0.0, u_texel.y)).x;
  float B = texture(u_curl, vUv - vec2(0.0, u_texel.y)).x;
  float C = texture(u_curl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 1e-4;
  force *= C * u_curlAmount;
  if (any(isnan(force)) || any(isinf(force))) force = vec2(0.0);
  force = clamp(force, vec2(-8000.0), vec2(8000.0));
  vec2 vel = texture(u_velocity, vUv).xy;
  vel += force * u_dt * 0.4;
  if (any(isnan(vel)) || any(isinf(vel))) vel = vec2(0.0);
  if (length(vel) > 3000.0) vel = normalize(vel) * 3000.0;
  fragColor = vec4(vel, 0.0, 1.0);
}
`

const PRESSURE_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_pressure;
uniform sampler2D u_divergence;
uniform vec2 u_texel;
void main() {
  float L = texture(u_pressure, vUv - vec2(u_texel.x, 0.0)).x;
  float R = texture(u_pressure, vUv + vec2(u_texel.x, 0.0)).x;
  float T = texture(u_pressure, vUv + vec2(0.0, u_texel.y)).x;
  float B = texture(u_pressure, vUv - vec2(0.0, u_texel.y)).x;
  float div = texture(u_divergence, vUv).x;
  fragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
}
`

const GRADIENT_FRAG = `${GLSL_HEADER}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_pressure;
uniform sampler2D u_velocity;
uniform vec2 u_texel;
void main() {
  float L = texture(u_pressure, vUv - vec2(u_texel.x, 0.0)).x;
  float R = texture(u_pressure, vUv + vec2(u_texel.x, 0.0)).x;
  float T = texture(u_pressure, vUv + vec2(0.0, u_texel.y)).x;
  float B = texture(u_pressure, vUv - vec2(0.0, u_texel.y)).x;
  vec2 vel = texture(u_velocity, vUv).xy;
  vec2 grad = vec2(R - L, T - B);
  if (any(isnan(grad)) || any(isinf(grad))) grad = vec2(0.0);
  vel -= 0.5 * clamp(grad, vec2(-4000.0), vec2(4000.0));
  if (any(isnan(vel)) || any(isinf(vel))) vel = vec2(0.0);
  if (length(vel) > 3000.0) vel = normalize(vel) * 3000.0;
  fragColor = vec4(vel, 0.0, 1.0);
}
`

const DISPLAY_FRAG = `${GLSL_HEADER}
${PALETTE_GLSL}
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D u_dye;
uniform float u_exposure;
uniform float u_time;
void main() {
  vec3 dye = texture(u_dye, vUv).rgb;
  if (any(isnan(dye)) || any(isinf(dye))) dye = vec3(0.0);
  dye = max(dye, vec3(0.0));
  float lum = dot(dye, vec3(0.299, 0.587, 0.114));
  vec3 bg = pal(0.0) * 0.18;
  vec3 color = 1.0 - exp(-dye * u_exposure);
  color += pal(0.8) * smoothstep(0.45, 1.4, lum) * 0.12;
  color = mix(bg, color, smoothstep(0.0, 0.18, lum));
  color *= 0.92 + 0.08 * sin(u_time * 0.2 + vUv.y * 3.0);
  fragColor = vec4(color, 1.0);
}
`

const SOLVER_SIZES = [128, 160, 192, 256, 320]

export function createFluidEngine(seed: number, params: ParamMap): ShaderEngine {
  return new FluidEngine(seed, params)
}

class FluidEngine extends ShaderEngine {
  private programs: Record<string, WebGLProgram> = {}
  private u: Record<string, Record<string, WebGLUniformLocation | null>> = {}
  private velocity!: DoubleFBO
  private dye!: DoubleFBO
  private pressure!: DoubleFBO
  private divergence!: GLTexture
  private curl!: GLTexture
  private simW = 192
  private simH = 108
  private lastRes = -1
  private seed: number
  private needsClear = true
  private frameCount = 0

  constructor(seed: number, _params: ParamMap) {
    super()
    this.seed = seed
    const gl = this.gl
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('This device cannot render floating-point textures required by the fluid solver.')
    }
    const defs: Record<string, string> = {
      advect: ADVECT_FRAG,
      splat: SPLAT_FRAG,
      divergence: DIVERGENCE_FRAG,
      curl: CURL_FRAG,
      vorticity: VORTICITY_FRAG,
      pressure: PRESSURE_FRAG,
      gradient: GRADIENT_FRAG,
      display: DISPLAY_FRAG,
    }
    for (const [name, source] of Object.entries(defs)) {
      const program = createProgram(gl, source)
      this.programs[name] = program
      this.u[name] = uniforms(gl, program)
    }
    this.ensureSim(_params)
  }

  protected onResize(): void {
    this.lastRes = -1
    this.needsClear = true
  }

  protected onReset(nextSeed: number): void {
    this.seed = nextSeed
    this.needsClear = true
  }

  private ensureSim(params: ParamMap): void {
    const res = SOLVER_SIZES[Math.max(0, Math.min(SOLVER_SIZES.length - 1, Math.round(params.resolution ?? 2)))]
    if (this.velocity && res === this.lastRes) return
    const aspect = Math.max(0.2, this.canvas.width / Math.max(1, this.canvas.height))
    let w: number
    let h: number
    if (aspect >= 1) {
      w = res
      h = Math.max(24, Math.round(res / aspect))
    } else {
      h = res
      w = Math.max(24, Math.round(res * aspect))
    }
    const gl = this.gl
    if (this.velocity) {
      this.velocity.dispose()
      this.dye.dispose()
      this.pressure.dispose()
      disposeTexture(gl, this.divergence)
      disposeTexture(gl, this.curl)
    }
    this.simW = w
    this.simH = h
    this.lastRes = res
    this.velocity = new DoubleFBO(gl, w, h, gl.RG16F, gl.RG, gl.HALF_FLOAT, gl.LINEAR)
    this.dye = new DoubleFBO(gl, w, h, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR)
    this.pressure = new DoubleFBO(gl, w, h, gl.R16F, gl.RED, gl.HALF_FLOAT, gl.LINEAR)
    this.divergence = createTexture(gl, w, h, gl.R16F, gl.RED, gl.HALF_FLOAT, gl.NEAREST)
    this.curl = createTexture(gl, w, h, gl.R16F, gl.RED, gl.HALF_FLOAT, gl.NEAREST)
    this.needsClear = true
  }

  private clearFBO(target: GLTexture): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
    gl.viewport(0, 0, target.width, target.height)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  private clearAll(): void {
    this.clearFBO(this.velocity.read)
    this.clearFBO(this.velocity.write)
    this.clearFBO(this.dye.read)
    this.clearFBO(this.dye.write)
    this.clearFBO(this.pressure.read)
    this.clearFBO(this.pressure.write)
    this.clearFBO(this.divergence)
    this.clearFBO(this.curl)
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null)
    this.needsClear = false
  }

  private bindTarget(target: GLTexture, w: number, h: number): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo)
    gl.viewport(0, 0, w, h)
  }

  private splat(
    cx: number,
    cy: number,
    fx: number,
    fy: number,
    color: [number, number, number] | null,
    radius: number,
  ): void {
    const gl = this.gl
    const splat = this.programs.splat
    const u = this.u.splat

    // Velocity
    if (Math.abs(fx) + Math.abs(fy) > 0.00001) {
      this.bindTarget(this.velocity.write, this.simW, this.simH)
      gl.useProgram(splat)
      setUniforms(gl, u, {
        u_point: [cx, cy],
        u_value: [fx, fy, 0],
        u_radius: radius,
        u_aspect: this.simW / Math.max(1, this.simH),
      })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      if (u.u_target) gl.uniform1i(u.u_target, 0)
      drawQuad(gl, this.quad)
      this.velocity.swap()
    }

    if (color) {
      this.bindTarget(this.dye.write, this.simW, this.simH)
      gl.useProgram(splat)
      setUniforms(gl, u, {
        u_point: [cx, cy],
        u_value: color,
        u_radius: radius * 1.15,
        u_aspect: this.simW / Math.max(1, this.simH),
      })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.dye.read.texture)
      if (u.u_target) gl.uniform1i(u.u_target, 0)
      drawQuad(gl, this.quad)
      this.dye.swap()
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  private paletteColor(clock: Clock, params: ParamMap, t: number, strength: number): [number, number, number] {
    const rgb = samplePalette(clock.paletteId, t, params.saturation ?? 100, true, params.paletteShift ?? 0)
    return [rgb[0] * strength, rgb[1] * strength, rgb[2] * strength]
  }

  private autoSplats(clock: Clock, params: ParamMap): void {
    const count = Math.round(params.auto ?? 1)
    if (count <= 0) return
    const base = clock.loop != null ? (clock.loop ?? 0) * Math.PI * 2 : this.time * 0.55
    for (let i = 0; i < count; i += 1) {
      const a = base * (1 + (i % 3) * 0.5) + i * 1.941 + this.seed * 0.017
      const cx = 0.5 + 0.31 * Math.sin(a + i * 2.1)
      const cy = 0.5 + 0.28 * Math.cos(a * 2 + i * 1.3)
      const fx = Math.cos(a + i) * 110
      const fy = Math.sin(a * 2 + i * 2.3) * 110
      const color = this.paletteColor(clock, params, i / Math.max(1, count) + this.time * 0.013, 0.22)
      this.splat(cx, cy, fx, fy, color, (params.splatRadius ?? 0.09) * 1.05)
    }
  }

  protected render(clock: Clock, params: ParamMap, pointer: PointerState): void {
    this.ensureSim(params)
    if (this.needsClear) {
      this.clearAll()
      const random = mulberry(this.seed)
      for (let i = 0; i < 8; i += 1) {
        const a = random() * Math.PI * 2
        this.splat(
          0.25 + random() * 0.5,
          0.25 + random() * 0.5,
          Math.cos(a) * 120,
          Math.sin(a) * 120,
          this.paletteColor(clock, params, random(), 0.9),
          (params.splatRadius ?? 0.09) * 1.4,
        )
      }
    }
    const gl = this.gl
    const velDiss = Math.max(0, (1 - (params.velocityDissipation ?? 0.985)) * 60)
    const dyeDiss = Math.max(0, (1 - (params.dyeDissipation ?? 0.986)) * 60)
    const dt = Math.max(0, Math.min(clock.dt, 1 / 30) * (params.speed ?? 1))

    if (dt > 0) {
      gl.disable(gl.BLEND)

      // Advect velocity.
      this.bindTarget(this.velocity.write, this.simW, this.simH)
      gl.useProgram(this.programs.advect)
      setUniforms(gl, this.u.advect, {
        u_dt: dt,
        u_dissipation: velDiss,
        u_texel: [1 / this.simW, 1 / this.simH],
      })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      if (this.u.advect.u_velocity) gl.uniform1i(this.u.advect.u_velocity, 0)
      if (this.u.advect.u_source) gl.uniform1i(this.u.advect.u_source, 1)
      drawQuad(gl, this.quad)
      this.velocity.swap()

      // Vorticity confinement.
      this.bindTarget(this.curl, this.simW, this.simH)
      gl.useProgram(this.programs.curl)
      setUniforms(gl, this.u.curl, { u_texel: [1 / this.simW, 1 / this.simH] })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      if (this.u.curl.u_velocity) gl.uniform1i(this.u.curl.u_velocity, 0)
      drawQuad(gl, this.quad)

      this.bindTarget(this.velocity.write, this.simW, this.simH)
      gl.useProgram(this.programs.vorticity)
      setUniforms(gl, this.u.vorticity, {
        u_texel: [1 / this.simW, 1 / this.simH],
        u_curlAmount: params.vorticity ?? 22,
        u_dt: dt,
      })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.curl.texture)
      if (this.u.vorticity.u_velocity) gl.uniform1i(this.u.vorticity.u_velocity, 0)
      if (this.u.vorticity.u_curl) gl.uniform1i(this.u.vorticity.u_curl, 1)
      drawQuad(gl, this.quad)
      this.velocity.swap()

      // Divergence.
      this.bindTarget(this.divergence, this.simW, this.simH)
      gl.useProgram(this.programs.divergence)
      setUniforms(gl, this.u.divergence, { u_texel: [1 / this.simW, 1 / this.simH] })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      if (this.u.divergence.u_velocity) gl.uniform1i(this.u.divergence.u_velocity, 0)
      drawQuad(gl, this.quad)

      // Pressure solve.
      this.clearFBO(this.pressure.read)
      this.clearFBO(this.pressure.write)
      const iterations = Math.round(params.pressure ?? 20)
      for (let i = 0; i < iterations; i += 1) {
        this.bindTarget(this.pressure.write, this.simW, this.simH)
        gl.useProgram(this.programs.pressure)
        setUniforms(gl, this.u.pressure, { u_texel: [1 / this.simW, 1 / this.simH] })
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, this.pressure.read.texture)
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, this.divergence.texture)
        if (this.u.pressure.u_pressure) gl.uniform1i(this.u.pressure.u_pressure, 0)
        if (this.u.pressure.u_divergence) gl.uniform1i(this.u.pressure.u_divergence, 1)
        drawQuad(gl, this.quad)
        this.pressure.swap()
      }

      // Project velocity.
      this.bindTarget(this.velocity.write, this.simW, this.simH)
      gl.useProgram(this.programs.gradient)
      setUniforms(gl, this.u.gradient, { u_texel: [1 / this.simW, 1 / this.simH] })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.pressure.read.texture)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      if (this.u.gradient.u_pressure) gl.uniform1i(this.u.gradient.u_pressure, 0)
      if (this.u.gradient.u_velocity) gl.uniform1i(this.u.gradient.u_velocity, 1)
      drawQuad(gl, this.quad)
      this.velocity.swap()

      // Advect dye.
      this.bindTarget(this.dye.write, this.simW, this.simH)
      gl.useProgram(this.programs.advect)
      setUniforms(gl, this.u.advect, {
        u_dt: dt,
        u_dissipation: dyeDiss,
        u_texel: [1 / this.simW, 1 / this.simH],
      })
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, this.velocity.read.texture)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, this.dye.read.texture)
      if (this.u.advect.u_velocity) gl.uniform1i(this.u.advect.u_velocity, 0)
      if (this.u.advect.u_source) gl.uniform1i(this.u.advect.u_source, 1)
      drawQuad(gl, this.quad)
      this.dye.swap()

      this.autoSplats(clock, params)
    }

    if (pointer.down && pointer.inside) {
      const uv = pointerUV(pointer, this.width, this.height)
      const dx = pointer.dx * (params.splatForce ?? 1200) * 0.12
      const dy = -pointer.dy * (params.splatForce ?? 1200) * 0.12
      const color = this.paletteColor(clock, params, this.time * 0.06 + uv.x * 0.3 + uv.y * 0.2, 0.8)
      this.splat(uv.x, uv.y, dx, dy, color, params.splatRadius ?? 0.09)
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(this.programs.display)
    setPaletteUniforms(gl, this.u.display, clock.paletteId, params.saturation ?? 100, params.paletteShift ?? 0, true)
    setUniforms(gl, this.u.display, { u_exposure: params.exposure ?? 1.15, u_time: this.time })
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.dye.read.texture)
    if (this.u.display.u_dye) gl.uniform1i(this.u.display.u_dye, 0)
    drawQuad(gl, this.quad)
  }

  protected onDispose(): void {
    const gl = this.gl
    if (this.velocity) {
      this.velocity.dispose()
      this.dye.dispose()
      this.pressure.dispose()
      disposeTexture(gl, this.divergence)
      disposeTexture(gl, this.curl)
    }
    for (const p of Object.values(this.programs)) gl.deleteProgram(p)
  }
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
