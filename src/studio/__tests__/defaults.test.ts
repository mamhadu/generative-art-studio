import { describe, it, expect } from 'vitest'
import {
  createInitialState,
  sceneFromState,
  sceneFromPreset,
  defaultDeck,
  sanitizeSnapshot,
  DEFAULT_SHOW,
  EMPTY_LEVELS,
} from '../defaults'

describe('createInitialState', () => {
  it('returns version 3 with show/deck/midiBindings', () => {
    const state = createInitialState()
    expect(state.version).toBe(3)
    expect(state.show).toBeDefined()
    expect(state.show.sceneQueue.length).toBeGreaterThan(0)
    expect(state.deck).toBeDefined()
    expect(state.deck.a).toBeDefined()
    expect(state.deck.b).toBeDefined()
    expect(state.deck.mix).toBe(0)
    expect(state.deck.transitionSec).toBeGreaterThan(0)
    expect(Array.isArray(state.midiBindings)).toBe(true)
    expect(state.audio.enabled).toBe(false)
    expect(state.audio.masterIntensity).toBe(1)
    expect(state.audio.autoDrive).toBeDefined()
    expect(state.audio.manualBpm).toBe(0)
    expect(state.audio.latencyMs).toBe(0)
  })

  it('initial show settings match DEFAULT_SHOW', () => {
    const state = createInitialState()
    expect(state.show.paletteBars).toBe(DEFAULT_SHOW.paletteBars)
    expect(state.show.sceneBars).toBe(DEFAULT_SHOW.sceneBars)
    expect(state.show.sceneQueue).toEqual(DEFAULT_SHOW.sceneQueue)
  })

  it('EMPTY_LEVELS has all zeroed beat fields', () => {
    const e = EMPTY_LEVELS
    expect(e.level).toBe(0)
    expect(e.bpm).toBe(0)
    expect(e.beatPhase).toBe(0)
    expect(e.beatPulse).toBe(0)
    expect(e.beatCount).toBe(0)
    expect(e.barCount).toBe(0)
    expect(e.tempoLocked).toBe(false)
    expect(e.active).toBe(false)
  })
})

describe('scene helpers', () => {
  it('sceneFromState captures current engine state', () => {
    const state = {
      engineId: 'particles' as const,
      seed: 1234,
      params: { speed: 0.5 },
      paletteId: 'reef',
    }
    const scene = sceneFromState(state)
    expect(scene.engineId).toBe('particles')
    expect(scene.seed).toBe(1234)
    expect(scene.params).toEqual({ speed: 0.5 })
    expect(scene.paletteId).toBe('reef')
  })

  it('sceneFromPreset resolves known preset ids', () => {
    const scene = sceneFromPreset('rd-coral')
    expect(scene).not.toBeNull()
    expect(scene!.engineId).toBe('reaction')
    expect(typeof scene!.seed).toBe('number')
    expect(typeof scene!.paletteId).toBe('string')
  })

  it('sceneFromPreset returns null for unknown id', () => {
    expect(sceneFromPreset('nonexistent')).toBeNull()
  })

  it('defaultDeck builds A=current B=preset deck with mix 0', () => {
    const state = {
      engineId: 'reaction' as const,
      seed: 4231,
      params: {},
      paletteId: 'reef',
    }
    const deck = defaultDeck(state)
    expect(deck.mix).toBe(0)
    expect(deck.a.engineId).toBe('reaction')
    expect(deck.b.engineId).toBeDefined()
    expect(deck.transitionSec).toBeGreaterThanOrEqual(0.1)
  })
})

describe('sanitizeSnapshot', () => {
  it('sanitizes a valid v3 snapshot', () => {
    const raw = createInitialState()
    const result = sanitizeSnapshot(raw)
    expect(result).not.toBeNull()
    expect(result!.version).toBe(3)
    expect(result!.audio.enabled).toBe(false)
    expect(result!.show).toBeDefined()
    expect(result!.deck).toBeDefined()
    expect(result!.midiBindings).toBeDefined()
  })

  it('forces audio.enabled false regardless of input', () => {
    const raw = { ...createInitialState(), audio: { ...createInitialState().audio, enabled: true } }
    const result = sanitizeSnapshot(raw)
    expect(result!.audio.enabled).toBe(false)
  })

  it('returns null for invalid input', () => {
    expect(sanitizeSnapshot(null)).toBeNull()
    expect(sanitizeSnapshot(undefined)).toBeNull()
    expect(sanitizeSnapshot('string')).toBeNull()
    expect(sanitizeSnapshot(123)).toBeNull()
  })

  it('clamps show.paletteBars to allowed values', () => {
    const raw = createInitialState()
    raw.show.paletteBars = 9999
    const result = sanitizeSnapshot(raw)
    expect([0, 1, 2, 4, 8]).toContain(result!.show.paletteBars)
  })

  it('keeps midiBindings entries valid', () => {
    const raw = createInitialState()
    raw.midiBindings = [
      { id: 'x', type: 'cc', channel: -1, number: 20, target: { kind: 'setting', setting: 'masterIntensity' }, autoOverride: false },
    ]
    const result = sanitizeSnapshot(raw)
    expect(result!.midiBindings.length).toBe(1)
    expect(result!.midiBindings[0].number).toBe(20)
  })
})
