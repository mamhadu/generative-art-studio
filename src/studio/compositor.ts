import type { PostParams } from './types'

/** Composites any engine surface into the visible/capture canvas with shared post FX. */
export class Compositor {
  private bloomCanvas = document.createElement('canvas')
  private grainCanvas = document.createElement('canvas')
  private scanCanvas = document.createElement('canvas')
  private grainPattern: CanvasPattern | null = null
  private scanPattern: CanvasPattern | null = null

  constructor() {
    this.buildGrain()
    this.buildScanlines()
  }

  private buildGrain(): void {
    const size = 160
    this.grainCanvas.width = size
    this.grainCanvas.height = size
    const ctx = this.grainCanvas.getContext('2d')
    if (!ctx) return
    const img = ctx.createImageData(size, size)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255
      img.data[i] = v
      img.data[i + 1] = v
      img.data[i + 2] = v
      img.data[i + 3] = 255
    }
    ctx.putImageData(img, 0, 0)
    this.grainPattern = ctx.createPattern(this.grainCanvas, 'repeat')
  }

  private buildScanlines(): void {
    this.scanCanvas.width = 2
    this.scanCanvas.height = 4
    const ctx = this.scanCanvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, 2, 4)
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.fillRect(0, 2, 2, 2)
    this.scanPattern = ctx.createPattern(this.scanCanvas, 'repeat')
  }

  draw(
    ctx: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    width: number,
    height: number,
    post: PostParams,
    pixelated = false,
  ): void {
    const w = Math.max(2, Math.round(width))
    const h = Math.max(2, Math.round(height))
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.filter = 'none'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = !pixelated
    ctx.imageSmoothingQuality = 'high'

    // Center-crop the engine surface to the target aspect instead of stretching it.
    const sourceW = Math.max(1, source.width)
    const sourceH = Math.max(1, source.height)
    const targetAspect = w / h
    const sourceAspect = sourceW / sourceH
    let sx = 0
    let sy = 0
    let sw = sourceW
    let sh = sourceH
    if (sourceAspect > targetAspect) {
      sw = sourceH * targetAspect
      sx = (sourceW - sw) / 2
    } else if (sourceAspect < targetAspect) {
      sh = sourceW / targetAspect
      sy = (sourceH - sh) / 2
    }

    const filters: string[] = []
    if (Math.abs((post.brightness ?? 1) - 1) > 0.001) filters.push(`brightness(${post.brightness})`)
    if (Math.abs((post.contrast ?? 1) - 1) > 0.001) filters.push(`contrast(${post.contrast})`)
    if (filters.length) ctx.filter = filters.join(' ')

    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, w, h)

    if (post.chromatic > 0.01) {
      const off = 1.5 + post.chromatic * 10
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = Math.min(0.6, post.chromatic * 0.55)
      ctx.filter = `${filters.join(' ')} hue-rotate(80deg) saturate(2.4)`.trim()
      ctx.drawImage(source, sx, sy, sw, sh, -off, 0, w, h)
      ctx.filter = `${filters.join(' ')} hue-rotate(-70deg) saturate(2.4)`.trim()
      ctx.drawImage(source, sx, sy, sw, sh, off, 0, w, h)
      ctx.globalAlpha = 1
      ctx.filter = 'none'
      ctx.globalCompositeOperation = 'source-over'
    }

    if (post.bloom > 0.01) {
      const bw = Math.max(2, Math.round(w / 4))
      const bh = Math.max(2, Math.round(h / 4))
      if (this.bloomCanvas.width !== bw || this.bloomCanvas.height !== bh) {
        this.bloomCanvas.width = bw
        this.bloomCanvas.height = bh
      }
      const bctx = this.bloomCanvas.getContext('2d')
      if (bctx) {
        bctx.setTransform(1, 0, 0, 1, 0, 0)
        bctx.clearRect(0, 0, bw, bh)
        bctx.filter = `blur(${2 + post.bloom * 10}px) brightness(1.35) saturate(1.2)`
        bctx.drawImage(source, sx, sy, sw, sh, 0, 0, bw, bh)
        bctx.filter = 'none'
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = Math.min(0.95, post.bloom * 1.25)
        ctx.drawImage(this.bloomCanvas, 0, 0, w, h)
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
      }
    }

    if (post.vignette > 0.005) {
      const gradient = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.22, w / 2, h / 2, Math.hypot(w, h) * 0.62)
      gradient.addColorStop(0, 'rgba(0,0,0,0)')
      gradient.addColorStop(0.72, `rgba(0,0,0,${post.vignette * 0.34})`)
      gradient.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, post.vignette * 1.15)})`)
      ctx.fillStyle = gradient
      ctx.fillRect(0, 0, w, h)
    }

    if (post.grain > 0.004 && this.grainPattern) {
      ctx.save()
      ctx.globalAlpha = Math.min(0.35, post.grain * 1.5)
      ctx.globalCompositeOperation = 'overlay'
      ctx.fillStyle = this.grainPattern
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }

    if (post.scanlines > 0.004 && this.scanPattern) {
      ctx.save()
      ctx.globalAlpha = Math.min(0.6, post.scanlines * 0.7)
      ctx.fillStyle = this.scanPattern
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }

    ctx.filter = 'none'
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }
}
