import type {
  EngineId,
  EngineMeta,
  MidiAction,
  MidiBinding,
  MidiSetting,
  MidiTarget,
} from './types'
import { ENGINE_MAP, ENGINES, PRESETS } from './catalog'

export type MidiEvent = {
  type: 'cc' | 'note'
  /** 0..15 */
  channel: number
  /** CC number or note number, 0..127 */
  number: number
  /** 0..127 (velocity for note-on) */
  value: number
}

export type MidiInputInfo = {
  id: string
  name: string
  manufacturer: string
}

export type MidiTargetOption = { value: MidiTarget; label: string }
export type MidiTargetOptionGroup = { group: string; targets: MidiTargetOption[] }

export const MIDI_SETTINGS: { value: MidiSetting; label: string }[] = [
  { value: 'masterIntensity', label: 'Master intensity' },
  { value: 'gain', label: 'Input gain' },
  { value: 'mapSpeed', label: 'Level → speed' },
  { value: 'mapScale', label: 'Mid → scale' },
  { value: 'mapShift', label: 'Treble → colour' },
  { value: 'mapStrength', label: 'Bass → strength' },
]

export const MIDI_ACTIONS: { value: MidiAction; label: string }[] = [
  { value: 'blackout', label: 'Blackout' },
  { value: 'freeze', label: 'Freeze' },
  { value: 'randomize', label: 'Randomize' },
  { value: 'mutate', label: 'Mutate' },
  { value: 'transition', label: 'A/B transition' },
  { value: 'toggleAuto', label: 'Toggle audio Auto' },
  { value: 'nextScene', label: 'Next scene' },
  { value: 'prevScene', label: 'Previous scene' },
  { value: 'nextPalette', label: 'Next palette' },
  { value: 'prevPalette', label: 'Previous palette' },
]

export function isMidiSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function'
}

export function isParamMidiTarget(target: MidiTarget): target is Extract<MidiTarget, { kind: 'param' }> {
  return target.kind === 'param'
}

export function midiTargetLabel(target: MidiTarget): string {
  if (target.kind === 'param') {
    const meta = ENGINE_MAP[target.engineId]
    const def = meta.params.find((d) => d.key === target.param)
    const label = def?.label ?? (target.param === 'paletteShift' ? 'Palette shift' : target.param)
    return `${meta.shortName} · ${label}`
  }
  if (target.kind === 'setting') {
    const found = MIDI_SETTINGS.find((s) => s.value === target.setting)
    return `Setting · ${found?.label ?? target.setting}`
  }
  if (target.kind === 'action') {
    const found = MIDI_ACTIONS.find((a) => a.value === target.action)
    return `Action · ${found?.label ?? target.action}`
  }
  const preset = PRESETS.find((p) => p.id === target.presetId)
  return `Preset · ${preset?.name ?? target.presetId}`
}

function engineParamTargets(meta: EngineMeta): MidiTargetOption[] {
  // Palette shift is shared by every engine and is the most common live target,
  // so surface it first within each engine group.
  const palette = meta.params.find((def) => def.key === 'paletteShift')
  const ordered = palette
    ? [palette, ...meta.params.filter((def) => def.key !== 'paletteShift')]
    : meta.params
  return ordered.map((def) => ({
    value: { kind: 'param', engineId: meta.id, param: def.key },
    label: def.label,
  }))
}

export function midiTargetOptions(engineId: EngineId): MidiTargetOptionGroup[] {
  const current = ENGINE_MAP[engineId]
  const groups: MidiTargetOptionGroup[] = [
    { group: `Current engine · ${current.shortName}`, targets: engineParamTargets(current) },
  ]
  for (const meta of ENGINES) {
    if (meta.id === engineId) continue
    groups.push({ group: `Engine · ${meta.shortName}`, targets: engineParamTargets(meta) })
  }
  groups.push({
    group: 'Settings',
    targets: MIDI_SETTINGS.map((s) => ({ value: { kind: 'setting', setting: s.value }, label: s.label })),
  })
  groups.push({
    group: 'Actions',
    targets: MIDI_ACTIONS.map((a) => ({ value: { kind: 'action', action: a.value }, label: a.label })),
  })
  groups.push({
    group: 'Presets',
    targets: PRESETS.map((preset) => ({ value: { kind: 'preset', presetId: preset.id }, label: preset.name })),
  })
  return groups
}

let idCounter = 0

export function makeMidiBinding(
  event: MidiEvent,
  target: MidiTarget,
  autoOverride: boolean,
  existing: MidiBinding[],
): MidiBinding {
  const taken = new Set(existing.map((b) => b.id))
  let id = ''
  do {
    id = `m${Date.now().toString(36)}${(idCounter++).toString(36)}`
  } while (taken.has(id))
  return {
    id,
    type: event.type,
    // Learned mappings listen on any channel so a controller's channel switch
    // doesn't silently break a mapping.
    channel: -1,
    number: Math.max(0, Math.min(127, Math.round(event.number))),
    target,
    autoOverride: isParamMidiTarget(target) ? autoOverride : false,
  }
}

/**
 * Insert or replace a binding. Bindings that listen for the same physical
 * control (same type + number, and same channel or either side is "any")
 * are removed so one knob/pad drives one target.
 */
export function upsertMidiBinding(existing: MidiBinding[], binding: MidiBinding): MidiBinding[] {
  const conflicts = (b: MidiBinding): boolean =>
    b.id === binding.id ||
    (b.type === binding.type &&
      b.number === binding.number &&
      (b.channel === binding.channel || b.channel === -1 || binding.channel === -1))
  return [...existing.filter((b) => !conflicts(b)), binding]
}

/**
 * Decode a Web MIDI message into a CC or note-on event. Note-off (including
 * note-on with velocity 0), channel pressure, pitch bend and system messages
 * are ignored.
 */
export function parseMidiMessage(data: ArrayLike<number> | null | undefined): MidiEvent | null {
  if (!data || data.length < 3) return null
  const status = data[0] & 0xf0
  const channel = data[0] & 0x0f
  const number = data[1] & 0x7f
  const value = data[2] & 0x7f
  if (status === 0xb0) return { type: 'cc', channel, number, value }
  if (status === 0x90 && value > 0) return { type: 'note', channel, number, value }
  return null
}
