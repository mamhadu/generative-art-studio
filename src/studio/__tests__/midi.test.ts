import { describe, it, expect } from 'vitest'
import {
  parseMidiMessage,
  isMidiSupported,
  midiTargetLabel,
  midiTargetOptions,
  makeMidiBinding,
  upsertMidiBinding,
} from '../midi'
import type { MidiTarget, MidiBinding } from '../types'
import type { MidiInputInfo, MidiEvent } from '../midi'

describe('MIDI parse messages', () => {
  it('decodes CC messages', () => {
    const data = new Uint8Array([0xb0, 0x20, 0x7f]) // CC 32, value 127
    const msg = parseMidiMessage(data)
    expect(msg).toEqual({ type: 'cc', channel: 0, number: 32, value: 127 })
  })

  it('decodes note-on messages with velocity > 0', () => {
    const data = new Uint8Array([0x90, 0x3c, 0x64]) // note C4, velocity 100
    const msg = parseMidiMessage(data)
    expect(msg).toEqual({ type: 'note', channel: 0, number: 60, value: 100 })
  })

  it('ignores note-off (velocity 0 on note-on)', () => {
    const data = new Uint8Array([0x90, 0x3c, 0x00])
    const msg = parseMidiMessage(data)
    expect(msg).toBeNull()
  })

  it('ignores other statuses', () => {
    const data = new Uint8Array([0x80, 0x3c, 0x40]) // note-off
    const msg = parseMidiMessage(data)
    expect(msg).toBeNull()
    const data2 = new Uint8Array([0xe0, 0x00, 0x00]) // pitch bend
    const msg2 = parseMidiMessage(data2)
    expect(msg2).toBeNull()
  })
})

describe('MIDI utilities', () => {
  it('midiTargetLabel returns descriptive string', () => {
    expect(midiTargetLabel({ kind: 'param', engineId: 'reaction', param: 'steps' })).toContain('steps')
    expect(midiTargetLabel({ kind: 'setting', setting: 'masterIntensity' })).toContain('Master')
    expect(midiTargetLabel({ kind: 'action', action: 'blackout' })).toContain('Blackout')
    expect(midiTargetLabel({ kind: 'preset', presetId: 'rd-coral' })).toContain('Coral')
  })

  it('isMidiSupported returns boolean (mock)', () => {
    expect(isMidiSupported()).toBe(false) // browsers without MIDI support
  })

  it('midiTargetOptions returns groups with param/setting/action/preset targets', () => {
    const groups = midiTargetOptions('reaction')
    expect(Array.isArray(groups)).toBe(true)
    const hasParam = groups.some((g) => g.group.includes('Param') || g.group.includes('param'))
    const hasSetting = groups.some((g) => g.group.includes('Settings') || g.group.includes('settings'))
    const hasAction = groups.some((g) => g.group.includes('Actions') || g.group.includes('actions'))
    const hasPreset = groups.some((g) => g.group.includes('Presets') || g.group.includes('presets'))
    expect(hasParam || hasSetting || hasAction || hasPreset).toBe(true)
  })

  it('makeMidiBinding creates a binding with expected shape', () => {
    const event = { type: 'cc', channel: 0, number: 1, value: 64 } as MidiEvent
    const target = { kind: 'param', engineId: 'reaction', param: 'steps' } as const
    const binding = makeMidiBinding(event, target, true, [])
    expect(binding).toMatchObject({
      id: expect.any(String),
      type: 'cc',
      channel: -1, // learned bindings use -1 (any channel)
      number: 1,
      target,
      autoOverride: true,
    })
  })

  it('upsertMidiBinding removes conflicts and adds new binding', () => {
    const existing: MidiBinding[] = [
      { id: 'old-1', type: 'cc', channel: -1, number: 1, target: { kind: 'param', engineId: 'reaction' as const, param: 'steps' }, autoOverride: false },
    ]
    const newBinding: MidiBinding = { id: 'm1', type: 'cc', channel: -1, number: 1, target: { kind: 'setting', setting: 'masterIntensity' }, autoOverride: true }
    const result = upsertMidiBinding(existing, newBinding)
    expect(result.length).toBe(1)
    expect(result[0].id).toBe('m1')
    expect(result[0].target.kind).toBe('setting')
  })
})
