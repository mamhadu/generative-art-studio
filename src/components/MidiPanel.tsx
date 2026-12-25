import { useMemo, useState } from 'react'
import { Activity, Cable, Keyboard, Plug, SlidersHorizontal, Trash2, Unplug, X } from 'lucide-react'
import type { EngineId, MidiBinding, MidiTarget } from '../studio/types'
import {
  isParamMidiTarget,
  midiTargetLabel,
  midiTargetOptions,
  type MidiInputInfo,
} from '../studio/midi'
import type { MidiController } from '../hooks/useMidi'
import { Section } from './ui'

type TypeChoice = 'auto' | 'cc' | 'note'

function targetKey(target: MidiTarget): string {
  if (target.kind === 'param') return `param:${target.engineId}:${target.param}`
  if (target.kind === 'setting') return `setting:${target.setting}`
  if (target.kind === 'action') return `action:${target.action}`
  return `preset:${target.presetId}`
}

function bindingBadge(binding: MidiBinding): string {
  const kind = binding.type === 'cc' ? 'CC' : 'Note'
  const channel = binding.channel === -1 ? 'ch any' : `ch ${binding.channel + 1}`
  return `${kind} ${binding.number} · ${channel}`
}

function inputLabel(input: MidiInputInfo): string {
  return input.manufacturer ? `${input.manufacturer} ${input.name}` : input.name
}

export function MidiPanel({
  controller,
  bindings,
  onBindingsChange,
  engineId,
}: {
  controller: MidiController
  bindings: MidiBinding[]
  onBindingsChange: (bindings: MidiBinding[]) => void
  engineId: EngineId
}) {
  const [selectedKey, setSelectedKey] = useState<string>(() => `param:${engineId}:paletteShift`)
  const [typeChoice, setTypeChoice] = useState<TypeChoice>('auto')
  const [autoOverride, setAutoOverride] = useState(true)

  const optionGroups = useMemo(() => midiTargetOptions(engineId), [engineId])
  const allTargets = useMemo(() => optionGroups.flatMap((group) => group.targets), [optionGroups])

  const selectedOption =
    allTargets.find((option) => targetKey(option.value) === selectedKey) ??
    allTargets.find((option) => targetKey(option.value) === `param:${engineId}:paletteShift`) ??
    allTargets[0]
  const selectedTarget: MidiTarget = selectedOption?.value ?? { kind: 'param', engineId, param: 'paletteShift' }
  const selectedIsParam = isParamMidiTarget(selectedTarget)
  const selectedIsContinuous = selectedTarget.kind === 'param' || selectedTarget.kind === 'setting'

  const handleLearn = () => {
    const inputType: 'cc' | 'note' | undefined =
      typeChoice === 'auto' ? (selectedIsContinuous ? 'cc' : undefined) : typeChoice
    controller.learn({
      target: selectedTarget,
      autoOverride: selectedIsParam ? autoOverride : false,
      inputType,
    })
  }

  const setOverride = (binding: MidiBinding, checked: boolean) => {
    onBindingsChange(
      bindings.map((b) =>
        b.id === binding.id ? { ...b, autoOverride: isParamMidiTarget(b.target) ? checked : false } : b,
      ),
    )
  }

  const removeBinding = (id: string) => {
    onBindingsChange(bindings.filter((b) => b.id !== id))
  }

  const connectedLabel = !controller.supported
    ? 'Unsupported'
    : controller.connected
      ? controller.inputs.length > 0
        ? `Connected · ${controller.inputs.length} input${controller.inputs.length === 1 ? '' : 's'}`
        : 'Connected · no inputs'
      : 'Not connected'

  return (
    <div className="midi-panel">
      <div className="right-section-title">
        <span>
          <Cable size={13} /> MIDI control
        </span>
        <span
          className={`status-pill ${controller.connected ? 'on' : controller.supported ? '' : 'warn'}`}
        >
          {connectedLabel}
        </span>
      </div>

      <Section title="Controller" defaultOpen>
        <div className="midi-connect-row">
          <button
            className={`btn small ${controller.connected ? 'ghost' : 'primary'}`}
            onClick={() => {
              if (controller.connected) controller.disconnect()
              else void controller.connect()
            }}
            disabled={!controller.supported || controller.connecting}
            title={!controller.supported ? 'Web MIDI is not available in this browser' : undefined}
          >
            {controller.connected ? <Unplug size={12} /> : <Plug size={12} />}
            {controller.connecting ? 'Connecting…' : controller.connected ? 'Disconnect' : 'Connect'}
          </button>
          {controller.connected && controller.activity && (
            <span className="midi-activity mono">
              <Activity size={11} /> {controller.activity.type === 'cc' ? 'CC' : 'Note'} {controller.activity.number} · ch{' '}
              {controller.activity.channel + 1} · {controller.activity.value}
            </span>
          )}
        </div>

        {!controller.supported && (
          <div className="hint-text">
            Web MIDI requires a Chromium-based browser (Chrome, Edge, Opera) over HTTPS or localhost.
          </div>
        )}
        {controller.error && <div className="inline-error">{controller.error}</div>}

        {controller.connected &&
          (controller.inputs.length > 0 ? (
            <div className="midi-inputs">
              {controller.inputs.map((input) => (
                <div className="midi-input" key={input.id}>
                  <span className="midi-input-name">{inputLabel(input)}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="hint-text">
              No MIDI inputs detected. Plug in a controller and it will appear here automatically.
            </div>
          ))}

        {controller.learning && (
          <div className="midi-learning">
            <div className="midi-learning-head">
              <span className="live-dot" />
              <strong>Waiting for MIDI… move a knob or press a pad</strong>
            </div>
            <div className="hint-text">
              Target: <b>{midiTargetLabel(controller.learning.target)}</b>
              {controller.learning.inputType === 'cc'
                ? ' · listening for CC only'
                : controller.learning.inputType === 'note'
                  ? ' · listening for notes only'
                  : ' · listening for any message'}
            </div>
            <button className="btn small ghost" onClick={controller.cancelLearn}>
              <X size={12} /> Cancel
            </button>
          </div>
        )}
      </Section>

      <Section
        title={`Add mapping${bindings.length ? ` (${bindings.length})` : ''}`}
        defaultOpen
        right={
          bindings.length > 0 ? (
            <button className="mini-btn" onClick={() => onBindingsChange([])}>
              Clear all
            </button>
          ) : undefined
        }
      >
        <div className="midi-form">
          <label className="midi-field">
            <span>Target</span>
            <select
              className="select"
              value={selectedOption ? targetKey(selectedOption.value) : ''}
              onChange={(e) => setSelectedKey(e.target.value)}
            >
              {optionGroups.map((group) => (
                <optgroup key={group.group} label={group.group}>
                  {group.targets.map((option) => {
                    const key = targetKey(option.value)
                    return (
                      <option key={key} value={key}>
                        {option.label}
                      </option>
                    )
                  })}
                </optgroup>
              ))}
            </select>
          </label>

          <div className="midi-form-row">
            <label className="midi-field">
              <span>Input</span>
              <select
                className="select"
                value={typeChoice}
                onChange={(e) => setTypeChoice(e.target.value as TypeChoice)}
              >
                <option value="auto">Auto</option>
                <option value="cc">CC knob / fader</option>
                <option value="note">Note pad / key</option>
              </select>
            </label>

            {selectedIsParam && (
              <label
                className="midi-check"
                title="Moving the mapped control turns this parameter’s audio Auto off"
              >
                <input
                  type="checkbox"
                  checked={autoOverride}
                  onChange={(e) => setAutoOverride(e.target.checked)}
                />
                <span>Override auto</span>
              </label>
            )}
          </div>

          <div className="hint-text">
            {typeChoice === 'auto'
              ? selectedIsContinuous
                ? 'Auto listens for the next CC knob or fader message.'
                : 'Auto listens for the next pad hit (note). Pick CC or Note to restrict it.'
              : typeChoice === 'cc'
                ? 'Listening for the next CC knob or fader message.'
                : 'Listening for the next note-on pad hit.'}
            {selectedIsParam && autoOverride
              ? ' Moving the mapped control turns this parameter’s audio Auto off automatically.'
              : ''}
          </div>

          <button
            className="btn small primary wide"
            onClick={handleLearn}
            disabled={!controller.connected || controller.learning !== null}
          >
            <Cable size={12} /> {controller.learning ? 'Learning…' : 'Learn'}
          </button>
          {!controller.connected && controller.supported && (
            <div className="hint-text">Connect a controller above to start learning.</div>
          )}
        </div>

        <div className="midi-templates">
          <button
            className="mini-btn"
            onClick={() =>
              controller.learn({
                target: { kind: 'setting', setting: 'masterIntensity' },
                autoOverride: false,
                inputType: 'cc',
              })
            }
            disabled={!controller.connected || controller.learning !== null}
          >
            <SlidersHorizontal size={11} /> Learn next knob → Master intensity
          </button>
          <button
            className="mini-btn"
            onClick={() =>
              controller.learn({
                target: { kind: 'action', action: 'blackout' },
                autoOverride: false,
                inputType: 'note',
              })
            }
            disabled={!controller.connected || controller.learning !== null}
          >
            <Keyboard size={11} /> Learn next pad → Blackout
          </button>
        </div>

        <div className="hint-text">
          CC knobs and faders continuously adjust their target; note pads trigger actions and presets. When a
          mapped parameter has Override auto on, moving its control turns that parameter’s audio Auto off
          automatically.
        </div>

        {bindings.length === 0 ? (
          <div className="midi-empty">
            No mappings yet. Pick a target, press Learn, then move a knob or hit a pad.
          </div>
        ) : (
          <div className="midi-bindings">
            {bindings.map((binding) => (
              <div className="midi-binding" key={binding.id}>
                <div className="midi-binding-info">
                  <span className="midi-badge mono">{bindingBadge(binding)}</span>
                  <span className="midi-target">{midiTargetLabel(binding.target)}</span>
                </div>
                <div className="midi-binding-actions">
                  {isParamMidiTarget(binding.target) && (
                    <label
                      className={`midi-override ${binding.autoOverride ? 'on' : ''}`}
                      title="Moving the mapped control turns this parameter’s audio Auto off"
                    >
                      <input
                        type="checkbox"
                        checked={binding.autoOverride}
                        onChange={(e) => setOverride(binding, e.target.checked)}
                      />
                      <span>Override auto</span>
                    </label>
                  )}
                  <button
                    className="mini-btn"
                    title="Remove mapping"
                    aria-label={`Remove mapping to ${midiTargetLabel(binding.target)}`}
                    onClick={() => removeBinding(binding.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Section>
    </div>
  )
}
