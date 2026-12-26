import { describe, it, expect } from 'vitest'
import { BeatTracker, tapBpm, TapTempo, emptyBeatInfo } from '../beat'

describe('beat helpers', () => {
  it('emptyBeatInfo has zeroed beat fields', () => {
    const info = emptyBeatInfo()
    expect(info).toEqual({
      bpm: 0,
      beatPhase: 0,
      beatPulse: 0,
      beatCount: 0,
      barCount: 0,
      tempoLocked: false,
    })
  })

  it('tapBpm returns null with fewer than 2 taps', () => {
    expect(tapBpm([])).toBeNull()
    expect(tapBpm([0])).toBeNull()
    expect(tapBpm(null as unknown as number[])).toBeNull()
  })

  it('tapBpm computes bpm from 4 evenly spaced taps (1000ms apart)', () => {
    // 4 taps, intervals of 1000ms -> 60 BPM
    const taps = [0, 1000, 2000, 3000]
    const bpm = tapBpm(taps)
    expect(bpm).toBe(60)
  })

  it('tapBpm rejects intervals outside 250-1200ms', () => {
    expect(tapBpm([0, 100])).toBeNull() // too short
    expect(tapBpm([0, 2000])).toBeNull() // too long
  })

  it('TapTempo locks after 2+ taps', () => {
    const t = new TapTempo()
    expect(t.tap(0)).toBeNull()      // first tap not enough
    expect(t.tap(1000)).toBe(60)     // second tap → interval 1000ms → 60 BPM
    expect(t.bpm).toBe(60)
  })
})

describe('BeatTracker', () => {
  it('returns inactive info when opts.active false', () => {
    const tracker = new BeatTracker()
    const info = tracker.update(0, { level: 0, bass: 0, energy: 0 }, { active: false, manualBpm: 0, latencyMs: 0 })
    expect(info.tempoLocked).toBe(false)
    expect(info.bpm).toBe(0)
  })

  it('manual BPM sets a locked tempo immediately', () => {
    const tracker = new BeatTracker()
    let info = tracker.update(1, { level: 0, bass: 0, energy: 0 }, { active: true, manualBpm: 120, latencyMs: 0 })
    expect(info.tempoLocked).toBe(true)
    expect(info.bpm).toBe(120)
    info = tracker.update(1.5, { level: 0, bass: 0, energy: 0 }, { active: true, manualBpm: 120, latencyMs: 0 })
    expect(info.tempoLocked).toBe(true)
    expect(info.bpm).toBe(120)
  })

  it('manual BPM out of range is clamped', () => {
    const tracker = new BeatTracker()
    const info = tracker.update(1, { level: 0, bass: 0, energy: 0 }, { active: true, manualBpm: 500, latencyMs: 0 })
    expect(info.bpm).toBe(240) // clamped to max
  })

  it('manual BPM can be disabled back to auto', () => {
    const tracker = new BeatTracker()
    tracker.update(1, { level: 0, bass: 0, energy: 0 }, { active: true, manualBpm: 100, latencyMs: 0 })
    const info = tracker.update(1.5, { level: 0, bass: 0, energy: 0 }, { active: true, manualBpm: 0, latencyMs: 0 })
    // switching back to auto resets locked state until detection catches up
    expect(info.tempoLocked).toBe(false)
  })
})
