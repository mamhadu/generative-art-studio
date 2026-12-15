import type { AudioLevels, AudioSettings } from './types'

export class AudioEngine {
  private context: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private micStream: MediaStream | null = null
  private fileSource: AudioBufferSourceNode | null = null
  private playbackGain: GainNode | null = null
  private freq = new Uint8Array(0)
  private wave = new Uint8Array(0)
  private smooth: AudioLevels = { level: 0, bass: 0, mid: 0, treble: 0, gate: 0, active: false }
  /** Slow-release envelope of the RMS level, mapped to the silence gate. */
  private gateEnv = 0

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
    return analyser
  }

  async startMic(): Promise<void> {
    this.stop()
    const context = this.ensureContext()
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    })
    this.micStream = stream
    const source = context.createMediaStreamSource(stream)
    const analyser = this.buildAnalyser(context)
    source.connect(analyser)
    this.analyser = analyser
  }

  async startFile(file: File, volume = 0.8): Promise<void> {
    this.stop()
    const context = this.ensureContext()
    const data = await file.arrayBuffer()
    const buffer = await context.decodeAudioData(data)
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
    this.gateEnv = 0
    this.smooth = { level: 0, bass: 0, mid: 0, treble: 0, gate: 0, active: true }
  }

  setVolume(volume: number): void {
    if (this.playbackGain) this.playbackGain.gain.value = Math.min(1, Math.max(0, volume))
  }

  stop(): void {
    this.micStream?.getTracks().forEach((track) => track.stop())
    this.micStream = null
    try {
      this.fileSource?.stop()
    } catch {
      /* already stopped */
    }
    this.fileSource = null
    this.analyser?.disconnect()
    this.analyser = null
    this.gateEnv = 0
    this.smooth = { level: 0, bass: 0, mid: 0, treble: 0, gate: 0, active: false }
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
      this.smooth = { level: 0, bass: 0, mid: 0, treble: 0, gate: 0, active: false }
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
    this.gateEnv += (target.level - this.gateEnv) * (target.level > this.gateEnv ? 0.45 : 0.035)
    const g = Math.min(1, Math.max(0, (this.gateEnv - 0.04) / 0.18))
    const gate = g * g * (3 - 2 * g)
    this.smooth = {
      level: this.smooth.level + (target.level - this.smooth.level) * k,
      bass: this.smooth.bass + (target.bass - this.smooth.bass) * k,
      mid: this.smooth.mid + (target.mid - this.smooth.mid) * k,
      treble: this.smooth.treble + (target.treble - this.smooth.treble) * k,
      gate,
      active: true,
    }
    return this.smooth
  }
}
