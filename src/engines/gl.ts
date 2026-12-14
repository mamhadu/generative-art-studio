import type { Clock, EngineInstance, ParamMap, PointerState } from '../studio/types'
import { paletteRgb } from '../studio/palettes'

export const GLSL_HEADER = '#version 300 es\nprecision highp float;\nprecision highp int;\n'

export const FULLSCREEN_VERT = `${GLSL_HEADER}
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`

export function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type)
  if (!shader) throw new Error('Could not create shader')
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown shader error'
    gl.deleteShader(shader)
    throw new Error(log)
  }
  return shader
}

export function createProgram(gl: WebGL2RenderingContext, fragmentSource: string, vertexSource = FULLSCREEN_VERT): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource)
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()
  if (!program) throw new Error('Could not create program')
  gl.attachShader(program, vs)
  gl.attachShader(program, fs)
  gl.linkProgram(program)
  gl.deleteShader(vs)
  gl.deleteShader(fs)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown link error'
    gl.deleteProgram(program)
    throw new Error(log)
  }
  return program
}

export function uniforms(gl: WebGL2RenderingContext, program: WebGLProgram): Record<string, WebGLUniformLocation | null> {
  const out: Record<string, WebGLUniformLocation | null> = {}
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
  for (let i = 0; i < count; i += 1) {
    const info = gl.getActiveUniform(program, i)
    if (!info) continue
    const base = info.name.replace(/\[0\]$/, '')
    out[base] = gl.getUniformLocation(program, info.name)
  }
  return out
}

export type Quad = {
  vao: WebGLVertexArrayObject
  usage: (program: WebGLProgram) => void
}

export function createQuad(gl: WebGL2RenderingContext): Quad {
  const vao = gl.createVertexArray()
  if (!vao) throw new Error('Could not create VAO')
  const buffer = gl.createBuffer()
  gl.bindVertexArray(vao)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  // All shaders declare `layout(location = 0) in vec2 aPos`.
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.enableVertexAttribArray(0)
  gl.bindVertexArray(null)
  return {
    vao,
    usage: () => {},
  }
}

/** Draw a full-screen triangle. Vertex attribute 0 is used by all shaders. */
export function drawQuad(gl: WebGL2RenderingContext, quad: Quad): void {
  gl.bindVertexArray(quad.vao)
  gl.drawArrays(gl.TRIANGLES, 0, 3)
  gl.bindVertexArray(null)
}

export type GLTexture = {
  texture: WebGLTexture
  fbo: WebGLFramebuffer
  width: number
  height: number
  internalFormat: number
  format: number
  type: number
}

export function createTexture(
  gl: WebGL2RenderingContext,
  width: number,
  height: number,
  internalFormat: number = gl.RGBA16F,
  format: number = gl.RGBA,
  type: number = gl.HALF_FLOAT,
  filter: number = gl.LINEAR,
): GLTexture {
  const texture = gl.createTexture()
  if (!texture) throw new Error('Could not create texture')
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, Math.max(1, width), Math.max(1, height), 0, format, type, null)
  const fbo = gl.createFramebuffer()
  if (!fbo) throw new Error('Could not create framebuffer')
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  if (status !== gl.FRAMEBUFFER_COMPLETE) throw new Error(`Framebuffer incomplete (0x${status.toString(16)})`)
  return { texture, fbo, width, height, internalFormat, format, type }
}

export function disposeTexture(gl: WebGL2RenderingContext, tex: GLTexture | null | undefined): void {
  if (!tex) return
  gl.deleteTexture(tex.texture)
  gl.deleteFramebuffer(tex.fbo)
}

export class DoubleFBO {
  read: GLTexture
  write: GLTexture
  private gl: WebGL2RenderingContext

  constructor(
    gl: WebGL2RenderingContext,
    width: number,
    height: number,
    internalFormat: number = gl.RGBA16F,
    format: number = gl.RGBA,
    type: number = gl.HALF_FLOAT,
    filter: number = gl.LINEAR,
  ) {
    this.gl = gl
    this.read = createTexture(gl, width, height, internalFormat, format, type, filter)
    this.write = createTexture(gl, width, height, internalFormat, format, type, filter)
  }

  get width(): number {
    return this.read.width
  }

  get height(): number {
    return this.read.height
  }

  swap(): void {
    const tmp = this.read
    this.read = this.write
    this.write = tmp
  }

  dispose(): void {
    disposeTexture(this.gl, this.read)
    disposeTexture(this.gl, this.write)
  }
}

export function bindTexture(gl: WebGL2RenderingContext, unit: number, texture: WebGLTexture): void {
  gl.activeTexture(gl.TEXTURE0 + unit)
  gl.bindTexture(gl.TEXTURE_2D, texture)
}

export function setUniforms(gl: WebGL2RenderingContext, u: Record<string, WebGLUniformLocation | null>, values: Record<string, number | number[] | boolean>): void {
  for (const [name, value] of Object.entries(values)) {
    const loc = u[name]
    if (loc == null) continue
    if (typeof value === 'number') gl.uniform1f(loc, value)
    else if (typeof value === 'boolean') gl.uniform1i(loc, value ? 1 : 0)
    else if (value.length === 2) gl.uniform2f(loc, value[0], value[1])
    else if (value.length === 3) gl.uniform3f(loc, value[0], value[1], value[2])
    else if (value.length === 4) gl.uniform4f(loc, value[0], value[1], value[2], value[3])
    else if (value.length === 15) gl.uniform3fv(loc, new Float32Array(value))
  }
}

export function setPaletteUniforms(
  gl: WebGL2RenderingContext,
  u: Record<string, WebGLUniformLocation | null>,
  paletteId: string,
  saturation: number,
  shift: number,
  cyclic: boolean,
): void {
  const colors = paletteRgb(paletteId)
  const data: number[] = []
  for (const c of colors) data.push(c[0], c[1], c[2])
  const loc = u.u_pal
  if (loc) gl.uniform3fv(loc, new Float32Array(data))
  if (u.u_sat) gl.uniform1f(u.u_sat, saturation / 100)
  if (u.u_shift) gl.uniform1f(u.u_shift, shift)
  if (u.u_cyclic) gl.uniform1i(u.u_cyclic, cyclic ? 1 : 0)
}

export const PALETTE_GLSL = `
uniform vec3 u_pal[5];
uniform float u_shift;
uniform float u_sat;
uniform int u_cyclic;

vec3 gasSaturate(vec3 c) {
  float g = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(vec3(g), c, u_sat);
}

vec3 pal(float t) {
  t = u_cyclic == 1 ? fract(t + u_shift) : clamp(t + u_shift, 0.0, 1.0);
  float x = u_cyclic == 1 ? t * 5.0 : t * 4.0;
  float i = floor(x);
  float f = smoothstep(0.0, 1.0, fract(x));
  int i0 = int(min(i, 4.0));
  int i1 = u_cyclic == 1 ? int(mod(i + 1.0, 5.0)) : int(min(i + 1.0, 4.0));
  vec3 a = u_pal[i0];
  vec3 b = u_pal[i1];
  return gasSaturate(mix(a, b, f));
}
`

export const NOISE_GLSL = `
float gasHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float gasNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = gasHash(i);
  float b = gasHash(i + vec2(1.0, 0.0));
  float c = gasHash(i + vec2(0.0, 1.0));
  float d = gasHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float gasFbm(vec2 p, int octaves) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 8; i++) {
    if (i >= octaves) break;
    v += a * gasNoise(p);
    p = rot * p * 2.02;
    a *= 0.5;
  }
  return v;
}
`

/** Shared WebGL2 setup. Throws a useful error when float render targets are unavailable. */
export function setupGL(canvas: HTMLCanvasElement): {
  gl: WebGL2RenderingContext
  quad: Quad
  floatOK: boolean
} {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: true,
    premultipliedAlpha: false,
  })
  if (!gl) throw new Error('WebGL2 is not available in this browser.')
  const floatOK = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float')
  const quad = createQuad(gl)
  gl.disable(gl.DEPTH_TEST)
  gl.disable(gl.BLEND)
  gl.clearColor(0, 0, 0, 1)
  gl.clear(gl.COLOR_BUFFER_BIT)
  return { gl, quad, floatOK }
}

export function makeCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = 2
  canvas.height = 2
  return canvas
}

export function sizeCanvas(canvas: HTMLCanvasElement, width: number, height: number, dpr: number): { w: number; h: number } {
  const w = Math.max(2, Math.floor(width * dpr))
  const h = Math.max(2, Math.floor(height * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  return { w, h }
}

export function pointerUV(pointer: PointerState, width: number, height: number): { x: number; y: number } {
  return {
    x: Math.min(1, Math.max(0, pointer.x / Math.max(1, width))),
    y: 1 - Math.min(1, Math.max(0, pointer.y / Math.max(1, height))),
  }
}

/** Base class for full-screen shader engines with common palette plumbing. */
export abstract class ShaderEngine implements EngineInstance {
  readonly canvas: HTMLCanvasElement
  readonly pixelated = false
  protected gl: WebGL2RenderingContext
  protected quad: Quad
  protected width = 2
  protected height = 2
  protected dpr = 1
  protected time = 0
  protected frame = 0

  constructor() {
    this.canvas = makeCanvas()
    const setup = setupGL(this.canvas)
    this.gl = setup.gl
    this.quad = setup.quad
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = width
    this.height = height
    this.dpr = dpr
    const { w, h } = sizeCanvas(this.canvas, width, height, dpr)
    this.gl.viewport(0, 0, w, h)
    this.onResize(w, h)
  }

  protected onResize(_w: number, _h: number): void {}

  reset(seed: number, params: ParamMap): void {
    this.time = 0
    this.frame = 0
    this.onReset(seed, params)
  }

  protected onReset(_seed: number, _params: ParamMap): void {}

  step(clock: Clock, params: ParamMap, pointer: PointerState): void {
    if (clock.dt > 0) {
      if (clock.loop == null) this.time += clock.dt * params.speed
      this.frame += 1
    }
    this.render(clock, params, pointer)
  }

  protected abstract render(clock: Clock, params: ParamMap, pointer: PointerState): void

  dispose(): void {
    this.onDispose()
    const gl = this.gl
    gl.deleteVertexArray(this.quad.vao)
  }

  protected onDispose(): void {}
}
