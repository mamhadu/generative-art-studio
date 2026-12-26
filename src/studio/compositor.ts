import type { AudioLevels, PostParams } from './types'

// Audio-reactive post FX tuning. Audio only boosts beyond these when post FX
// sliders are non-zero; the zero-floor terms keep bass/treble visible even
// when the manual sliders sit at 0.
const AUDIO_BLOOM_BASS_BOOST = 0.35
const AUDIO_BLOOM_ZERO_BOOST = 0.25
const AUDIO_BLOOM_MAX = 1.75
const AUDIO_CHROMATIC_TREBLE_BOOST = 0.22
const AUDIO_CHROMATIC_ZERO_BOOST = 0.08
const AUDIO_CHROMATIC_MAX = 1

type CropRect = { sx: number; sy: number; sw: number; sh: number }

const clamp01 = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0)

/** Composites any engine surface into the visible/capture canvas with shared post FX. */
export class Compositor {
  private bloomCanvas = document.createElement('canvas')
  private grainCanvas = document.createElement('canvas')
  private scanCanvas = document.createElement('canvas')
  private grainPattern: CanvasPattern | null = null
  private scanPattern: CanvasPattern | null = null
  /** Lazily allocated scratch surface used only while A/B crossfading. */
  private crossCanvas: HTMLCanvasElement | null = null
  /** Cached CSS filter string; invalidated when post params change. */
  private filterCache: string | null = null
  private filterCachePost: PostParams | null = null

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

  /** Center-crop rect that fits a source surface to the target aspect without stretching. */
  private cropRect(source: HTMLCanvasElement, w: number, h: number): CropRect {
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
    return { sx, sy, sw, sh }
  }

  /** Builds the brightness/contrast filter string, cached per post-params set. */
  private baseFilter(post: PostParams): string {
    if (
      this.filterCache &&
      this.filterCachePost &&
      Math.abs(this.filterCachePost.bloom - post.bloom) < 0.001 &&
      Math.abs(this.filterCachePost.chromatic - post.chromatic) < 0.001 &&
      Math.abs(this.filterCachePost.brightness - post.brightness) < 0.001 &&
      Math.abs(this.filterCachePost.contrast - post.contrast) < 0.001
    ) {
      return this.filterCache
    }
    const filters: string[] = []
    if (Math.abs((post.brightness ?? 1) - 1) > 0.001) filters.push(`brightness(${post.brightness})`)
    if (Math.abs((post.contrast ?? 1) - 1) > 0.001) filters.push(`contrast(${post.contrast})`)
    this.filterCachePost = { ...post }
    this.filterCache = filters.join(' ')
    return this.filterCache
  }

  /** Clear destination state, paint black, and configure smoothing for the frame. */
  private prepareDestination(ctx: CanvasRenderingContext2D, w: number, h: number, pixelated: boolean): void {
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = 1
    ctx.filter = 'none'
    ctx.fillStyle = '#000'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingEnabled = !pixelated
    ctx.imageSmoothingQuality = 'high'
  }

  /** Draw one source (already center-cropped) onto ctx at the current alpha/filter state. */
  private drawCropped(
    ctx: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    crop: CropRect,
    w: number,
    h: number,
    alpha = 1,
  ): void {
    ctx.globalAlpha = alpha
    ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, w, h)
  }

  /**
   * Apply base draw + chromatic split + bloom + vignette + grain + scanlines.
   * `base`/`crop` describe the image that chromatic and bloom layers sample.
   */
  private renderWithPost(
    ctx: CanvasRenderingContext2D,
    base: HTMLCanvasElement,
    crop: CropRect,
    w: number,
    h: number,
    post: PostParams,
    audio: AudioLevels | null,
  ): void {
    const audioActive = audio != null && audio.active === true
    const bass = audio && audio.active ? clamp01(audio.bass) : 0
    const treble = audio && audio.active ? clamp01(audio.treble) : 0

    const effectiveBloom = audioActive
      ? Math.min(
          AUDIO_BLOOM_MAX,
          post.bloom + bass * (AUDIO_BLOOM_BASS_BOOST + (post.bloom <= 0.01 ? AUDIO_BLOOM_ZERO_BOOST : 0)),
        )
      : post.bloom
    const effectiveChromatic = audioActive
      ? Math.min(
          AUDIO_CHROMATIC_MAX,
          post.chromatic +
            treble * (AUDIO_CHROMATIC_TREBLE_BOOST + (post.chromatic <= 0.01 ? AUDIO_CHROMATIC_ZERO_BOOST : 0)),
        )
      : post.chromatic

    const filters = this.baseFilter(post)

    ctx.globalCompositeOperation = 'source-over'
    this.drawCropped(ctx, base, crop, w, h, 1)

    if (effectiveChromatic > 0.01) {
      const off = 1.5 + effectiveChromatic * 10
      ctx.globalCompositeOperation = 'screen'
      ctx.globalAlpha = Math.min(0.6, effectiveChromatic * 0.55)
      ctx.filter = `${filters} hue-rotate(80deg) saturate(2.4)`.trim()
      ctx.drawImage(base, crop.sx, crop.sy, crop.sw, crop.sh, -off, 0, w, h)
      ctx.filter = `${filters} hue-rotate(-70deg) saturate(2.4)`.trim()
      ctx.drawImage(base, crop.sx, crop.sy, crop.sw, crop.sh, off, 0, w, h)
      ctx.globalAlpha = 1
      ctx.filter = 'none'
      ctx.globalCompositeOperation = 'source-over'
    }

    if (effectiveBloom > 0.01) {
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
        bctx.filter = `blur(${2 + effectiveBloom * 10}px) brightness(1.35) saturate(1.2)`
        bctx.drawImage(base, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, bw, bh)
        bctx.filter = 'none'
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = Math.min(0.95, effectiveBloom * 1.25)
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

  private drawSingle(
    ctx: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    width: number,
    height: number,
    post: PostParams,
    pixelated: boolean,
    audio: AudioLevels | null,
  ): void {
    const w = Math.max(2, Math.round(width))
    const h = Math.max(2, Math.round(height))
    this.prepareDestination(ctx, w, h, pixelated)
    this.renderWithPost(ctx, source, this.cropRect(source, w, h), w, h, post, audio)
  }

  draw(
    ctx: CanvasRenderingContext2D,
    source: HTMLCanvasElement,
    width: number,
    height: number,
    post: PostParams,
    pixelated = false,
    audio: AudioLevels | null = null,
  ): void {
    this.drawSingle(ctx, source, width, height, post, pixelated, audio)
  }

  /**
   * Cross-dissolve deck A → deck B (`mix` 0..1, smoothstep eased) with the same
   * center-crop fill and post FX pipeline as `draw`.
   */
  drawCrossfade(
    ctx: CanvasRenderingContext2D,
    sourceA: HTMLCanvasElement,
    sourceB: HTMLCanvasElement,
    mix: number,
    width: number,
    height: number,
    post: PostParams,
    pixelated = false,
    audio: AudioLevels | null = null,
  ): void {
    const t = clamp01(mix)
    if (t <= 0) {
      this.drawSingle(ctx, sourceA, width, height, post, pixelated, audio)
      return
    }
    if (t >= 1) {
      this.drawSingle(ctx, sourceB, width, height, post, pixelated, audio)
      return
    }

    const w = Math.max(2, Math.round(width))
    const h = Math.max(2, Math.round(height))
    const eased = t * t * (3 - 2 * t)

    if (!this.crossCanvas) this.crossCanvas = document.createElement('canvas')
    const cross = this.crossCanvas
    if (cross.width !== w || cross.height !== h) {
      cross.width = w
      cross.height = h
    }
    const cctx = cross.getContext('2d')
    if (!cctx) {
      this.drawSingle(ctx, sourceA, width, height, post, pixelated, audio)
      return
    }

    this.prepareDestination(cctx, w, h, pixelated)
    this.drawCropped(cctx, sourceA, this.cropRect(sourceA, w, h), w, h, 1)
    cctx.imageSmoothingEnabled = !pixelated
    cctx.imageSmoothingQuality = 'high'
    this.drawCropped(cctx, sourceB, this.cropRect(sourceB, w, h), w, h, eased)
    cctx.globalAlpha = 1

    this.prepareDestination(ctx, w, h, pixelated)
    this.renderWithPost(ctx, cross, { sx: 0, sy: 0, sw: w, sh: h }, w, h, post, audio)
  }
}
