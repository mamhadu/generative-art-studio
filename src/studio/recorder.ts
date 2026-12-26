import type { RecordingSettings } from './types'

/**
 * MIME candidates in preference order for a given capture size.
 *
 * MP4 (H.264) is only ever used when the browser natively reports it as
 * supported by MediaRecorder. Some browsers (notably Firefox on Linux) have
 * no MP4 encoder at all — asking them for one throws
 * "no supported media source / format and mime type" errors, so those
 * browsers simply fall through to the WebM candidates below.
 */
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

/** Best MediaRecorder MIME type this browser natively supports, or '' if none. */
export function bestMime(width = 1920, height = 1080): string {
  if (typeof MediaRecorder === 'undefined') return ''
  return mimeCandidates(width, height).find((mime) => MediaRecorder.isTypeSupported(mime)) ?? ''
}

function bitrateFor(width: number, height: number, fps: number): number {
  return Math.round(Math.min(40_000_000, Math.max(4_000_000, width * height * fps * 0.12)))
}

const AUDIO_BITRATE = 128_000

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

type CaptureStream = {
  stream: MediaStream
  canvasTrack: CanvasCaptureMediaStreamTrack | null
}

type AttemptStream = {
  stream: MediaStream
  canvasTrack: CanvasCaptureMediaStreamTrack | null
  /** Tracks created for this attempt (capture + cloned audio); safe to stop. */
  ownedTracks: MediaStreamTrack[]
  hasAudio: boolean
}

export class CanvasRecorder {
  private recorder: MediaRecorder | null = null
  private stream: MediaStream | null = null
  private ownedTracks: MediaStreamTrack[] = []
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
    audioStream?: MediaStream | null,
  ): void {
    this.discard()
    // Only assign dimensions when needed: assigning canvas.width/height clears the
    // bitmap even when the values are unchanged, which would drop the seed frame.
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height

    this.width = width
    this.height = height
    this.fps = settings.fps
    this.onDone = onDone
    this.startMediaRecorder(canvas, settings, audioStream ?? null)
  }

  /**
   * Capture stream for the canvas. Prefer manual frame requests:
   * captureStream(0) lets us request frames at the chosen fps instead of
   * sampling whatever the display refresh happens to do. Browsers without
   * requestFrame() fall back to the timed captureStream(fps).
   */
  private createCaptureStream(canvas: HTMLCanvasElement, fps: number): CaptureStream {
    try {
      const manualStream = canvas.captureStream(0)
      const track = manualStream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack | undefined
      if (track && typeof track.requestFrame === 'function') {
        return { stream: manualStream, canvasTrack: track }
      }
      manualStream.getTracks().forEach((t) => t.stop())
    } catch {
      // Fall through to the timed variant.
    }
    return { stream: canvas.captureStream(fps), canvasTrack: null }
  }

  /**
   * Combine the canvas capture video with fresh clones of the supplied audio
   * tracks. The caller's original audio stream is never stopped by cleanup.
   */
  private buildAttemptStream(
    canvas: HTMLCanvasElement,
    fps: number,
    audioTracks: MediaStreamTrack[],
  ): AttemptStream {
    const { stream: canvasStream, canvasTrack } = this.createCaptureStream(canvas, fps)
    const ownedTracks: MediaStreamTrack[] = []
    const combined = new MediaStream()
    for (const track of canvasStream.getTracks()) {
      ownedTracks.push(track)
      combined.addTrack(track)
    }

    let hasAudio = false
    for (const track of audioTracks) {
      let clone: MediaStreamTrack | null = null
      if (typeof track.clone === 'function') {
        try {
          clone = track.clone()
        } catch {
          clone = null
        }
      }
      if (clone) {
        ownedTracks.push(clone)
        combined.addTrack(clone)
      } else {
        // No clone support: share the caller's track and never stop it.
        combined.addTrack(track)
      }
      hasAudio = true
    }

    return { stream: combined, canvasTrack, ownedTracks, hasAudio }
  }

  private startMediaRecorder(
    canvas: HTMLCanvasElement,
    settings: RecordingSettings,
    audioStream: MediaStream | null,
  ): void {
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      throw new Error('Video recording is not supported in this browser.')
    }
    const { width, height } = this
    const sourceAudioTracks = audioStream ? audioStream.getAudioTracks() : []

    // Try each natively supported MIME type in preference order (MP4 first,
    // WebM fallback). A browser may report a type as supported yet still
    // reject it in the constructor (or at start()), so construction/start is
    // part of the try and we simply move on to the next candidate. If nothing
    // is reported supported, one last attempt with no mimeType lets the
    // browser pick its own default.
    const candidates = mimeCandidates(width, height).filter((mime) => MediaRecorder.isTypeSupported(mime))
    candidates.push('')

    let lastError: unknown = null
    for (const mime of candidates) {
      const attempt = this.buildAttemptStream(canvas, settings.fps, sourceAudioTracks)
      try {
        const options: MediaRecorderOptions = { videoBitsPerSecond: bitrateFor(width, height, settings.fps) }
        if (attempt.hasAudio) options.audioBitsPerSecond = AUDIO_BITRATE
        if (mime) options.mimeType = mime
        const recorder = new MediaRecorder(attempt.stream, options)
        this.attachRecorder(
          recorder,
          attempt.stream,
          attempt.canvasTrack,
          attempt.ownedTracks,
          mime || recorder.mimeType,
        )
        recorder.start(250)
        this.startFrameRequests(attempt.canvasTrack, settings.fps)
        return
      } catch (error) {
        // Unsupported format/mime type in this browser — stop only the tracks
        // created for this attempt and try the next candidate (eventually WebM).
        lastError = error
        attempt.ownedTracks.forEach((track) => {
          try {
            track.stop()
          } catch {
            /* already stopped */
          }
        })
        this.recorder = null
        this.stream = null
        this.ownedTracks = []
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Video recording is not supported in this browser.')
  }

  private attachRecorder(
    recorder: MediaRecorder,
    stream: MediaStream,
    canvasTrack: CanvasCaptureMediaStreamTrack | null,
    ownedTracks: MediaStreamTrack[],
    requestedMime: string,
  ): void {
    this.recorder = recorder
    this.stream = stream
    this.ownedTracks = ownedTracks
    this.chunks = []
    this.startedAt = performance.now()
    // recorder.mimeType is the actually-selected container/codec — trust it
    // over the request so the saved extension always matches the bytes.
    this.mime = recorder.mimeType || requestedMime || 'video/webm'
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) this.chunks.push(event.data)
    }
    recorder.onerror = (event) => {
      console.error('MediaRecorder error:', event)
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
      const done = this.onDone
      this.onDone = null
      done?.(result)
    }
  }

  private startFrameRequests(canvasTrack: CanvasCaptureMediaStreamTrack | null, fps: number): void {
    if (!canvasTrack) return
    const requestFrame = () => {
      try {
        canvasTrack.requestFrame()
      } catch {
        // The track may already be stopping; the recorder's onstop cleans up.
      }
    }
    requestFrame()
    this.frameTimer = window.setInterval(requestFrame, Math.max(1, 1000 / fps))
  }

  stop(): void {
    if (this.frameTimer !== null) {
      window.clearInterval(this.frameTimer)
      this.frameTimer = null
    }
    if (this.recorder && this.recorder.state !== 'inactive') {
      this.recorder.stop()
    }
  }

  private stopOwnedTracks(): void {
    for (const track of this.ownedTracks) {
      try {
        track.stop()
      } catch {
        /* already stopped */
      }
    }
    this.ownedTracks = []
  }

  private discard(): void {
    if (this.frameTimer !== null) {
      window.clearInterval(this.frameTimer)
      this.frameTimer = null
    }
    this.stopOwnedTracks()
    this.stream = null
    this.recorder = null
    this.chunks = []
  }

  private stopStream(): void {
    if (this.frameTimer !== null) {
      window.clearInterval(this.frameTimer)
      this.frameTimer = null
    }
    this.stopOwnedTracks()
    this.stream = null
  }

  dispose(): void {
    this.stop()
    this.discard()
  }
}
