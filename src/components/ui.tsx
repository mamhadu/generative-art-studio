import { useState, type CSSProperties, type ReactNode } from 'react'
import { ChevronDown, Diamond } from 'lucide-react'
import type { ParamDef } from '../studio/types'

export const KEYFRAME_TOLERANCE = 0.04

export function Section({
  title,
  defaultOpen = false,
  children = null,
  right,
  icon,
}: {
  title: string
  defaultOpen?: boolean
  children?: React.ReactNode
  right?: React.ReactNode
  icon?: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="section">
      <div className="section-header" onClick={() => setOpen((prev) => !prev)}>
        {icon && <div className="icon">{icon}</div>}
        <span>{title}</span>
        {right && <div className="section-right">{right}</div>}
      </div>
      {open && <div className="section-content">{children}</div>}
    </div>
  )
}

function decimalsFor(step: number): number {
  if (step >= 1) return 0
  if (step >= 0.1) return 1
  if (step >= 0.01) return 2
  if (step >= 0.001) return 3
  return 4
}

export function computePct(value: number, min: number, max: number): number {
  if (max === min) return 0
  return ((value - min) / (max - min)) * 100
}

export function formatValue(value: number, step: number, unit?: string): string {
  const d = decimalsFor(step)
  const abs = Math.abs(value)
  let text: string
  if (abs >= 10000) text = `${Math.round(value / 1000)}k`
  else text = value.toFixed(d)
  return unit ? `${text}${unit === '%' ? '%' : unit === '×' ? '×' : ` ${unit}`}` : text
}

export function RangeControl({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  onKeyframe,
  trackActive = false,
  keyedAtPlayhead = false,
  audioTag,
  audioAuto,
  onAudioAutoChange,
  onReset,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit?: string
  onChange: (value: number) => void
  onKeyframe?: () => void
  trackActive?: boolean
  keyedAtPlayhead?: boolean
  audioTag?: string
  /** When provided, renders the per-parameter Auto checkbox (checked = follows the music). */
  audioAuto?: boolean
  onAudioAutoChange?: (auto: boolean) => void
  onReset?: () => void
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))
  return (
    <div className={`control ${trackActive ? 'is-tracked' : ''}`}>
      <div className="control-top">
        <label onDoubleClick={onReset} title={onReset ? 'Double-click to reset' : undefined}>
          {label}
          {audioTag && <span className="audio-tag">{audioTag}</span>}
        </label>
        <div className="control-value">
          {onAudioAutoChange && (
            <label
              className="audio-auto"
              title={audioAuto ? 'Auto-adjusting to the music — uncheck to override manually' : 'Manual override — check to resume auto-adjust with the music'}
            >
              <input
                type="checkbox"
                checked={audioAuto ?? true}
                onChange={(e) => onAudioAutoChange(e.target.checked)}
              />
              <span>Auto</span>
            </label>
          )}
          <output>{formatValue(value, step, unit)}</output>
          {onKeyframe && (
            <button
              className={`kf-btn ${trackActive ? 'tracked' : ''} ${keyedAtPlayhead ? 'keyed' : ''}`}
              title={keyedAtPlayhead ? 'Update keyframe at playhead' : 'Add keyframe at playhead'}
              onClick={onKeyframe}
            >
              <Diamond size={9} fill={keyedAtPlayhead ? 'currentColor' : 'none'} />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ '--pct': `${pct}%` } as CSSProperties}
      />
    </div>
  )
}

export function OptionControl({
  label,
  value,
  def,
  onChange,
}: {
  label: string
  value: number
  def: ParamDef
  onChange: (value: number) => void
}) {
  const options = def.options ?? []
  if (options.length > 4) {
    return (
      <div className="control">
        <div className="control-top">
          <label>{label}</label>
          <output>{options.find((o) => o.value === value)?.label}</output>
        </div>
        <select className="select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>
    )
  }
  return (
    <div className="control">
      <div className="control-top">
        <label>{label}</label>
      </div>
      <div className="segmented" role="group">
        {options.map((o) => (
          <button key={o.value} className={o.value === value ? 'active' : ''} onClick={() => onChange(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
  hint?: string
}) {
  return (
    <button className={`toggle-row ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}>
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <span className="switch">
        <i />
      </span>
    </button>
  )
}

export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  suffix,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  suffix?: string
}) {
  return (
    <label className="number-field">
      <span>{label}</span>
      <span className="number-input-wrap">
        <input
          type="number"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(e) => {
            const n = Number(e.target.value)
            if (Number.isFinite(n)) onChange(Math.max(min, Math.min(max, n)))
          }}
        />
        {suffix && <i>{suffix}</i>}
      </span>
    </label>
  )
}
