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

  get active(): boolean {
    return !!this.recorder && this.recorder.state === 'recording'
  }

  start(
    canvas: HTMLCanvasElement,
    width: number,
    height: number,
    settings: RecordingSettings,
    onDone: (result: RecordResult) => void,
  ): void {
    if (typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      throw new Error('Canvas video recording is not supported in this browser.')
    }
    this.stopStream()
    // Only assign dimensions when needed: assigning canvas.width/height clears the
    // bitmap even when the values are unchanged, which would drop the seed frame.
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height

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

    const mime = settings.mime || bestMime(width, height)
    const options: MediaRecorderOptions = {}
    if (mime) options.mimeType = mime
    const bitrate = Math.round(Math.min(40_000_000, Math.max(4_000_000, width * height * settings.fps * 0.12)))
    options.videoBitsPerSecond = bitrate
    const recorder = new MediaRecorder(stream, options)
    this.recorder = recorder
    this.stream = stream
    this.canvasTrack = canvasTrack
    this.chunks = []
    this.startedAt = performance.now()
    this.width = width
    this.height = height
    this.fps = settings.fps
    this.mime = recorder.mimeType || mime || 'video/webm'
    this.onDone = onDone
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

  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop()
    }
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
    this.stop()
    this.stopStream()
  }
}
