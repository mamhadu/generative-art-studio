import { ArrayBufferTarget, Muxer } from 'mp4-muxer'
import type { RecordingSettings } from './types'

function mimeCandidates(width: number, height: number): string[] {
  const largeFrame = width * height > 1920 * 1080
  return [
    ...(largeFrame
      ? [
          'video/mp4;codecs=avc1.640033',
          'video/mp4;codecs=avc1.64002a',
          'video/mp4;codecs=avc1.640028',
        ]
      : ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1.4D401E']),
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ]
}

export function bestMime(width = 1920, height = 1080): string {
  if (typeof MediaRecorder === 'undefined') return ''
  return mimeCandidates(width, height).find((mime) => MediaRecorder.isTypeSupported(mime)) ?? ''
}

function avcCodecCandidates(width: number, height: number): string[] {
  const largeFrame = width * height > 1920 * 1080
  return largeFrame
    ? ['avc1.640033', 'avc1.64002a', 'avc1.640028']
    : ['avc1.640028', 'avc1.64002a', 'avc1.42002a', 'avc1.4d402a']
}

function bitrateFor(width: number, height: number, fps: number): number {
  return Math.round(Math.min(40_000_000, Math.max(4_000_000, width * height * fps * 0.12)))
}

/**
 * Whether this browser can encode H.264 through WebCodecs. Used for the capture
 * panel label and as an MP4 fallback when MediaRecorder has no MP4 encoder
 * (for example some Firefox/Linux builds, which otherwise only produce WebM).
 */
export async function supportsWebCodecsMp4(width = 1920, height = 1080, fps = 30): Promise<boolean> {
  if (typeof VideoEncoder === 'undefined') return false
  for (const codec of avcCodecCandidates(width, height)) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: bitrateFor(width, height, fps),
        framerate: fps,
        latencyMode: 'quality',
      })
      if (support.supported) return true
    } catch {
      // Try the next candidate.
    }
  }
  return false
}

export function extensionFor(mime: string): string {
  return mime.includes('mp4') ? 'mp4' : 'webm'
}

export type RecordResult = {
  blob: Blob
  url: string
  mime: string
  width: number
  height: number
  fps: number
  seconds: number
  filename: string
}

export class CanvasRecorder {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private canvasTrack: CanvasCaptureMediaStreamTrack | null = null
  private frameTimer: number | null = null
  private chunks: Blob[] = []
  private startedAt = 0
  private width = 0
  private height = 0
  private fps = 30
  private mime = ''
  private onDone: ((result: RecordResult) => void) | null = null

  // WebCodecs MP4 path
  private encoder: VideoEncoder | null = null
  private muxer: Muxer<ArrayBufferTarget> | null = null
  private webCodecs = false
  private stopping = false
  private encodeError: unknown = null

  get active(): boolean {
    if (this.webCodecs) {
      // Do not gate on encoder.state: a fatal encode error moves the encoder to
      // 'closed', and treating that as inactive would leave the UI stuck in REC
      // because stop() (which finalizes whatever was encoded) would never run.
      return !!this.encoder && !this.stopping
    }
    return !!this.recorder && this.recorder.state === 'recording'
  }

  async start(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    settings: RecordingSettings,
    onDone: (result: RecordResult) => void,
  ): Promise<void> {
    this.discardMediaRecorder()
    this.discardWebCodecs()
    // Only assign dimensions when needed: assigning canvas.width/height clears the
    // bitmap even when the values are unchanged, which would drop the seed frame.
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height

    this.width = width
    this.height = height
    this.fps = settings.fps
    this.mime = ''
    this.onDone = onDone

    // MediaRecorder MP4 is preferred where the browser offers it. Where it does
    // not (which otherwise leaves only WebM), encode H.264 with WebCodecs and
    // mux a real MP4 in the page instead.
    const mediaRecorderMime = bestMime(width, height)
    if (!mediaRecorderMime.includes('mp4')) {
      if (await this.tryStartWebCodecs(canvas, settings)) return
    }
    this.startMediaRecorder(canvas, settings, mediaRecorderMime)
  }

  private startMediaRecorder(
    canvas: HTMLCanvasElement,
    settings: RecordingSettings,
    mediaRecorderMime: string,
  ): void {
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      throw new Error('Canvas video recording is not supported in this browser.')
    }
    const { width, height } = this

    // Prefer manual frame requests: captureStream(0) lets us request frames at the
    // chosen fps instead of sampling whatever the display refresh happens to do.
    // Browsers without requestFrame() fall back to the timed captureStream(fps).
    let stream: MediaStream | null = null
    let canvasTrack: CanvasCaptureMediaStreamTrack | null = null
    try {
      const manualStream = canvas.captureStream(0)
      const track = manualStream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined
      if (track && typeof track.requestFrame === 'function') {
        stream = manualStream
        canvasTrack = track
      } else {
        manualStream.getTracks().forEach((t) => t.stop())
      }
    } catch {
      canvasTrack = null
    }
    stream ??= canvas.captureStream(settings.fps)

    const options: MediaRecorderOptions = {}
    if (mediaRecorderMime) options.mimeType = mediaRecorderMime
    options.videoBitsPerSecond = bitrateFor(width, height, settings.fps)
    const recorder = new MediaRecorder(stream, options)
    this.recorder = recorder
    this.stream = stream
    this.canvasTrack = canvasTrack
    this.chunks = []
    this.startedAt = performance.now()
    this.mime = recorder.mimeType || mediaRecorderMime || 'video/webm'
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) this.chunks.push(event.data)
    }
    recorder.onstop = () => {
      const seconds = (performance.now() - this.startedAt) / 1000
      const blob = new Blob(this.chunks, { type: this.mime })
      const url = URL.createObjectURL(blob)
      const filename = `generative-art-${Date.now()}.${extensionFor(this.mime)}`
      const result: RecordResult = {
        blob,
        url,
        mime: this.mime,
        width: this.width,
        height: this.height,
        fps: this.fps,
        seconds,
        filename,
      }
      this.chunks = []
      this.recorder = null
      this.stopStream()
      this.onDone?.(result)
      this.onDone = null
    }
    recorder.start(250)
    if (canvasTrack) {
      const track = canvasTrack
      const requestFrame = () => {
        try {
          track.requestFrame()
        } catch {
          // The track may already be stopping; the recorder's onstop cleans up.
        }
      }
      requestFrame()
      this.frameTimer = window.setInterval(requestFrame, Math.max(1, 1000 / settings.fps))
    }
  }

  private async tryStartWebCodecs(canvas: HTMLCanvasElement, settings: RecordingSettings): Promise<boolean> {
    if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return false
    const { width, height } = this
    const bitrate = bitrateFor(width, height, settings.fps)

    let chosen: VideoEncoderConfig | null = null
    for (const codec of avcCodecCandidates(width, height)) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate: settings.fps,
        latencyMode: 'quality',
      }
      try {
        const support = await VideoEncoder.isConfigSupported(config)
        if (support.supported) {
          chosen = config
          break
        }
      } catch {
        // Try the next candidate.
      }
    }
    if (!chosen) return false

    const target = new ArrayBufferTarget()
    const muxer = new Muxer<ArrayBufferTarget>({
      target,
      video: { codec: 'avc', width, height, frameRate: settings.fps },
      fastStart: 'in-memory',
      firstTimestampBehavior: 'strict',
    })

    let encoder: VideoEncoder
    try {
      encoder = new VideoEncoder({
        output: (chunk, meta) => {
          try {
            muxer.addVideoChunk(chunk, meta)
          } catch (error) {
            this.encodeError ??= error
          }
        },
        error: (error) => {
          this.encodeError ??= error
        },
      })
      encoder.configure(chosen)
    } catch {
      return false
    }

    this.encoder = encoder
    this.muxer = muxer
    this.webCodecs = true
    this.stopping = false
    this.encodeError = null
    this.mime = 'video/mp4'
    this.startedAt = performance.now()

    const fps = settings.fps
    const frameDurationUs = Math.round(1_000_000 / fps)
    const captureFrame = () => {
      if (!this.encoder || this.stopping) return
      // Slow encoders drop frames rather than falling behind indefinitely.
      if (this.encoder.encodeQueueSize > 5) return
      const elapsedUs = (performance.now() - this.startedAt) * 1000
      const frameIndex = Math.round(elapsedUs / frameDurationUs)
      const timestamp = frameIndex * frameDurationUs
      let frame: VideoFrame
      try {
        frame = new VideoFrame(canvas, { timestamp, duration: frameDurationUs })
      } catch {
        return
      }
      try {
        encoder.encode(frame, { keyFrame: frameIndex % fps === 0 })
      } catch (error) {
        this.encodeError ??= error
      } finally {
        frame.close()
      }
    }
    captureFrame()
    this.frameTimer = window.setInterval(captureFrame, Math.max(1, 1000 / fps))
    return true
  }

  stop(): void {
    if (this.webCodecs && this.encoder) {
      if (this.stopping) return
      this.stopping = true
      if (this.frameTimer !== null) {
        window.clearInterval(this.frameTimer)
        this.frameTimer = null
      }
      const encoder = this.encoder
      const muxer = this.muxer
      void (async () => {
        try {
          // Some engines never resolve flush() after an error or with an empty
          // queue; never let finalization hang on it.
          await Promise.race([
            encoder.flush().catch(() => undefined),
            new Promise<void>((resolve) => window.setTimeout(resolve, 3000)),
          ])
        } catch {
          // Finalize whatever was encoded.
        }
        try {
          encoder.close()
        } catch {
          // Already closed.
        }
        let blob: Blob | null = null
        if (muxer) {
          try {
            muxer.finalize()
            blob = new Blob([muxer.target.buffer], { type: 'video/mp4' })
          } catch (error) {
            this.encodeError ??= error
          }
        }
        this.encoder = null
        this.muxer = null
        this.webCodecs = false
        if (this.encodeError) console.error('Video encoding error:', this.encodeError)
        const seconds = (performance.now() - this.startedAt) / 1000
        const finalBlob = blob ?? new Blob([], { type: 'video/mp4' })
        const result: RecordResult = {
          blob: finalBlob,
          url: URL.createObjectURL(finalBlob),
          mime: 'video/mp4',
          width: this.width,
          height: this.height,
          fps: this.fps,
          seconds,
          filename: `generative-art-${Date.now()}.mp4`,
        }
        const done = this.onDone
        this.onDone = null
        done?.(result)
      })()
      return
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop()
    }
  }

  private discardMediaRecorder(): void {
    if (this.frameTimer !== null && !this.webCodecs) {
      window.clearInterval(this.frameTimer)
      this.frameTimer = null
    }
    this.canvasTrack = null
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    this.recorder = null
  }

  private discardWebCodecs(): void {
    if (this.frameTimer !== null && this.webCodecs) {
      window.clearInterval(this.frameTimer)
      this.frameTimer = null
    }
    if (this.encoder) {
      try {
        this.encoder.close()
      } catch {
        // Already closed.
      }
    }
    this.encoder = null
    this.muxer = null
    this.webCodecs = false
    this.stopping = false
  }

  private stopStream(): void {
    if (this.frameTimer !== null) {
      window.clearInterval(this.frameTimer)
      this.frameTimer = null
    }
    this.canvasTrack = null
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
  }

  dispose(): void {
    const wasWebCodecs = this.webCodecs
    this.stop()
    this.discardMediaRecorder()
    // A stopping WebCodecs encoder finalizes asynchronously; closing it here
    // would discard the queued frames, so let stop() own the cleanup.
    if (!wasWebCodecs) this.discardWebCodecs()
  }
}
