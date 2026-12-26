import { useState } from 'react'
import {
  Activity,
  ArrowLeftRight,
  Camera,
  CircleHelp,
  Download,
  Film,
  Gamepad2,
  Layers,
  Maximize2,
  MonitorPlay,
  Music,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Timer,
  X,
  Zap,
} from 'lucide-react'
import type {
  AudioLevels,
  AudioSettings,
  DeckState,
  EngineId,
  MidiBinding,
  SceneState,
  ShowSettings,
  StudioSnapshot,
} from '../studio/types'
import { ENGINE_MAP, ENGINES, PRESETS } from '../studio/catalog'
import { PALETTES } from '../studio/palettes'
import { RangeControl, Section, Toggle } from './ui'
import { MidiPanel } from './MidiPanel'
import type { MidiController } from '../hooks/useMidi'

const PALETTE_BAR_OPTIONS = [0, 1, 2, 4, 8]
const SCENE_BAR_OPTIONS = [0, 2, 4, 8, 16]

function sceneLabel(scene: SceneState): string {
  const meta = ENGINE_MAP[scene.engineId]
  const preset = PRESETS.find(
    (p) =>
      p.engineId === scene.engineId &&
      p.seed === scene.seed &&
      p.paletteId === scene.paletteId,
  )
  return preset ? preset.name : `${meta.shortName} · seed ${scene.seed}`
}

function paletteName(id: string): string {
  return PALETTES.find((p) => p.id === id)?.name ?? id
}

export function ShowPanel({
  studio,
  levels,
  running,
  blackout,
  freeze,
  showMode,
  outputOpen,
  transitioning,
  transitionTarget,
  transitionProgress,
  installAvailable,
  onUpdateShow,
  onCaptureDeck,
  onLoadDeck,
  onFadeDeck,
  onDeckSettings,
  onAudioChange,
  onEngineDrive,
  onTapTempo,
  onToggleShowMode,
  onToggleBlackout,
  onToggleFreeze,
  onToggleOutput,
  onInstall,
  onNextScene,
  onPrevScene,
  onResetQueue,
  midiController,
  onMidiBindingsChange,
}: {
  studio: StudioSnapshot
  levels: AudioLevels
  running: boolean
  blackout: boolean
  freeze: boolean
  showMode: boolean
  outputOpen: boolean
  transitioning: boolean
  transitionTarget: 'a' | 'b' | null
  transitionProgress: number
  installAvailable: boolean
  onUpdateShow: (patch: Partial<ShowSettings>) => void
  onCaptureDeck: (side: 'a' | 'b') => void
  onLoadDeck: (side: 'a' | 'b') => void
  onFadeDeck: (side: 'a' | 'b') => void
  onDeckSettings: (patch: Partial<Pick<DeckState, 'transitionSec'>>) => void
  onAudioChange: <K extends keyof AudioSettings>(key: K, value: AudioSettings[K]) => void
  onEngineDrive: (engineId: EngineId, value: number) => void
  onTapTempo: () => void
  onToggleShowMode: () => void
  onToggleBlackout: () => void
  onToggleFreeze: () => void
  onToggleOutput: () => void
  onInstall: () => void
  onNextScene: () => void
  onPrevScene: () => void
  onResetQueue: () => void
  midiController: MidiController
  onMidiBindingsChange: (bindings: MidiBinding[]) => void
}) {
  const [queuePick, setQueuePick] = useState(PRESETS[0]?.id ?? '')
  const { show, deck, audio } = studio
  const bpm = levels.tempoLocked ? `${levels.bpm.toFixed(1)} BPM` : '— BPM'
  const barNumber = levels.active && levels.tempoLocked ? levels.barCount + 1 : 0
  const beatInBar = levels.active && levels.tempoLocked ? (levels.beatCount % 4) + 1 : 0
  const nextQueuePresetId = show.sceneQueue[show.sceneQueuePos % Math.max(1, show.sceneQueue.length)]
  const nextQueuePreset = PRESETS.find((p) => p.id === nextQueuePresetId)

  const addToQueue = () => {
    if (!queuePick) return
    onUpdateShow({ sceneQueue: [...show.sceneQueue, queuePick].slice(0, 32) })
  }

  const removeFromQueue = (index: number) => {
    const next = show.sceneQueue.filter((_, i) => i !== index)
    const pos = Math.min(show.sceneQueuePos, Math.max(0, next.length - 1))
    onUpdateShow({ sceneQueue: next, sceneQueuePos: pos })
  }

  const deckCards: { side: 'a' | 'b'; scene: SceneState; title: string }[] = [
    { side: 'a', scene: deck.a, title: 'Deck A' },
    { side: 'b', scene: deck.b, title: 'Deck B' },
  ]

  return (
    <>
      <div className="right-section-title">
        <span><Zap size={13} /> Live show</span>
        <span className={`status-pill ${showMode ? 'on' : ''}`}>{showMode ? 'SHOW' : 'STUDIO'}</span>
      </div>

      <Section title="Performance" defaultOpen>
        <div className="show-action-grid">
          <button type="button" className={`show-tile ${showMode ? 'active' : ''}`} onClick={onToggleShowMode} title="Show mode (H)" aria-label="Show mode">
            <Maximize2 size={15} />
            <span>{showMode ? 'Exit show' : 'Show mode'}</span>
          </button>
          <button type="button" className={`show-tile ${blackout ? 'danger' : ''}`} onClick={onToggleBlackout} title="Blackout (B)" aria-label="Blackout">
            <Square size={15} />
            <span>{blackout ? 'Blackout ON' : 'Blackout'}</span>
          </button>
          <button type="button" className={`show-tile ${freeze ? 'active' : ''}`} onClick={onToggleFreeze} title="Freeze (G)" aria-label="Freeze">
            <RefreshCw size={15} />
            <span>{freeze ? 'Frozen' : 'Freeze'}</span>
          </button>
          <button type="button" className={`show-tile ${outputOpen ? 'active' : ''}`} onClick={onToggleOutput} title="Second-screen output (O)" aria-label="Second-screen output">
            <MonitorPlay size={15} />
            <span>{outputOpen ? 'Output open' : 'Output window'}</span>
          </button>
        </div>
        <div className="show-button-row">
          <button className="btn small" onClick={onToggleOutput}>
            <MonitorPlay size={12} /> Clean stage output
          </button>
          <button className={`btn small ${installAvailable ? 'primary' : ''}`} onClick={onInstall}>
            <Download size={12} /> Install app
          </button>
        </div>
        <div className="hint-text">
          Show mode hides every panel and shows big scene pads over the canvas. Output opens a clean popup you can
          drag onto a projector or second monitor. Keys: <b>H</b> show, <b>B</b> blackout, <b>G</b> freeze,{' '}
          <b>O</b> output, <b>D</b> fade A↔B, <b>1–6</b> engines, <b>⇧1–9</b> presets.
        </div>
        <div className="show-state-line">
          <span className={`live-dot ${running && !freeze ? '' : 'paused'}`} />
          <span>{blackout ? 'BLACKOUT' : freeze ? 'FROZEN' : running ? 'RUNNING' : 'PAUSED'}</span>
          <span className="sep">·</span>
          <span>{levels.active ? 'AUDIO LIVE' : 'NO AUDIO'}</span>
          <span className="sep">·</span>
          <span>{(audio.masterIntensity * 100).toFixed(0)}% drive</span>
        </div>
      </Section>

      <Section title="Drive · intensity" defaultOpen={false}>
        <Toggle
          label="Use audio modulation"
          checked={audio.enabled}
          onChange={(v) => onAudioChange('enabled', v)}
          hint="Silence fades the screen to black while enabled"
        />
        <RangeControl
          label="Master auto intensity"
          value={audio.masterIntensity}
          min={0}
          max={2}
          step={0.05}
          unit="×"
          onChange={(v) => onAudioChange('masterIntensity', v)}
        />
        {ENGINES.map((engine) => (
          <RangeControl
            key={engine.id}
            label={`${engine.shortName} auto drive`}
            value={audio.autoDrive?.[engine.id] ?? 1}
            min={0}
            max={2}
            step={0.05}
            unit="×"
            onChange={(v) => onEngineDrive(engine.id, v)}
          />
        ))}
        <div className="hint-text">
          Master and per-engine multipliers scale every audio-driven parameter. Set an engine to 0× to keep it manual
          without disabling the show's audio analysis.
        </div>
      </Section>

      <Section title="Tempo · beat sync" defaultOpen>
        <div className="tempo-readout">
          <div className="tempo-main">
            <span className="eyebrow mono">TEMPO</span>
            <strong className="mono">{bpm}</strong>
            <span className={`status-pill ${levels.tempoLocked ? 'on' : ''}`}>
              {audio.manualBpm > 0 ? 'MANUAL' : levels.tempoLocked ? 'LOCKED' : 'LISTENING'}
            </span>
          </div>
          <div className="tempo-beat">
            <span className="beat-dot" style={{ transform: `scale(${0.75 + levels.beatPulse * 0.55})`, opacity: 0.35 + levels.beatPulse * 0.65 }} />
            <span className="mono">
              {levels.tempoLocked ? `BAR ${barNumber} · BEAT ${beatInBar}/4` : 'BAR — · BEAT —'}
            </span>
          </div>
          <div className="beat-bar"><i style={{ width: `${Math.min(100, levels.beatPhase * 100)}%` }} /></div>
        </div>
        <div className="show-button-row">
          <button className="btn small primary" onClick={onTapTempo}>
            <Timer size={12} /> Tap tempo
          </button>
          {audio.manualBpm > 0 && (
            <button className="btn small ghost" onClick={() => onAudioChange('manualBpm', 0)}>
              Back to auto
            </button>
          )}
        </div>
        <RangeControl
          label="Manual BPM (0 = auto detect)"
          value={audio.manualBpm}
          min={0}
          max={240}
          step={1}
          onChange={(v) => onAudioChange('manualBpm', v)}
        />
        <RangeControl
          label="Latency offset"
          value={audio.latencyMs}
          min={-300}
          max={300}
          step={10}
          unit="ms"
          onChange={(v) => onAudioChange('latencyMs', v)}
        />
        <div className="hint-text">
          Beats lock automatically in ~2–3 s of steady rhythm. Tap tempo overrides the estimate; latency offset nudges
          the beat grid earlier (−) or later (+) so visual hits line up with the sound.
        </div>
      </Section>

      <Section title="Scene deck · A/B crossfade" defaultOpen>
        <div className="deck-grid">
          {deckCards.map(({ side, scene, title }) => (
            <div className="deck-card" key={side}>
              <div className="deck-card-head">
                <strong>{title}</strong>
                <span className="mono">{ENGINE_MAP[scene.engineId].shortName}</span>
              </div>
              <div className="deck-scene-name">{sceneLabel(scene)}</div>
              <div className="deck-meta mono">
                <span>SEED {scene.seed}</span>
                <span>{paletteName(scene.paletteId)}</span>
              </div>
              <div className="deck-actions">
                <button className="mini-btn" onClick={() => onCaptureDeck(side)} title="Save current scene to this deck">
                  <Camera size={11} /> Capture
                </button>
                <button className="mini-btn" onClick={() => onLoadDeck(side)} title="Load this deck scene immediately">
                  <Play size={11} /> Load
                </button>
                <button
                  className="mini-btn accent"
                  onClick={() => onFadeDeck(side)}
                  disabled={transitioning}
                  title="Crossfade to this deck scene"
                >
                  <ArrowLeftRight size={11} /> Fade
                </button>
              </div>
            </div>
          ))}
        </div>
        <div className="deck-transition-row">
          <button
            className="btn small wide"
            onClick={() => {
              const targetDeck = deck.mix >= 0.5 ? 'a' : 'b'
              onFadeDeck(targetDeck)
            }}
            disabled={transitioning}
          >
            <RefreshCw size={12} />
            {transitioning
              ? `Fading to ${transitionTarget?.toUpperCase() ?? ''}… ${Math.round(transitionProgress * 100)}%`
              : 'Fade A ↔ B'}
          </button>
        </div>
        {transitioning && (
          <div className="export-bar"><i style={{ width: `${transitionProgress * 100}%` }} /></div>
        )}
        <RangeControl
          label="Crossfade duration"
          value={deck.transitionSec}
          min={0.2}
          max={10}
          step={0.1}
          unit="s"
          onChange={(v) => onDeckSettings({ transitionSec: v })}
        />
        <div className="hint-text">
          Capture the current engine/seed/params/palette into A or B, then Fade to cross-dissolve between them. Both
          engines keep simulating during the blend.
        </div>
      </Section>

      <Section title="Scene queue · musical changes" defaultOpen={false}>
        <div className="queue-controls">
          <span className="mono">NEXT</span>
          <strong>{nextQueuePreset?.name ?? '—'}</strong>
          <span className="mono queue-pos">
            {show.sceneQueue.length ? `${(show.sceneQueuePos % show.sceneQueue.length) + 1}/${show.sceneQueue.length}` : '0/0'}
          </span>
        </div>
        <div className="show-button-row">
          <button className="btn small" onClick={onPrevScene}><Play size={11} /> Prev</button>
          <button className="btn small primary" onClick={onNextScene}><Play size={12} /> Next scene</button>
        </div>
        <div className="queue-add-row">
          <select className="select" value={queuePick} onChange={(e) => setQueuePick(e.target.value)}>
            {PRESETS.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name} · {ENGINE_MAP[preset.engineId].shortName}
              </option>
            ))}
          </select>
          <button className="btn small" onClick={addToQueue}>Add</button>
        </div>
        {show.sceneQueue.length > 0 ? (
          <div className="queue-list">
            {show.sceneQueue.map((id, index) => {
              const preset = PRESETS.find((p) => p.id === id)
              const active = index === show.sceneQueuePos % show.sceneQueue.length
              return (
                <div className={`queue-item ${active ? 'active' : ''}`} key={`${id}-${index}`}>
                  <span className="mono queue-index">{String(index + 1).padStart(2, '0')}</span>
                  <span className="queue-name">{preset?.name ?? id}</span>
                  <button className="mini-btn" onClick={() => removeFromQueue(index)} title="Remove from queue">
                    <X size={11} />
                  </button>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="hint-text">Queue is empty. Add presets or use Reset queue.</div>
        )}
        <div className="show-button-row">
          <button className="mini-btn" onClick={onResetQueue}><RefreshCw size={11} /> Reset queue</button>
        </div>

        <div className="option-row">
          <div className="option-label">Auto scene every</div>
          <div className="segmented solid">
            {SCENE_BAR_OPTIONS.map((n) => (
              <button
                key={n}
                className={show.sceneBars === n ? 'active' : ''}
                onClick={() => onUpdateShow({ sceneBars: n })}
              >
                {n === 0 ? 'Off' : `${n} bars`}
              </button>
            ))}
          </div>
        </div>
        <div className="option-row">
          <div className="option-label">Palette cycle every</div>
          <div className="segmented solid">
            {PALETTE_BAR_OPTIONS.map((n) => (
              <button
                key={n}
                className={show.paletteBars === n ? 'active' : ''}
                onClick={() => onUpdateShow({ paletteBars: n })}
              >
                {n === 0 ? 'Off' : `${n}`}
              </button>
            ))}
          </div>
        </div>
        <div className="hint-text">
          Scene and palette changes land on bar lines from the live beat grid. Bar = 4 beats. Each queued scene loads
          as a smooth crossfade when tempo is locked.
        </div>
      </Section>

      <div className="show-midi-wrap">
        <MidiPanel
          controller={midiController}
          bindings={studio.midiBindings}
          onBindingsChange={onMidiBindingsChange}
          engineId={studio.engineId}
        />
      </div>
    </>
  )
}
