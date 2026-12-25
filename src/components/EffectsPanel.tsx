import { useRef } from 'react'
import { AudioWaveform, Film, Mic, MonitorPlay, Music, Square, Sparkles, Upload } from 'lucide-react'
import type { AudioLevels, AudioSettings, PostParams } from '../studio/types'
import { RangeControl, Section, Toggle } from './ui'

const POST_DEFS: { key: keyof PostParams; label: string; min: number; max: number; step: number }[] = [
  { key: 'bloom', label: 'Bloom', min: 0, max: 1, step: 0.01 },
  { key: 'grain', label: 'Film grain', min: 0, max: 0.4, step: 0.005 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.01 },
  { key: 'chromatic', label: 'Chromatic fringe', min: 0, max: 1, step: 0.01 },
  { key: 'scanlines', label: 'Scanlines', min: 0, max: 1, step: 0.01 },
  { key: 'brightness', label: 'Brightness', min: 0.4, max: 1.8, step: 0.01 },
  { key: 'contrast', label: 'Contrast', min: 0.4, max: 2, step: 0.01 },
]

export function EffectsPanel({
  post,
  onPostChange,
  audio,
  levels,
  audioBusy,
  audioError,
  onAudioChange,
  onMic,
  onFile,
  onSystem,
  onStopAudio,
  onResetPost,
}: {
  post: PostParams
  onPostChange: (key: keyof PostParams, value: number) => void
  audio: AudioSettings
  levels: AudioLevels
  audioBusy: boolean
  audioError: string
  onAudioChange: <K extends keyof AudioSettings>(key: K, value: AudioSettings[K]) => void
  onMic: () => void
  onFile: (file: File) => void
  onSystem: () => void
  onStopAudio: () => void
  onResetPost: () => void
}) {
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <>
      <div className="right-section-title">
        <span><Film size={13} /> Post processing</span>
        <button className="mini-btn" onClick={onResetPost}>Reset</button>
      </div>
      <Section title="Film look" defaultOpen>
        {POST_DEFS.map((def) => (
          <RangeControl
            key={def.key}
            label={def.label}
            value={post[def.key]}
            min={def.min}
            max={def.max}
            step={def.step}
            onChange={(v) => onPostChange(def.key, v)}
          />
        ))}
        <div className="hint-text">Post FX are composited into stills, video and frame exports.</div>
      </Section>

      <div className="right-section-title">
        <span><AudioWaveform size={13} /> Audio reactive</span>
        <span className={`status-pill ${levels.active ? 'on' : ''}`}>{levels.active ? 'LIVE' : 'OFF'}</span>
      </div>
      <Section title="Input" defaultOpen>
        <div className="audio-source-row">
          <button className="btn" onClick={onMic} disabled={audioBusy}>
            <Mic size={13} /> {audioBusy ? 'Waiting…' : 'Microphone'}
          </button>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={audioBusy}>
            <Music size={13} /> Audio file
          </button>
          <button className="btn" onClick={onSystem} disabled={audioBusy} title="Capture tab or system audio (Chrome/Edge)">
            <MonitorPlay size={13} /> System audio
          </button>
          <button className="btn ghost icon" onClick={onStopAudio} disabled={!levels.active} title="Stop audio input">
            <Square size={12} />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onFile(file)
              e.target.value = ''
            }}
          />
        </div>
        {audio.fileName && <div className="file-name"><Music size={11} /> {audio.fileName}</div>}
        {audioError && <div className="inline-error">{audioError}</div>}
        <div className="fx-tempo mono">
          <span className={`status-pill ${levels.tempoLocked ? 'on' : ''}`}>
            {audio.manualBpm > 0 ? 'MANUAL' : levels.tempoLocked ? 'LOCKED' : 'TEMPO —'}
          </span>
          <strong>{levels.tempoLocked ? `${levels.bpm.toFixed(1)} BPM` : 'waiting for beat'}</strong>
          {levels.tempoLocked && <span>bar {levels.barCount + 1} · beat {(levels.beatCount % 4) + 1}/4</span>}
        </div>
        <div className="audio-meters">
          {(['level', 'bass', 'mid', 'treble', 'gate'] as const).map((band) => (
            <div key={band} className="meter">
              <span>{band}</span>
              <span className="meter-track"><i style={{ width: `${Math.round(levels[band] * 100)}%` }} /></span>
            </div>
          ))}
        </div>
        <Toggle
          label="Use audio modulation"
          hint="Silence fades the screen to black while on"
          checked={audio.enabled}
          onChange={(v) => onAudioChange('enabled', v)}
        />
      </Section>
      <Section title="Mapping" defaultOpen={false}>
        <RangeControl
          label="Input gain"
          value={audio.gain}
          min={0.1}
          max={2}
          step={0.05}
          onChange={(v) => onAudioChange('gain', v)}
        />
        <RangeControl
          label="Level → speed"
          value={audio.mapSpeed}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => onAudioChange('mapSpeed', v)}
        />
        <RangeControl
          label="Bass → strength"
          value={audio.mapStrength}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => onAudioChange('mapStrength', v)}
        />
        <RangeControl
          label="Mid → scale"
          value={audio.mapScale}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => onAudioChange('mapScale', v)}
        />
        <RangeControl
          label="Treble → colour"
          value={audio.mapShift}
          min={0}
          max={1.5}
          step={0.05}
          onChange={(v) => onAudioChange('mapShift', v)}
        />
        <div className="hint-text">
          Visualizer mode: while modulation is on, tagged parameters auto-adjust to the music and the picture
          follows the GATE meter — sound brings the graphics up, silence fades the screen to black.{' '}
          <Sparkles size={11} /> Uncheck a parameter's Auto box in Controls to override it manually.
        </div>
      </Section>
      <div className="audio-disclaimer">
        <Upload size={12} /> Audio is analysed locally — never uploaded. System audio needs Chrome/Edge and the
        “Share audio” option. Tempo, beat sync, deck and drive live in the Show tab.
      </div>
    </>
  )
}
