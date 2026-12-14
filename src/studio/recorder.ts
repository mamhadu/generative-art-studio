import type { RecordingSettings } from './types'

const CANDIDATES = [
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E',
  'video/mp4',
]

export function bestMime(): string {
  if (typeof MediaRecorder === 'undefined') return ''
  return CANDIDATES.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? ''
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
    canvas.width = width
    canvas.height = height
    const stream = canvas.captureStream(settings.fps)
    const mime = settings.mime || bestMime()
    const options: MediaRecorderOptions = {}
    if (mime) options.mimeType = mime
    const bitrate = Math.round(Math.min(40_000_000, Math.max(4_000_000, width * height * settings.fps * 0.12)))
    options.videoBitsPerSecond = bitrate
    const recorder = new MediaRecorder(stream, options)
    this.recorder = recorder
    this.stream = stream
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
    recorder.start(1000)
  }

  stop(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop()
    }
  }

  private stopStream(): void {
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
  }

  dispose(): void {
    this.stop()
    this.stopStream()
  }
}
