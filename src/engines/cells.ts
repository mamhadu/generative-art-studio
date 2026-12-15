import type { Clock, EngineInstance, ParamMap, PointerState } from '../studio/types'
import { samplePalette } from '../studio/palettes'

const MAX_CELLS = 280000

function mulberry32(a: number): () => number {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function createCellsEngine(seed: number, params: ParamMap): EngineInstance {
  return new CellsEngine(seed, params)
}

class CellsEngine implements EngineInstance {
  readonly canvas: HTMLCanvasElement
  readonly pixelated = true
  private ctx: CanvasRenderingContext2D
  private seed: number
  private width = 2
  private height = 2
  private cellSize = 6
  private gw = 2
  private gh = 2
  private state = new Uint8Array(4)
  private next = new Uint8Array(4)
  private age = new Float32Array(4)
  private img: ImageData | null = null
  private pixels: Uint8ClampedArray | null = null
  private acc = 0
  private dirty = true
  private lastRule = -1
  private lutKey = ''
  private lut: [number, number, number][] = []
  private paramsRef: ParamMap
  /** Increments each time a stagnant/extinct grid is reseeded. */
  private epoch = 0
  /** Consecutive ticks with only a tiny fraction of cells changing. */
  private lowTicks = 0

  constructor(seed: number, params: ParamMap) {
    this.seed = seed
    this.paramsRef = params
    this.canvas = document.createElement('canvas')
    const ctx = this.canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('Canvas 2D is not available.')
    this.ctx = ctx
    this.rebuild(params)
  }

  resize(width: number, height: number, dpr: number): void {
    this.width = Math.max(2, width)
    this.height = Math.max(2, height)
    void dpr
    this.rebuild(this.paramsRef)
  }

  reset(seed: number, params: ParamMap): void {
    this.seed = seed
    this.paramsRef = params
    this.acc = 0
    this.epoch = 0
    this.lastRule = -1
    this.populate(params)
    this.dirty = true
  }

  private rebuild(params: ParamMap): void {
    const requested = Math.max(2, Math.round(params.cellSize ?? 6))
    let cell = requested
    let gw = Math.ceil(this.width / cell)
    let gh = Math.ceil(this.height / cell)
    while (gw * gh > MAX_CELLS) {
      cell += 1
      gw = Math.ceil(this.width / cell)
      gh = Math.ceil(this.height / cell)
    }
    this.cellSize = cell
    this.gw = Math.max(4, gw)
    this.gh = Math.max(4, gh)
    this.canvas.width = this.gw
    this.canvas.height = this.gh
    this.state = new Uint8Array(this.gw * this.gh)
    this.next = new Uint8Array(this.gw * this.gh)
    this.age = new Float32Array(this.gw * this.gh)
    this.img = this.ctx.createImageData(this.gw, this.gh)
    this.pixels = this.img.data
    this.populate(params)
    this.dirty = true
  }

  private populate(params: ParamMap, reseed = false): void {
    if (reseed) this.epoch += 1
    this.lowTicks = 0
    const random = mulberry32(this.seed * 1301 + 7 + this.epoch * 9173)
    const rule = Math.round(params.rule ?? 0)
    const states = Math.max(3, Math.round(params.states ?? 12))
    for (let i = 0; i < this.state.length; i += 1) {
      if (rule === 0) {
        this.state[i] = Math.floor(random() * states)
        this.age[i] = 0
      } else if (rule === 2) {
        this.state[i] = random() < 0.22 ? 1 : 0
        this.age[i] = 0
      } else if (rule === 3) {
        this.state[i] = random() < 0.035 ? 1 : 0
        this.age[i] = 0
      } else {
        this.state[i] = random() < 0.32 ? 1 : 0
        this.age[i] = this.state[i] ? 1 : 0
      }
    }
    this.dirty = true
  }

  private neighbours(x: number, y: number, out: number[]): void {
    const gw = this.gw
    const gh = this.gh
    const xm = (x - 1 + gw) % gw
    const xp = (x + 1) % gw
    const ym = (y - 1 + gh) % gh
    const yp = (y + 1) % gh
    out[0] = this.state[ym * gw + x]
    out[1] = this.state[y * gw + xp]
    out[2] = this.state[yp * gw + x]
    out[3] = this.state[y * gw + xm]
    out[4] = this.state[ym * gw + xm]
    out[5] = this.state[ym * gw + xp]
    out[6] = this.state[yp * gw + xp]
    out[7] = this.state[yp * gw + xm]
  }

  private tick(params: ParamMap): void {
    const gw = this.gw
    const gh = this.gh
    const rule = Math.round(params.rule ?? 0)
    const states = Math.max(3, Math.round(params.states ?? 12))
    const moore = Math.round(params.neighbors ?? 1) === 1
    const threshold = Math.max(1, Math.round(params.threshold ?? 1))
    const decay = Math.min(0.99, Math.max(0, params.decay ?? 0.35))
    const n = [0, 0, 0, 0, 0, 0, 0, 0]
    const count = moore ? 8 : 4
    let changes = 0
    let nonzero = 0

    for (let y = 0; y < gh; y += 1) {
      for (let x = 0; x < gw; x += 1) {
        const i = y * gw + x
        const s = this.state[i]
        this.neighbours(x, y, n)
        if (rule === 0) {
          const target = (s + 1) % states
          let hits = 0
          for (let k = 0; k < count; k += 1) if (n[k] === target) hits += 1
          this.next[i] = hits >= threshold ? target : s
          this.age[i] = 0
        } else if (rule === 1) {
          let alive = 0
          for (let k = 0; k < count; k += 1) if (n[k] === 1) alive += 1
          const born = s === 0 && alive === 3
          const survive = s === 1 && (alive === 2 || alive === 3)
          const nextAlive = born || survive ? 1 : 0
          this.next[i] = nextAlive
          if (nextAlive) this.age[i] = Math.min(1, this.age[i] + 0.16)
          else this.age[i] *= 1 - decay
        } else if (rule === 2) {
          if (s === 1) {
            this.next[i] = 2
          } else if (s === 2) {
            this.next[i] = 0
          } else {
            let firing = 0
            for (let k = 0; k < count; k += 1) if (n[k] === 1) firing += 1
            this.next[i] = firing === 2 ? 1 : 0
          }
          this.age[i] = 0
        } else {
          // Seeds: dead cell with exactly two neighbours is born; every live
          // cell dies each generation.
          const alive = s === 1
          let live = 0
          for (let k = 0; k < count; k += 1) if (n[k] === 1) live += 1
          const born = !alive && live === 2
          this.next[i] = born ? 1 : 0
          if (born) this.age[i] = Math.min(1, this.age[i] + 0.12)
          else this.age[i] *= 1 - decay
        }
        if (this.next[i] !== s) changes += 1
        if (this.next[i] !== 0) nonzero += 1
      }
    }
    const tmp = this.state
    this.state = this.next
    this.next = tmp
    // A finite-grid life-like rule can die out, freeze into a still life, or
    // collapse into a tiny period-2 oscillator. Reseed when the grid goes
    // static/extinct or stays mostly dormant, so the simulation stays rich and
    // endless instead of visually going dead.
    const cells = gw * gh
    if (changes === 0 || nonzero === 0) {
      this.populate(params, true)
    } else if (changes < cells * 0.06 || nonzero < cells * 0.06) {
      this.lowTicks += 1
      if (this.lowTicks >= 24) this.populate(params, true)
    } else {
      this.lowTicks = 0
    }
    this.dirty = true
  }

  private buildLut(clock: Clock, params: ParamMap): [number, number, number][] {
    const rule = Math.round(params.rule ?? 0)
    const states = Math.max(3, Math.round(params.states ?? 12))
    const key = `${clock.paletteId}|${params.saturation}|${params.paletteShift}|${rule}|${states}`
    if (key === this.lutKey) return this.lut
    this.lutKey = key
    const sat = params.saturation ?? 100
    const shift = params.paletteShift ?? 0
    const out: [number, number, number][] = []
    const steps = rule === 0 ? states : 16
    for (let i = 0; i < steps; i += 1) {
      const rgb = samplePalette(clock.paletteId, i / steps, sat, true, shift)
      out.push([rgb[0], rgb[1], rgb[2]])
    }
    this.lut = out
    return out
  }

  render(clock: Clock, params: ParamMap): void {
    if (!this.img || !this.pixels) return
    const rule = Math.round(params.rule ?? 0)
    const states = Math.max(3, Math.round(params.states ?? 12))
    const lut = this.buildLut(clock, params)
    const bg = lut[0]
    for (let y = 0; y < this.gh; y += 1) {
      for (let x = 0; x < this.gw; x += 1) {
        const i = y * this.gw + x
        const s = this.state[i]
        const p = i * 4
        let color: [number, number, number]
        if (rule === 0) {
          color = lut[Math.min(lut.length - 1, s)]
        } else if (rule === 1 || rule === 3) {
          if (s === 1) {
            color = lut[Math.min(lut.length - 1, 8 + Math.round(this.age[i] * 5))]
          } else {
            const a = this.age[i]
            const base = bg
            const glow = lut[Math.min(lut.length - 1, 3 + Math.round(a * 7))]
            color = [
              base[0] + (glow[0] - base[0]) * a * 0.85,
              base[1] + (glow[1] - base[1]) * a * 0.85,
              base[2] + (glow[2] - base[2]) * a * 0.85,
            ]
          }
        } else {
          color = s === 1 ? lut[lut.length - 1] : s === 2 ? lut[Math.floor(lut.length * 0.55)] : bg
        }
        // Subtle grid texture.
        if ((rule === 0 ? states : 2) > 6) {
          const edge = x === 0 || y === 0 ? 0.94 : 1
          color = [color[0] * edge, color[1] * edge, color[2] * edge]
        }
        this.pixels[p] = color[0] * 255
        this.pixels[p + 1] = color[1] * 255
        this.pixels[p + 2] = color[2] * 255
        this.pixels[p + 3] = 255
      }
    }
    this.ctx.putImageData(this.img, 0, 0)
    this.dirty = false
  }

  step(clock: Clock, params: ParamMap, pointer: PointerState): void {
    this.paramsRef = params
    const requested = Math.max(2, Math.round(params.cellSize ?? 6))
    if (requested !== this.cellSize) this.rebuild(params)
    const rule = Math.round(params.rule ?? 0)
    if (rule !== this.lastRule) {
      this.lastRule = rule
      this.lutKey = ''
      this.populate(params)
    }
    const paletteKey = `${clock.paletteId}|${params.saturation}|${params.paletteShift}`
    if (paletteKey !== this.lutKey.split('|').slice(0, 3).join('|')) this.dirty = true
    if (this.dirty) this.render(clock, params)
    if (clock.dt > 0) {
      this.acc += clock.dt * (params.speed ?? 1) * (params.stepsSec ?? 18)
      let steps = Math.floor(this.acc)
      this.acc -= steps
      steps = Math.min(6, steps)
      for (let i = 0; i < steps; i += 1) this.tick(params)
      if (steps > 0) this.render(clock, params)
    }
    if (pointer.down && pointer.inside && (params.interact ?? 1) > 0.02) {
      const gx = Math.floor((pointer.x / Math.max(1, this.width)) * this.gw)
      const gy = Math.floor((pointer.y / Math.max(1, this.height)) * this.gh)
      const radius = Math.max(1, Math.round(((params.brush ?? 20) / this.cellSize) * (params.interact ?? 1)))
      const value = rule === 0 ? (this.state[gy * this.gw + gx] + 1) % Math.max(3, Math.round(params.states ?? 12)) : 1
      for (let dy = -radius; dy <= radius; dy += 1) {
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (dx * dx + dy * dy > radius * radius) continue
          const x = gx + dx
          const y = gy + dy
          if (x < 0 || y < 0 || x >= this.gw || y >= this.gh) continue
          const i = y * this.gw + x
          this.state[i] = value
          this.age[i] = 1
        }
      }
      this.dirty = true
      this.render(clock, params)
    }
  }

  dispose(): void {
    this.img = null
    this.pixels = null
    this.state = new Uint8Array(0)
    this.next = new Uint8Array(0)
  }
}
