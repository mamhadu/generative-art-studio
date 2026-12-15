import { Palette, RotateCcw, SlidersHorizontal } from 'lucide-react'
import type { EngineId, ParamDef, ParamMap, TimelineState } from '../studio/types'
import { ENGINE_MAP } from '../studio/catalog'
import { trackKey } from '../studio/defaults'
import { PALETTES, paletteGradient } from '../studio/palettes'
import { OptionControl, RangeControl, Section } from './ui'

const GROUP_ORDER = ['Simulation', 'Chemistry', 'Rule', 'Field', 'Fractal', 'Motion', 'Look', 'Interaction']

function groupParams(defs: ParamDef[]): { group: string; items: ParamDef[] }[] {
  const map = new Map<string, ParamDef[]>()
  for (const def of defs) {
    if (def.group === 'Color') continue
    const list = map.get(def.group) ?? []
    list.push(def)
    map.set(def.group, list)
  }
  return [...map.entries()]
    .sort((a, b) => {
      const ia = GROUP_ORDER.indexOf(a[0])
      const ib = GROUP_ORDER.indexOf(b[0])
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib)
    })
    .map(([group, items]) => ({ group, items }))
}

export function ParameterPanel({
  engineId,
  params,
  timeline,
  playhead,
  paletteId,
  audioOverrides,
  onChange,
  onKeyframe,
  onResetParam,
  onPalette,
  onResetAll,
  onAudioAutoChange,
}: {
  engineId: EngineId
  params: ParamMap
  timeline: TimelineState
  playhead: number
  paletteId: string
  audioOverrides: Record<string, boolean>
  onChange: (key: string, value: number) => void
  onKeyframe: (key: string, value: number) => void
  onResetParam: (def: ParamDef) => void
  onPalette: (id: string) => void
  onResetAll: () => void
  onAudioAutoChange: (key: string, auto: boolean) => void
}) {
  const meta = ENGINE_MAP[engineId]
  const groups = groupParams(meta.params)
  const colorDefs = meta.params.filter((d) => d.group === 'Color')

  return (
    <>
      <div className="right-section-title">
        <span>
          <SlidersHorizontal size={13} /> {meta.shortName} controls
        </span>
        <button className="mini-btn" onClick={onResetAll} title="Reset all parameters">
          <RotateCcw size={12} /> Reset
        </button>
      </div>
      <div className="param-groups">
        {groups.map(({ group, items }) => (
          <Section key={group} title={group} defaultOpen={group !== 'Interaction'}>
            {items.map((def) => {
              const value = params[def.key] ?? def.default
              const key = trackKey(engineId, def.key)
              const frames = timeline.tracks[key] ?? []
              const keyed = frames.some((f) => Math.abs(f.t - playhead) < 0.04)
              if (def.options) {
                return (
                  <OptionControl
                    key={def.key}
                    label={def.label}
                    def={def}
                    value={value}
                    onChange={(v) => onChange(def.key, v)}
                  />
                )
              }
              return (
                <RangeControl
                  key={def.key}
                  label={def.label}
                  value={value}
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  unit={def.unit}
                  onChange={(v) => onChange(def.key, v)}
                  onKeyframe={() => onKeyframe(def.key, value)}
                  trackActive={frames.length > 0}
                  keyedAtPlayhead={keyed}
                  audioTag={def.audio ? def.audio.toUpperCase() : undefined}
                  audioAuto={def.audio ? audioOverrides[trackKey(engineId, def.key)] !== false : undefined}
                  onAudioAutoChange={
                    def.audio ? (auto) => onAudioAutoChange(def.key, auto) : undefined
                  }
                  onReset={() => onResetParam(def)}
                />
              )
            })}
          </Section>
        ))}

        <Section title="Colour lab" icon={<Palette size={13} />} defaultOpen>
          <div className="palette-grid">
            {PALETTES.map((palette) => (
              <button
                key={palette.id}
                className={`palette-chip ${paletteId === palette.id ? 'active' : ''}`}
                title={palette.name}
                onClick={() => onPalette(palette.id)}
                style={{ background: paletteGradient(palette.id) }}
              >
                <span>{palette.name}</span>
              </button>
            ))}
          </div>
          {colorDefs.map((def) => {
            const value = params[def.key] ?? def.default
            const key = trackKey(engineId, def.key)
            const frames = timeline.tracks[key] ?? []
            return (
              <RangeControl
                key={def.key}
                label={def.label}
                value={value}
                min={def.min}
                max={def.max}
                step={def.step}
                unit={def.unit}
                onChange={(v) => onChange(def.key, v)}
                onKeyframe={() => onKeyframe(def.key, value)}
                trackActive={frames.length > 0}
                keyedAtPlayhead={frames.some((f) => Math.abs(f.t - playhead) < 0.04)}
                audioTag={def.key === 'paletteShift' ? 'TREBLE' : undefined}
                audioAuto={
                  def.key === 'paletteShift'
                    ? audioOverrides[trackKey(engineId, def.key)] !== false
                    : undefined
                }
                onAudioAutoChange={
                  def.key === 'paletteShift' ? (auto) => onAudioAutoChange(def.key, auto) : undefined
                }
                onReset={() => onResetParam(def)}
              />
            )
          })}
          <div className="palette-note">
            Palettes drive shaders, ink, cells and particle trails. Shift and saturation are keyframeable.
          </div>
        </Section>
      </div>
    </>
  )
}
