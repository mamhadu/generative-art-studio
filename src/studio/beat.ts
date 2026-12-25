/**
 * Dependency-free beat/tempo tracking helpers.
 *
 * `BeatTracker` consumes frame-level audio levels (plus an optional transient
 * energy measure) and estimates a tempo in 60–200 BPM from detected onsets.
 * `TapTempo` / `tapBpm` provide manual tap-tempo estimation.
 */

export type BeatInfo = {
  bpm: number
  beatPhase: number
  beatPulse: number
  beatCount: number
  barCount: number
  tempoLocked: boolean
}

export type BeatSignal = {
  level: number
  bass: number
  energy: number
}

export type BeatOptions = {
  active: boolean
  manualBpm: number
  latencyMs: number
}

const AUTO_MIN_BPM = 60
const AUTO_MAX_BPM = 200
const MANUAL_MIN_BPM = 30
const MANUAL_MAX_BPM = 240

const MIN_IOI = 0.12
const MAX_IOI = 2.5
const ONSET_WINDOW = 7
const REFRACTORY_SEC = 0.12

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function frac(value: number): number {
  return value - Math.floor(value)
}

function roundHalf(value: number): number {
  return Math.round(value * 2) / 2
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback
}

export function emptyBeatInfo(): BeatInfo {
  return {
    bpm: 0,
    beatPhase: 0,
    beatPulse: 0,
    beatCount: 0,
    barCount: 0,
    tempoLocked: false,
  }
}

type Onset = {
  t: number
  strength: number
}

type Interval = {
  /** End time of the interval (the newer onset). */
  t: number
  dt: number
}

/** Ratio of interval to candidate beat period, with relative match weight. */
const HARMONIC_RATIOS: readonly [number, number][] = [
  [1, 1],
  [2, 0.55],
  [0.5, 0.45],
  [3, 0.32],
  [4, 0.2],
]

export class BeatTracker {
  private prevTime = 0
  private hasPrev = false
  private prevLevel = 0
  private prevBass = 0
  private slowFlux = 0
  private fastEnv = 0
  private lastOnsetTime = -Infinity
  private onsets: Onset[] = []
  private iois: Interval[] = []

  private locked = false
  private manual = false
  private bpm = 0
  private period = 0
  /** Audio-timeline time of a predicted beat (output phase adds latency). */
  private anchor = 0
  private lastSerial = 0
  private beatCount = 0

  private pendingBpm = 0
  private pendingCount = 0
  private pendingAt = 0

  reset(): void {
    this.hasPrev = false
    this.prevTime = 0
    this.prevLevel = 0
    this.prevBass = 0
    this.slowFlux = 0
    this.fastEnv = 0
    this.clearAutoDetection()
    this.locked = false
    this.manual = false
    this.bpm = 0
    this.period = 0
    this.anchor = 0
    this.lastSerial = 0
    this.beatCount = 0
  }

  update(nowSec: number, signal: BeatSignal, opts: BeatOptions): BeatInfo {
    if (!opts.active) {
      this.reset()
      return emptyBeatInfo()
    }

    const now = finiteOr(nowSec, this.prevTime)
    const latencySec = finiteOr(opts.latencyMs, 0) / 1000
    const manualRaw = finiteOr(opts.manualBpm, 0)
    const manualActive = manualRaw > 0

    if (manualActive) {
      const target = clamp(manualRaw, MANUAL_MIN_BPM, MANUAL_MAX_BPM)
      if (!this.manual) {
        const hadGrid = this.locked && this.period > 0
        this.clearAutoDetection()
        this.manual = true
        if (hadGrid) {
          // Continue the existing phase/count on the new manual tempo.
          this.applyTempo(target, now, latencySec, true)
        } else {
          this.locked = false
          this.bpm = 0
          this.period = 0
          this.lastSerial = 0
          this.applyTempo(target, now, latencySec, false)
        }
      } else if (Math.abs(target - this.bpm) > 1e-6) {
        this.applyTempo(target, now, latencySec, true)
      }
      this.prevTime = now
      this.hasPrev = true
      return this.currentInfo(now, latencySec)
    }

    if (this.manual) {
      // Leaving manual mode: estimate afresh from the incoming audio.
      this.manual = false
      this.locked = false
      this.bpm = 0
      this.period = 0
      this.lastSerial = 0
      this.clearAutoDetection()
    }

    const level = clamp(finiteOr(signal.level, 0), 0, 1)
    const bass = clamp(finiteOr(signal.bass, 0), 0, 1)
    const energy = Math.max(0, finiteOr(signal.energy, 0))

    const rawDt = this.hasPrev ? now - this.prevTime : 0
    const dt = rawDt > 0 ? Math.min(rawDt, 0.25) : 0

    let flux = 0
    if (this.hasPrev) {
      const dLevel = Math.max(0, level - this.prevLevel)
      const dBass = Math.max(0, bass - this.prevBass)
      flux = energy * 1.4 + dBass * 1.0 + dLevel * 0.8
    }

    // Fast envelope follows attacks and decays quickly; slow average adapts
    // the onset threshold to the overall loudness of the incoming signal.
    this.fastEnv *= Math.exp(-dt / 0.07)
    this.slowFlux += (flux - this.slowFlux) * (1 - Math.exp(-dt / 1.2))
    const threshold = Math.max(0.045, this.slowFlux * 1.6 + 0.03)

    const onsetDetected =
      this.hasPrev &&
      flux > threshold &&
      flux > this.fastEnv &&
      now - this.lastOnsetTime >= REFRACTORY_SEC

    if (onsetDetected) {
      const prevOnset = this.lastOnsetTime
      this.lastOnsetTime = now
      this.fastEnv = flux
      this.recordOnset(now, flux, prevOnset)

      const estimate = this.estimateTempo(now)
      if (!this.locked) {
        if (estimate && estimate.confidence >= 0.5) {
          this.applyAutoTempo(estimate.bpm, now, latencySec)
        }
      } else if (estimate) {
        this.updateLockedTempo(estimate, now, latencySec)
      }

      // Gently pull a locked grid toward the latest onsets (phase-locked loop).
      if (this.locked && this.period > 0) {
        const p = this.period
        const rel = (now - this.anchor) / p
        const err = (rel - Math.round(rel)) * p
        if (Math.abs(err) < p * 0.2) {
          this.anchor += err * 0.2
        }
      }
    }

    this.prevLevel = level
    this.prevBass = bass
    this.prevTime = now
    this.hasPrev = true
    return this.currentInfo(now, latencySec)
  }

  private clearAutoDetection(): void {
    this.hasPrev = false
    this.prevTime = 0
    this.prevLevel = 0
    this.prevBass = 0
    this.slowFlux = 0
    this.fastEnv = 0
    this.lastOnsetTime = -Infinity
    this.onsets = []
    this.iois = []
    this.pendingBpm = 0
    this.pendingCount = 0
    this.pendingAt = 0
  }

  private prune(now: number): void {
    const cutoff = now - ONSET_WINDOW
    while (this.onsets.length && this.onsets[0].t < cutoff) this.onsets.shift()
    while (this.iois.length && this.iois[0].t < cutoff) this.iois.shift()
  }

  private recordOnset(now: number, strength: number, prevOnset: number): void {
    if (Number.isFinite(prevOnset)) {
      const dt = now - prevOnset
      if (dt >= MIN_IOI && dt <= MAX_IOI) this.iois.push({ t: now, dt })
    }
    this.onsets.push({ t: now, strength })
    this.prune(now)
  }

  private estimateTempo(now: number): { bpm: number; confidence: number } | null {
    this.prune(now)
    if (this.iois.length < 2) return null
    if (this.iois.length === 2) {
      // Two intervals are only enough when they span a meaningful duration.
      const first = this.iois[0]
      const span = this.iois[1].t - (first.t - first.dt)
      if (span < 1.1) return null
    }

    const weights: number[] = []
    let totalWeight = 0
    for (const ioi of this.iois) {
      const age = Math.max(0, now - ioi.t)
      const w = 0.3 + 0.7 * Math.exp(-age / 4)
      weights.push(w)
      totalWeight += w
    }
    if (totalWeight <= 0) return null

    let bestBpm = 0
    let bestScore = -Infinity
    for (let bpm = AUTO_MIN_BPM; bpm <= AUTO_MAX_BPM + 1e-9; bpm += 0.5) {
      const period = 60 / bpm
      let score = 0
      for (let i = 0; i < this.iois.length; i += 1) {
        const dt = this.iois[i].dt
        let bestMatch = 0
        for (const [ratio, weight] of HARMONIC_RATIOS) {
          const target = period * ratio
          const tol = Math.max(0.035, target * 0.045)
          const err = Math.abs(dt - target)
          if (err < tol * 2.2) {
            const gaussian = Math.exp(-0.5 * (err / tol) * (err / tol)) * weight
            if (gaussian > bestMatch) bestMatch = gaussian
          }
        }
        score += weights[i] * bestMatch
      }
      if (score <= 0) continue

      // Mild preference for mid tempos resolves half/double ambiguity.
      const logRatio = Math.log2(bpm / 118)
      const prior = Math.exp(-0.5 * (logRatio / 0.8) * (logRatio / 0.8))
      score *= 0.7 + 0.3 * prior

      if (this.locked && this.bpm > 0) {
        const near = Math.max(2.5, this.bpm * 0.03)
        if (Math.abs(bpm - this.bpm) <= near) score *= 1.12
      }

      if (score > bestScore) {
        bestScore = score
        bestBpm = bpm
      }
    }

    if (!bestBpm || bestScore <= 0) return null
    const confidence = clamp(bestScore / totalWeight / (this.locked ? 1.12 : 1), 0, 1)
    return { bpm: roundHalf(bestBpm), confidence }
  }

  private applyTempo(bpm: number, now: number, latencySec: number, preservePhase: boolean): void {
    const period = 60 / bpm
    const evalT = now - latencySec
    let phase = 0
    if (preservePhase && this.locked && this.period > 0) {
      phase = frac((evalT - this.anchor) / this.period)
      if (!Number.isFinite(phase)) phase = 0
      phase = clamp(phase, 0, 0.999999)
    }
    this.anchor = evalT - phase * period
    this.bpm = bpm
    this.period = period
    this.locked = true
    this.lastSerial = 0
  }

  private applyAutoTempo(bpm: number, now: number, latencySec: number): void {
    const clamped = clamp(bpm, AUTO_MIN_BPM, AUTO_MAX_BPM)
    const period = 60 / clamped
    const evalT = now - latencySec

    // Circular mean of recent onset phases gives the best grid alignment.
    let sx = 0
    let sy = 0
    let weightSum = 0
    for (const onset of this.onsets) {
      const age = Math.max(0, now - onset.t)
      if (age > 6) continue
      const w = (0.4 + 0.6 * Math.exp(-age / 2)) * (1 + Math.min(1, onset.strength))
      const angle = (onset.t / period) * Math.PI * 2
      sx += Math.cos(angle) * w
      sy += Math.sin(angle) * w
      weightSum += w
    }

    let phaseTime = 0
    if (weightSum > 0 && Math.hypot(sx, sy) > weightSum * 0.15) {
      let ang = Math.atan2(sy, sx)
      if (ang < 0) ang += Math.PI * 2
      phaseTime = (ang / (Math.PI * 2)) * period
    }

    const anchor = phaseTime + Math.floor((evalT - phaseTime) / period) * period
    this.bpm = clamped
    this.period = period
    this.anchor = anchor
    this.lastSerial = 0
    this.locked = true
    this.pendingBpm = 0
    this.pendingCount = 0
  }

  private updateLockedTempo(
    estimate: { bpm: number; confidence: number },
    now: number,
    latencySec: number,
  ): void {
    if (!this.locked || this.period <= 0) return
    const diff = Math.abs(estimate.bpm - this.bpm)
    const tolerance = Math.max(2.5, this.bpm * 0.03)

    if (diff <= tolerance) {
      this.pendingBpm = 0
      this.pendingCount = 0
      if (diff >= 0.75) {
        const mixed = roundHalf(this.bpm + (estimate.bpm - this.bpm) * 0.2)
        if (mixed !== this.bpm) this.applyTempo(mixed, now, latencySec, true)
      }
      return
    }

    if (
      this.pendingBpm > 0 &&
      Math.abs(estimate.bpm - this.pendingBpm) <= Math.max(3, this.pendingBpm * 0.05)
    ) {
      this.pendingCount += 1
    } else {
      this.pendingBpm = estimate.bpm
      this.pendingCount = 1
      this.pendingAt = now
    }

    if (this.pendingCount >= 3 || (this.pendingCount >= 2 && now - this.pendingAt > 1)) {
      this.applyAutoTempo(estimate.bpm, now, latencySec)
    }
  }

  private currentInfo(nowSec: number, latencySec: number): BeatInfo {
    if (!this.locked || this.period <= 0) {
      return {
        bpm: 0,
        beatPhase: 0,
        beatPulse: 0,
        beatCount: this.beatCount,
        barCount: Math.floor(this.beatCount / 4),
        tempoLocked: false,
      }
    }

    const evalT = nowSec - latencySec
    const raw = (evalT - this.anchor) / this.period
    const serial = Math.floor(raw)
    if (Number.isFinite(serial) && serial > this.lastSerial) {
      this.beatCount += serial - this.lastSerial
      this.lastSerial = serial
    }

    const rawPhase = raw - Math.floor(raw)
    const phase = Number.isFinite(rawPhase) ? clamp(rawPhase, 0, 0.999999) : 0
    const pulse = Math.pow(1 - phase, 2)

    return {
      bpm: this.bpm,
      beatPhase: phase,
      beatPulse: pulse,
      beatCount: this.beatCount,
      barCount: Math.floor(this.beatCount / 4),
      tempoLocked: true,
    }
  }
}

/**
 * Estimate BPM from tap timestamps (ms). Uses the last 5 taps and the median
 * interval. Returns null with fewer than 2 taps or intervals outside
 * 250–1200 ms (40–240 BPM). Result is clamped to 30–240 BPM.
 */
export function tapBpm(timestampsMs: number[]): number | null {
  if (!Array.isArray(timestampsMs)) return null
  const valid = timestampsMs.filter((t) => Number.isFinite(t))
  if (valid.length < 2) return null
  const taps = valid.slice(-5)
  const intervals: number[] = []
  for (let i = 1; i < taps.length; i += 1) {
    const dt = taps[i] - taps[i - 1]
    if (dt < 250 || dt > 1200) return null
    intervals.push(dt)
  }
  if (!intervals.length) return null
  intervals.sort((a, b) => a - b)
  const mid = Math.floor(intervals.length / 2)
  const median = intervals.length % 2 === 0 ? (intervals[mid - 1] + intervals[mid]) / 2 : intervals[mid]
  const bpm = 60000 / median
  if (!Number.isFinite(bpm)) return null
  return clamp(bpm, 30, 240)
}

/** Stateful tap-tempo helper: keeps the last 5 taps and resets after a pause. */
export class TapTempo {
  private taps: number[] = []
  private lastBpm: number | null = null

  tap(nowMs: number = Date.now()): number | null {
    const last = this.taps.length ? this.taps[this.taps.length - 1] : undefined
    if (last !== undefined && (nowMs - last > 1500 || nowMs < last)) {
      this.taps = []
    }
    this.taps.push(nowMs)
    if (this.taps.length > 5) this.taps.shift()
    const bpm = tapBpm(this.taps)
    this.lastBpm = bpm
    return bpm
  }

  get bpm(): number | null {
    return this.lastBpm
  }

  reset(): void {
    this.taps = []
    this.lastBpm = null
  }
}
