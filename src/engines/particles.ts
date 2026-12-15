import type { Clock, EngineInstance, ParamMap, PointerState } from '../studio/types'
import { samplePalette } from '../studio/palettes'

const MAX_PARTICLES = 120000

function mulberry32(a: number): () => number {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function fract(x: number): number {
  return x - Math.floor(x)
}

function hash2(x: number, y: number, seed: number): number {
  return fract(Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453)
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

function noise2(x: number, y: number, seed: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = smooth(x - ix)
  const fy = smooth(y - iy)
  const a = hash2(ix, iy, seed)
  const b = hash2(ix + 1, iy, seed)
  const c = hash2(ix, iy + 1, seed)
  const d = hash2(ix + 1, iy + 1, seed)
  return (a + (b - a) * fx) + ((c + (d - c) * fx) - (a + (b - a) * fx)) * fy
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0
  let amp = 0.5
  let px = x
  let py = y
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * noise2(px, py, seed + i * 13.17)
    px = px * 2.02 + 11.3
    py = py * 2.02 - 7.7
    amp *= 0.5
  }
  return sum
}

export function createParticleEngine(seed: number, params: ParamMap): EngineInstance {
  return new ParticleEngine(seed, params)
}

class ParticleEngine implements EngineInstance {
  readonly canvas: HTMLCanvasElement
  readonly pixelated = false
  private ctx: CanvasRenderingContext2D
  private seed: number
  private width = 2
  private height = 2
  private dpr = 1
  private x = new Float32Array(MAX_PARTICLES)
  private y = new Float32Array(MAX_PARTICLES)
  private age = new Float32Array(MAX_PARTICLES)
  private life = new Float32Array(MAX_PARTICLES)
  private phase = new Float32Array(MAX_PARTICLES)
  private initialized = 0
  private time = 0
  private lastTrailTime = 0
  private colorCache = new Map<string, string[]>()
  private fieldW = 0
  private fieldH = 0
  private fieldX = new Float32Array(0)
  private fieldY = new Float32Array(0)
  private fieldStamp = -1
  private fieldInterval = 0.085

  constructor(seed: number, params: ParamMap) {
    this.seed = seed
    this.canvas = document.createElement('canvas')
    const ctx = this.canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D is not available.')
    this.ctx = ctx
    this.initColors()
    this.ensureParticles(Math.round(params.count ?? 32000))
  }

  private initColors(): void {
    for (let i = 0; i < MAX_PARTICLES; i += 1) {
      this.phase[i] = (i / MAX_PARTICLES) * 24
    }
  }

  private spawn(i: number, random: () => number, anywhere = true): void {
    this.x[i] = random() * this.width
    this.y[i] = random() * this.height
    this.age[i] = anywhere ? random() * 3 : 0
    this.life[i] = 2.5 + random() * 7
  }

  private ensureParticles(count: number): void {
    const target = Math.max(1000, Math.min(MAX_PARTICLES, Math.round(count)))
    if (target > this.initialized) {
      const random = mulberry32(this.seed * 101 + this.initialized * 7 + 3)
      for (let i = this.initialized; i < target; i += 1) this.spawn(i, random)
      this.initialized = target
    }
  }

  private resetAll(): void {
    const random = mulberry32(this.seed * 7919 + 31)
    for (let i = 0; i < this.initialized; i += 1) this.spawn(i, random, false)
    this.clearCanvas()
    this.fieldStamp = -1
  }

  private clearCanvas(): void {
    const ctx = this.ctx
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    const grad = ctx.createRadialGradient(this.width * 0.5, this.height * 0.5, 0, this.width * 0.5, this.height * 0.5, Math.max(this.width, this.height) * 0.7)
    grad.addColorStop(0, '#0a0d16')
    grad.addColorStop(1, '#030409')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, this.width, this.height)
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(2, width)
    this.height = Math.max(2, height)
    this.dpr = dpr
    const w = Math.floor(width * dpr)
    const h = Math.floor(height * dpr)
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w
      this.canvas.height = h
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.buildFieldGrid()
    this.resetAll()
  }

  private buildFieldGrid(): void {
    const aspect = this.width / Math.max(1, this.height)
    if (aspect >= 1) {
      this.fieldW = 110
      this.fieldH = Math.max(30, Math.round(110 / aspect))
    } else {
      this.fieldH = 110
      this.fieldW = Math.max(30, Math.round(110 * aspect))
    }
    this.fieldX = new Float32Array(this.fieldW * this.fieldH)
    this.fieldY = new Float32Array(this.fieldW * this.fieldH)
    this.fieldStamp = -1
  }

  reset(seed: number, params: ParamMap): void {
    this.seed = seed
    this.initialized = 0
    this.ensureParticles(Math.round(params.count ?? 32000))
    this.time = 0
    this.resetAll()
  }

  private updateField(params: ParamMap, loop: number | null): void {
    const stamp = this.time
    if (Math.abs(stamp - this.fieldStamp) < this.fieldInterval) return
    this.fieldStamp = stamp
    const mode = Math.round(params.field ?? 0)
    const scale = params.flowScale ?? 2.2
    const swirl = params.swirl ?? 0.6
    const seed = this.seed * 0.37
    const a = loop != null ? loop * Math.PI * 2 : this.time * 0.32
    const ox = Math.cos(a) * 0.75
    const oy = Math.sin(a) * 0.75
    const aspect = this.width / Math.max(1, this.height)
    const fw = this.fieldW
    const fh = this.fieldH

    for (let gy = 0; gy < fh; gy += 1) {
      const ny = gy / Math.max(1, fh - 1)
      for (let gx = 0; gx < fw; gx += 1) {
        const nx = (gx / Math.max(1, fw - 1) - 0.5) * aspect * scale
        const nz = (ny - 0.5) * scale
        let fx = 0
        let fy = 0
        if (mode === 0) {
          const e = 0.09
          const c = fbm(nx + ox, nz + oy, seed, 4)
          const dx = fbm(nx + e + ox, nz + oy, seed, 4) - fbm(nx - e + ox, nz + oy, seed, 4)
          const dy = fbm(nx + ox, nz + e + oy, seed, 4) - fbm(nx + ox, nz - e + oy, seed, 4)
          fx = (dy / (2 * e) + c * 0.4) * 1.15
          fy = (-dx / (2 * e) + c * 0.4) * 1.15
        } else if (mode === 1) {
          fx = (noise2(nx * 1.4 + ox + 4.2, nz * 1.4 + oy, seed) - 0.5) * 2.4
          fy = (noise2(nx * 1.4 + ox, nz * 1.4 + oy - 7.7, seed + 5) - 0.5) * 2.4
        } else if (mode === 2) {
          const dx = nx - 0
          const dy = nz - 0
          const d = Math.sqrt(dx * dx + dy * dy) + 0.001
          const ring = Math.sin(d * 4.0 - a * 1.4) * 0.7 + 1.1
          fx = (-dy / d) * ring + (dx / d) * 0.2
          fy = (dx / d) * ring + (dy / d) * 0.2
        } else if (mode === 3) {
          const dx = nx
          const dy = nz
          const d = Math.sqrt(dx * dx + dy * dy) + 0.001
          const wave = Math.sin(d * 6 - a * 2) * 0.8
          fx = (dx / d) * (0.9 + wave) + (-dy / d) * 0.5
          fy = (dy / d) * (0.9 + wave) + (dx / d) * 0.5
        } else {
          let ang = Math.atan2(nz, nx)
          const r = Math.sqrt(nx * nx + nz * nz)
          const folds = 6
          ang = Math.abs(((ang * folds / Math.PI) % 2) - 1)
          const n = fbm(Math.cos(ang) * r * 2.5 + ox, Math.sin(ang) * r * 2.5 + oy, seed, 4)
          fx = Math.cos(ang * Math.PI + n * 6) * (0.7 + n)
          fy = Math.sin(ang * Math.PI + n * 6) * (0.7 + n)
        }
        // Swirl around the field centre.
        fx += -nz * swirl * 0.9
        fy += nx * swirl * 0.9
        this.fieldX[gy * fw + gx] = fx
        this.fieldY[gy * fw + gx] = fy
      }
    }
  }

  private sampleField(nx: number, ny: number, out: [number, number]): void {
    const fw = this.fieldW
    const fh = this.fieldH
    const fx = Math.min(0.9999, Math.max(0, nx)) * (fw - 1)
    const fy = Math.min(0.9999, Math.max(0, ny)) * (fh - 1)
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const x1 = Math.min(fw - 1, x0 + 1)
    const y1 = Math.min(fh - 1, y0 + 1)
    const tx = fx - x0
    const ty = fy - y0
    const i00 = y0 * fw + x0
    const i10 = y0 * fw + x1
    const i01 = y1 * fw + x0
    const i11 = y1 * fw + x1
    out[0] = (this.fieldX[i00] * (1 - tx) + this.fieldX[i10] * tx) * (1 - ty) + (this.fieldX[i01] * (1 - tx) + this.fieldX[i11] * tx) * ty
    out[1] = (this.fieldY[i00] * (1 - tx) + this.fieldY[i10] * tx) * (1 - ty) + (this.fieldY[i01] * (1 - tx) + this.fieldY[i11] * tx) * ty
  }

  private colors(clock: Clock, params: ParamMap): string[] {
    const key = `${clock.paletteId}|${params.saturation}|${params.paletteShift}`
    const cached = this.colorCache.get(key)
    if (cached) return cached
    const colors: string[] = []
    for (let i = 0; i < 24; i += 1) {
      const rgb = samplePalette(clock.paletteId, i / 24, params.saturation ?? 100, true, params.paletteShift ?? 0)
      colors.push(`rgba(${Math.round(rgb[0] * 255)},${Math.round(rgb[1] * 255)},${Math.round(rgb[2] * 255)},0.62)`)
    }
    if (this.colorCache.size > 24) this.colorCache.clear()
    this.colorCache.set(key, colors)
    return colors
  }

  step(clock: Clock, params: ParamMap, pointer: PointerState): void {
    this.ensureParticles(Math.round(params.count ?? 32000))
    this.updateField(params, clock.loop)
    const ctx = this.ctx
    const dt = clock.dt
    if (dt <= 0) return
    this.time += dt * (params.speed ?? 1)
    const speed = params.speed ?? 1
    const strength = params.flowStrength ?? 1.1
    const minDim = Math.min(this.width, this.height)
    const interact = params.interact ?? 1
    const random = mulberry32((this.seed + Math.floor(this.time * 13)) | 0)
    const active = this.initialized

    const fade = Math.min(0.35, Math.max(0.004, (params.trails ?? 0.055) * Math.min(2, dt * 60)))
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = `rgba(3,4,9,${fade})`
    ctx.fillRect(0, 0, this.width, this.height)

    const colors = this.colors(clock, params)
    const buckets: number[][] = Array.from({ length: 24 }, () => [])
    const flow: [number, number] = [0, 0]
    const pointRadius = interact * 170
    const pointerX = pointer.x
    const pointerY = pointer.y
    const pointerActive = pointer.down && pointer.inside && interact > 0.02

    for (let i = 0; i < active; i += 1) {
      const oldX = this.x[i]
      const oldY = this.y[i]
      this.age[i] += dt
      if (this.age[i] > this.life[i] || oldX < -20 || oldX > this.width + 20 || oldY < -20 || oldY > this.height + 20) {
        // Respawn inside the canvas for a fresh life. (Overwriting x/y with the
        // old position here used to strand escaped particles off-screen forever,
        // slowly emptying the canvas.)
        this.spawn(i, random, false)
        continue
      }
      this.sampleField(oldX / this.width, oldY / this.height, flow)
      let vx = flow[0]
      let vy = flow[1]
      if (pointerActive) {
        const dx = pointerX - oldX
        const dy = pointerY - oldY
        const dist = Math.sqrt(dx * dx + dy * dy)
        if (dist < pointRadius && dist > 0.5) {
          const falloff = 1 - dist / pointRadius
          vx += (dx / dist) * falloff * 2.2 + (-dy / dist) * falloff * 1.3
          vy += (dy / dist) * falloff * 2.2 + (dx / dist) * falloff * 1.3
        }
      }
      const step = minDim * dt * strength * 0.78
      const nx = oldX + vx * step * speed
      const ny = oldY + vy * step * speed
      this.x[i] = nx
      this.y[i] = ny
      const bucket = Math.floor((this.phase[i] + (params.paletteShift ?? 0) * 24) % 24)
      buckets[bucket].push(oldX, oldY, nx, ny)
    }

    ctx.globalCompositeOperation = 'lighter'
    ctx.lineWidth = Math.max(0.2, params.lineWidth ?? 0.8)
    ctx.lineCap = 'round'
    for (let b = 0; b < 24; b += 1) {
      const segs = buckets[b]
      if (!segs.length) continue
      ctx.strokeStyle = colors[b]
      ctx.beginPath()
      for (let s = 0; s < segs.length; s += 4) {
        ctx.moveTo(segs[s], segs[s + 1])
        ctx.lineTo(segs[s + 2], segs[s + 3])
      }
      ctx.stroke()
    }
    ctx.globalCompositeOperation = 'source-over'
    this.lastTrailTime = this.time
  }

  dispose(): void {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
  }
}
