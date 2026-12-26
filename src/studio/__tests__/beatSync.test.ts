import { describe, it, expect } from 'vitest'
import { getSyncFactor } from '../beatSync'
import type { AudioLevels } from '../types'

function levels(overrides: Partial<AudioLevels> = {}): AudioLevels {
  return {
    level: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    gate: 1,
    active: true,
    bpm: 120,
    beatPhase: 0,
    beatPulse: 0,
    beatCount: 0,
    barCount: 0,
    tempoLocked: true,
    ...overrides,
  }
}

describe('getSyncFactor', () => {
  it('returns 0 when audio is not active', () => {
    expect(getSyncFactor(levels({ active: false }))).toBe(0)
  })

  it('caps beatCount-derived factor at 1', () => {
    expect(getSyncFactor(levels({ beatCount: 100 }))).toBe(1)
    expect(getSyncFactor(levels({ beatCount: 500 }))).toBe(1)
  })

  it('scales with beatCount below 100', () => {
    expect(getSyncFactor(levels({ beatCount: 50 }))).toBeCloseTo(0.5, 5)
  })

  it('adds sinusoidal phase modulation and clamps into [0,1]', () => {
    // beatPhase 0.25 -> sin(pi/2)=1 -> 0 + 0.5 = 0.5
    expect(getSyncFactor(levels({ beatPhase: 0.25 }))).toBeCloseTo(0.5, 5)
    // beatPhase 0.75 -> sin(3pi/2)=-1 -> 0 - 0.5 clamped to 0
    expect(getSyncFactor(levels({ beatPhase: 0.75 }))).toBe(0)
    // beatCount 100 + positive phase overflows 1 and clamps at 1
    expect(getSyncFactor(levels({ beatCount: 100, beatPhase: 0.25 }))).toBe(1)
    // beatCount 100 + negative phase: 1 - 0.5 = 0.5 (below the clamp)
    expect(getSyncFactor(levels({ beatCount: 100, beatPhase: 0.75 }))).toBe(0.5)
  })
})
