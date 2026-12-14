import type { CSSProperties } from 'react'
import { Aperture, Dna, Droplets, Grid3x3, Shuffle, Sparkles, Spline, Waves, Wand2 } from 'lucide-react'
import type { EngineId } from '../studio/types'
import { ENGINE_MAP, presetsFor } from '../studio/catalog'
import { paletteGradient } from '../studio/palettes'

const ICONS: Record<EngineId, typeof Dna> = {
  reaction: Dna,
  particles: Spline,
  fluid: Droplets,
  fractals: Aperture,
  noise: Waves,
  cells: Grid3x3,
}

const ORDER: EngineId[] = ['reaction', 'particles', 'fluid', 'fractals', 'noise', 'cells']

export function EngineStrip({
  engineId,
  onEngine,
}: {
  engineId: EngineId
  onEngine: (id: EngineId) => void
}) {
  return (
    <div className="engine-strip" role="tablist" aria-label="Engines">
      {ORDER.map((id) => {
        const meta = ENGINE_MAP[id]
        const Icon = ICONS[id]
        return (
          <button
            key={id}
            role="tab"
            aria-selected={engineId === id}
            className={`engine-chip ${engineId === id ? 'active' : ''}`}
            onClick={() => onEngine(id)}
            style={{ '--accent': meta.accent } as CSSProperties}
          >
            <Icon size={14} strokeWidth={1.7} />
            <span>{meta.shortName}</span>
          </button>
        )
      })}
    </div>
  )
}

export function LeftPanel({
  engineId,
  presetId,
  onEngine,
  onPreset,
  onRandomize,
  onMutate,
}: {
  engineId: EngineId
  presetId: string
  onEngine: (id: EngineId) => void
  onPreset: (presetId: string) => void
  onRandomize: () => void
  onMutate: () => void
}) {
  const presets = presetsFor(engineId)
  return (
    <aside className="left-panel panel">
      <div className="panel-heading">
        <span>Generators</span>
        <span className="dim mono">06</span>
      </div>
      <div className="engine-list">
        {ORDER.map((id) => {
          const meta = ENGINE_MAP[id]
          const Icon = ICONS[id]
          return (
            <button
              key={id}
              className={`engine-card ${engineId === id ? 'active' : ''}`}
              onClick={() => onEngine(id)}
              style={{ '--accent': meta.accent } as CSSProperties}
            >
              <span className="engine-glyph">
                <Icon size={17} strokeWidth={1.7} />
              </span>
              <span className="engine-copy">
                <span className="engine-name">
                  {meta.name}
                  {meta.loopSafe && <i className="loop-badge" title="Perfect-loop friendly">∞</i>}
                </span>
                <small>{meta.tagline}</small>
              </span>
            </button>
          )
        })}
      </div>

      <div className="panel-heading spaced">
        <span>Presets</span>
        <span className="dim mono">{presets.length}</span>
      </div>
      <div className="preset-list">
        {presets.map((preset) => (
          <button
            key={preset.id}
            className={`preset-card ${presetId === preset.id ? 'active' : ''}`}
            onClick={() => onPreset(preset.id)}
          >
            <span className="preset-swatch" style={{ background: paletteGradient(preset.paletteId) }} />
            <span>{preset.name}</span>
            <i>↗</i>
          </button>
        ))}
      </div>

      <div className="left-actions">
        <button className="btn primary wide" onClick={onRandomize} title="R for a whole new experiment">
          <Shuffle size={13} /> Randomize
        </button>
        <button className="btn wide" onClick={onMutate} title="M to mutate the current look">
          <Wand2 size={13} /> Mutate
        </button>
      </div>

      <div className="seed-note">
        <Sparkles size={13} />
        <span>Every seed is a new universe. Drag on the canvas to seed the simulation.</span>
      </div>
      <div className="left-footer mono">
        <span>LOCAL GPU / CPU</span>
        <span>NO CLOUD</span>
      </div>
    </aside>
  )
}
