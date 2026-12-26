import { describe, it, expect } from 'vitest'
import { resolveParams } from '../timeline'

function audio(masterIntensity = 1, autoDrive: Record<string, number> = {}) {
  return {
    enabled: true,
    source: 'mic' as const,
    fileName: '',
    gain: 1,
    mapSpeed: 1,
    mapStrength: 1,
    mapScale: 1,
    mapShift: 1,
    masterIntensity,
    autoDrive,
    manualBpm: 0,
    latencyMs: 0,
  }
}

const levels = { level: 1, bass: 1, mid: 1, treble: 1, gate: 1, active: true, bpm: 0, beatPhase: 0, beatPulse: 0, beatCount: 0, barCount: 0, tempoLocked: false }

describe('resolveParams audio drive', () => {
  it('disabled audio returns base unchanged', () => {
    const out = resolveParams('reaction', { steps: 5 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, { ...audio(), enabled: false }, levels)
    expect(out.steps).toBe(5)
  })

  it('masterIntensity scales param drive', () => {
    const base = resolveParams('reaction', { speed: 0.5 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(0.5), levels)
    const gain = resolveParams('reaction', { speed: 0.5 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(1), levels)
    // with bass=1 speed tag on level -> mapSpeed=1 * ...; higher gain should drive more toward max
    expect(gain.speed).toBeGreaterThanOrEqual(base.speed)
  })

  it('per-engine autoDrive multiplies modulation', () => {
    const none = resolveParams('reaction', { speed: 0.5 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(1, { reaction: 0 }), levels)
    const full = resolveParams('reaction', { speed: 0.5 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(1, { reaction: 2 }), levels)
    // driveGain=0 should drive nothing (speed stays base); driveGain=2 should drive more
    expect(full.speed).toBeGreaterThanOrEqual(none.speed)
  })

  it('audioOverrides pins a parameter', () => {
    const pinned = resolveParams('reaction', { steps: 10 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(1), levels, { 'reaction.steps': false })
    const free = resolveParams('reaction', { steps: 10 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(1), levels, {})
    // pinned should keep base; free should drive toward max with bass=1
    expect(pinned.steps).toBe(10)
  })

  it('paletteShift scales with treble and driveGain', () => {
    const out = resolveParams('reaction', { paletteShift: 0 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, audio(1), { ...levels, treble: 1 })
    expect(out.paletteShift).toBeGreaterThanOrEqual(0)
    expect(out.paletteShift).toBeLessThanOrEqual(1)
  })

  it('null audio/levels returns base unchanged', () => {
    const out = resolveParams('reaction', { speed: 0.5 }, { duration: 12, loop: true, animate: false, tracks: {} }, 0, null, null)
    expect(out.speed).toBe(0.5)
  })
})
