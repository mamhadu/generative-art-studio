import type { AudioLevels, AudioSettings } from './types'
import { BeatTracker } from './beat'

function zeroLevels(active: boolean): AudioLevels {
  return {
    level: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    gate: 0,
    active,
    bpm: 0,
    beatPhase: 0,
    beatPulse: 0,
    beatCount: 0,
    barCount: 0,
    tempoLocked: false,
  }
}

// Silence gate envelope coefficients (attack fast, release slow).
const GATE_ATTACK = 0.45
const GATE_RELEASE = 0.035
const GATE_THRESHOLD = 0.04
const GATE_RANGE = 0.18

function clockSeconds(): number {
  return (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000
}

export class AudioEngine {
  private context: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private micStream: MediaStream | null = null
  private displayStream: MediaStream | null = null
  private mediaSource: MediaStreamAudioSourceNode | null = null
  private fileSource: AudioBufferSourceNode | null = null
  private playbackGain: GainNode | null = null
  private recordDelay: DelayNode | null = null
  private recordDest: MediaStreamAudioDestinationNode | null = null
  private hasSource = false
  private session = 0
  /** Guards against concurrent startMic/startSystemAudio/startFile calls. */
  private starting = false
  private freq = new Uint8Array(0)
  private wave = new Uint8Array(0)
  private prevFreq = new Uint8Array(0)
  private smooth: AudioLevels = zeroLevels(false)
  /** Slow-release envelope of the RMS level, mapped to the silence gate. */
  private gateEnv = 0
  private beat = new BeatTracker()

  private ensureContext(): AudioContext {
    if (!this.context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.context = new Ctor()
    }
    if (this.context.state === 'suspended') void this.context.resume()
    return this.context
  }

  private buildAnalyser(context: AudioContext): AnalyserNode {
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    analyser.smoothingTimeConstant = 0.72
    analyser.minDecibels = -88
    analyser.maxDecibels = -18
    this.freq = new Uint8Array(analyser.frequencyBinCount)
    this.wave = new Uint8Array(analyser.fftSize)
    this.prevFreq = new Uint8Array(0)
    return analyser
  }

  private resetMeters(active: boolean): void {
    this.gateEnv = 0
    this.smooth = zeroLevels(active)
    this.prevFreq = new Uint8Array(0)
    this.beat.reset()
  }

  async startMic(): Promise<void> {
    if (this.starting) return
    this.starting = true
    try {
      this.stop()
      const token = this.session
      const context = this.ensureContext()
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      if (token !== this.session) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      this.micStream = stream
      const source = context.createMediaStreamSource(stream)
      const analyser = this.buildAnalyser(context)
      source.connect(analyser)
      this.mediaSource = source
      this.analyser = analyser
      this.hasSource = true
      this.resetMeters(true)
    } finally {
      this.starting = false
    }
  }

  /**
   * Capture system/tab audio via getDisplayMedia (Chrome/Chromium desktop).
   * The returned stream is kept alive; only its audio track is analysed and
   * it is never routed to the speakers.
   */
  async startSystemAudio(): Promise<void> {
    if (this.starting) return
    this.starting = true
    try {
      const mediaDevices = navigator.mediaDevices
      if (!mediaDevices || typeof mediaDevices.getDisplayMedia !== 'function') {
        throw new Error(
          'System audio capture is not supported in this browser. Use Chrome or Edge on desktop, or choose an audio file or microphone.',
        )
      }
      this.stop()
      const token = this.session
      const context = this.ensureContext()
      let stream: MediaStream
      try {
        stream = await mediaDevices.getDisplayMedia({ video: true, audio: true })
      } catch (error) {
        // Preserve the browser's cancellation / permission error for the caller.
        throw error
      }
      if (token !== this.session) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      const audioTracks = stream.getAudioTracks()
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((track) => track.stop())
        throw new Error('No audio was shared. Choose a tab/screen and enable "Share audio".')
      }
      this.displayStream = stream
      const audioStream = new MediaStream(audioTracks)
      const source = context.createMediaStreamSource(audioStream)
      const analyser = this.buildAnalyser(context)
      source.connect(analyser)
      this.mediaSource = source
      this.analyser = analyser
      this.hasSource = true
      this.resetMeters(true)
    } finally {
      this.starting = false
    }
  }

  async startFile(file: File, volume = 0.8): Promise<void> {
    this.stop()
    const token = this.session
    const context = this.ensureContext()
    const data = await file.arrayBuffer()
    if (token !== this.session) return
    const buffer = await context.decodeAudioData(data)
    if (token !== this.session) return
    const analyser = this.buildAnalyser(context)
    const source = context.createBufferSource()
    source.buffer = buffer
    source.loop = true
    const gain = context.createGain()
    gain.gain.value = Math.min(1, Math.max(0, volume))
    source.connect(gain)
    gain.connect(analyser)
    analyser.connect(context.destination)
    source.start()
    this.fileSource = source
    this.playbackGain = gain
    this.analyser = analyser
    this.hasSource = true
    this.resetMeters(true)
  }

  setVolume(volume: number): void {
    if (this.playbackGain) this.playbackGain.gain.value = Math.min(1, Math.max(0, volume))
  }

  /**
   * Audio-only stream for recording, tapped from the active analyser with an
   * optional delay (ms, clamped to 0..2000) for A/V sync. Returns null when
   * no source is active. Works regardless of audio modulation being enabled.
   */
  getRecordingStream(delayMs = 0): MediaStream | null {
    if (!this.analyser || !this.context || !this.hasSource) return null
    const delaySec = Math.min(2, Math.max(0, Number.isFinite(delayMs) ? delayMs : 0) / 1000)
    try {
      if (!this.recordDelay || !this.recordDest) {
        const delay = this.context.createDelay(2.05)
        delay.delayTime.value = delaySec
        const dest = this.context.createMediaStreamDestination()
        this.analyser.connect(delay)
        delay.connect(dest)
        this.recordDelay = delay
        this.recordDest = dest
      } else {
        this.recordDelay.delayTime.value = delaySec
      }
      return this.recordDest.stream
    } catch {
      return null
    }
  }

  private stopRecordTap(): void {
    const delay = this.recordDelay
    const dest = this.recordDest
    this.recordDelay = null
    this.recordDest = null
    if (this.analyser && delay) {
      try {
        this.analyser.disconnect(delay)
      } catch {
        /* already disconnected */
      }
    }
    try {
      delay?.disconnect()
    } catch {
      /* already disconnected */
    }
    dest?.stream.getTracks().forEach((track) => {
      try {
        track.stop()
      } catch {
        /* already stopped */
      }
    })
  }

  stop(): void {
    this.session += 1
    this.stopRecordTap()
    this.micStream?.getTracks().forEach((track) => track.stop())
    this.micStream = null
    this.displayStream?.getTracks().forEach((track) => track.stop())
    this.displayStream = null
    try {
      this.fileSource?.stop()
    } catch {
      /* already stopped */
    }
    this.fileSource = null
    this.playbackGain = null
    try {
      this.mediaSource?.disconnect()
    } catch {
      /* already disconnected */
    }
    this.mediaSource = null
    try {
      this.analyser?.disconnect()
    } catch {
      /* already disconnected */
    }
    this.analyser = null
    this.hasSource = false
    this.resetMeters(false)
  }

  dispose(): void {
    this.stop()
    if (this.context) {
      void this.context.close()
      this.context = null
    }
  }

  read(settings: AudioSettings): AudioLevels {
    if (!this.analyser || !settings.enabled) {
      this.gateEnv = 0
      this.prevFreq = new Uint8Array(0)
      this.beat.reset()
      this.smooth = zeroLevels(false)
      return this.smooth
    }
    const analyser = this.analyser
    analyser.getByteFrequencyData(this.freq)
    analyser.getByteTimeDomainData(this.wave)
    const bins = this.freq.length
    // Approximate bands for a 44.1–48 kHz context: bass ≲430 Hz, mids to ~4 kHz, treble above.
    const bassEnd = Math.max(2, Math.floor(bins * 0.02))
    const midEnd = Math.max(bassEnd + 1, Math.floor(bins * 0.2))
    const trebleEnd = Math.max(midEnd + 1, Math.floor(bins * 0.75))
    const avg = (from: number, to: number): number => {
      let sum = 0
      for (let i = from; i < to; i += 1) sum += this.freq[i]
      return sum / Math.max(1, to - from) / 255
    }
    const bass = avg(0, bassEnd)
    const mid = avg(bassEnd, midEnd)
    const treble = avg(midEnd, trebleEnd)

    // Positive spectral flux against the previous frame feeds the onset
    // detector with a transient measure (helps hi-hats/snares register).
    let spectralFlux = 0
    if (this.prevFreq.length === bins) {
      let positive = 0
      for (let i = 0; i < bins; i += 1) {
        const diff = this.freq[i] - this.prevFreq[i]
        if (diff > 0) positive += diff
      }
      spectralFlux = Math.min(1, (positive / Math.max(1, bins) / 255) * 3)
      this.prevFreq.set(this.freq)
    } else {
      this.prevFreq = new Uint8Array(this.freq)
    }

    let sum = 0
    for (let i = 0; i < this.wave.length; i += 1) {
      const v = (this.wave[i] - 128) / 128
      sum += v * v
    }
    const rms = Math.sqrt(sum / Math.max(1, this.wave.length))
    const gain = settings.gain
    const level = Math.min(1, rms * 2.4 * gain)
    const target = {
      level: Math.min(1, level),
      bass: Math.min(1, bass * 1.8 * gain),
      mid: Math.min(1, mid * 2.1 * gain),
      treble: Math.min(1, treble * 2.6 * gain),
      active: true,
    }
    const k = 0.28
    // Silence gate envelope: attacks with the music (so hits appear instantly)
    // but releases slowly, so quiet passages and gaps between beats stay lit
    // while true silence (level ~0) fades the screen to black over ~1s.
    this.gateEnv += (target.level - this.gateEnv) * (target.level > this.gateEnv ? GATE_ATTACK : GATE_RELEASE)
    const g = Math.min(1, Math.max(0, (this.gateEnv - GATE_THRESHOLD) / GATE_RANGE))
    const gate = g * g * (3 - 2 * g)
    const beatInfo = this.beat.update(
      clockSeconds(),
      { level: target.level, bass: target.bass, energy: spectralFlux },
      { active: true, manualBpm: settings.manualBpm, latencyMs: settings.latencyMs },
    )
    this.smooth = {
      level: this.smooth.level + (target.level - this.smooth.level) * k,
      bass: this.smooth.bass + (target.bass - this.smooth.bass) * k,
      mid: this.smooth.mid + (target.mid - this.smooth.mid) * k,
      treble: this.smooth.treble + (target.treble - this.smooth.treble) * k,
      gate,
      active: true,
      bpm: beatInfo.bpm,
      beatPhase: beatInfo.beatPhase,
      beatPulse: beatInfo.beatPulse,
      beatCount: beatInfo.beatCount,
      barCount: beatInfo.barCount,
      tempoLocked: beatInfo.tempoLocked,
    }
    return this.smooth
  }
}
