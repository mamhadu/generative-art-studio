import { useRef } from 'react'
import {
  Camera,
  Check,
  CircleHelp,
  Download,
  FileJson,
  Film,
  FolderOpen,
  Image,
  MonitorPlay,
  Radio,
  RefreshCw,
  Share2,
  Square,
  Timer,
  Trash2,
  Video,
} from 'lucide-react'
import type { CaptureSize, RecordingSettings } from '../studio/types'
import type { RecordResult } from '../studio/recorder'
import { formatBytes, formatTime } from '../studio/defaults'
import { NumberField, RangeControl, Section, Toggle } from './ui'

export type RecordState = 'idle' | 'countdown' | 'recording' | 'processing'

export type ExportState = {
  active: boolean
  progress: number
  total: number
  cancelled: boolean
} | null

const RESOLUTIONS = [
  { label: '720p', value: 720 },
  { label: '1080p', value: 1080 },
  { label: '1440p', value: 1440 },
  { label: '4K', value: 2160 },
]

const FPS = [24, 30, 60]

export function CapturePanel({
  recSettings,
  onRecSettings,
  recState,
  onStartRecording,
  onStopRecording,
  elapsed,
  lastRecording,
  onSaveLast,
  onDiscardLast,
  exportState,
  onExportSequence,
  onCancelExport,
  onScreenshot,
  onExportProject,
  onImportProject,
  onShare,
  onResetSeed,
  seed,
  captureSize,
  mime,
  onHelp,
  recordingSupported,
  canCapture,
  audioActive,
  audioFileName,
  initialAudioNote,
}: {
  recSettings: RecordingSettings
  onRecSettings: (next: RecordingSettings) => void
  recState: RecordState
  onStartRecording: () => void
  onStopRecording: () => void
  elapsed: number
  lastRecording: RecordResult | null
  onSaveLast: () => void
  onDiscardLast: () => void
  exportState: ExportState
  onExportSequence: () => void
  onCancelExport: () => void
  onScreenshot: () => void
  onExportProject: () => void
  onImportProject: (file: File) => void
  onShare: () => void
  onResetSeed: () => void
  seed: number
  captureSize: CaptureSize
  mime: string
  onHelp: () => void
  recordingSupported: boolean
  canCapture: boolean
  audioActive: boolean
  audioFileName: string
  initialAudioNote: string
}) {
  const projectRef = useRef<HTMLInputElement>(null)
  const fpsFrames = Math.round(recSettings.fps * recSettings.duration)
  const codecLabel = mime.includes('vp9')
    ? 'WebM · VP9'
    : mime.includes('vp8')
      ? 'WebM · VP8'
      : mime.includes('mp4')
        ? 'MP4 · H.264'
        : 'WebM'
  const frameLimit = recSettings.height >= 2160 ? 90 : recSettings.height >= 1440 ? 180 : recSettings.height >= 1080 ? 360 : 600

  return (
    <>
      <div className="right-section-title">
        <span><Radio size={13} /> Capture studio</span>
        <span className={`status-pill ${recState === 'recording' ? 'rec' : recState === 'processing' ? 'warn' : ''}`}>
          {recState === 'recording' ? 'REC' : recState === 'processing' ? 'ENCODING' : 'READY'}
        </span>
      </div>

      <Section title="Video recording" defaultOpen>
        <div className={`record-banner ${recState === 'recording' ? 'live' : ''}`}>
          <div className="record-banner-left">
            <span className="rec-dot" />
            <div>
              <strong>{recState === 'recording' ? 'Recording canvas' : 'Canvas capture'}</strong>
              <small>
                {recState === 'recording'
                  ? `${formatTime(elapsed)} · ${recSettings.fps} fps`
                  : 'No UI · post FX included'}
              </small>
            </div>
          </div>
          <strong className="record-time">{recState === 'recording' ? formatTime(elapsed) : '00:00.0'}</strong>
        </div>

        <div className="option-row">
          <div className="option-label">Resolution</div>
          <div className="segmented solid">
            {RESOLUTIONS.map((r) => (
              <button
                key={r.value}
                className={recSettings.height === r.value ? 'active' : ''}
                onClick={() => onRecSettings({ ...recSettings, height: r.value })}
                disabled={recState === 'recording'}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        <div className="option-row">
          <div className="option-label">Frame rate</div>
          <div className="segmented solid">
            {FPS.map((f) => (
              <button
                key={f}
                className={recSettings.fps === f ? 'active' : ''}
                onClick={() => onRecSettings({ ...recSettings, fps: f })}
                disabled={recState === 'recording'}
              >
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="option-row two">
          <NumberField
            label="Duration"
            value={recSettings.duration}
            min={1}
            max={300}
            step={1}
            suffix="s"
            onChange={(v) => onRecSettings({ ...recSettings, duration: v })}
          />
          <label className="number-field">
            <span>Countdown</span>
            <select
              className="select compact"
              value={recSettings.countdown}
              onChange={(e) => onRecSettings({ ...recSettings, countdown: Number(e.target.value) })}
            >
              <option value={0}>Off</option>
              <option value={3}>3 s</option>
              <option value={5}>5 s</option>
            </select>
          </label>
        </div>
        <div className="capture-meta">
          <span><MonitorPlay size={12} /> {captureSize.width} × {captureSize.height}</span>
          <span><Film size={12} /> {codecLabel}</span>
        </div>
        <div className="capture-warning">
          Capture is framed at 16:9. Auto-stop ends the recording after the duration.
        </div>

        <Toggle
          label="Record show audio"
          hint={
            audioActive
              ? `Mixes active audio${audioFileName ? ` · ${audioFileName}` : ''} into the video`
              : 'No active audio input yet — start a source in FX to embed sound'
          }
          checked={recSettings.captureAudio}
          onChange={(v) => {
            if (recState === 'idle') onRecSettings({ ...recSettings, captureAudio: v })
          }}
        />
        {recSettings.captureAudio && (
          <RangeControl
            label="Audio sync offset (delay audio in recording)"
            value={recSettings.audioOffsetMs}
            min={0}
            max={2000}
            step={10}
            unit="ms"
            onChange={(v) => {
              if (recState === 'idle') onRecSettings({ ...recSettings, audioOffsetMs: v })
            }}
          />
        )}
        <div className="hint-text">
          {audioActive
            ? 'Audio is tapped straight from the live analyser (file, mic or system audio) and muxed with the canvas video. Silence between tracks is preserved.'
            : 'Start a file, microphone or system-audio source in FX first. The tap works even if audio modulation is switched off.'}
        </div>

        {recState === 'idle' && (
          <button type="button" className="btn record wide" onClick={onStartRecording} disabled={!recordingSupported || !canCapture}>
            <span className="rec-dot" /> Start recording
          </button>
        )}
        {recState === 'countdown' && (
          <button type="button" className="btn record wide" onClick={onStopRecording}>
            <Square size={12} /> Cancel countdown
          </button>
        )}
        {recState === 'recording' && (
          <button className="btn stop wide" onClick={onStopRecording}>
            <Square size={12} fill="currentColor" /> Stop & encode
          </button>
        )}
        {recState === 'processing' && (
          <button className="btn wide" disabled>
            <Timer size={13} /> Encoding video…
          </button>
        )}
        {!recordingSupported && <div className="inline-error">Video recording is unavailable in this browser.</div>}

        {lastRecording && (
          <div className="last-recording">
            <video src={lastRecording.url} controls muted playsInline />
            <div className="last-meta">
              <div>
                <strong>{lastRecording.width}×{lastRecording.height}</strong>
                <span>{lastRecording.fps} fps · {lastRecording.seconds.toFixed(1)} s · {formatBytes(lastRecording.blob.size)}</span>
              </div>
              <div className="last-actions">
                <button className="btn primary icon" onClick={onSaveLast} title="Save video"><Download size={13} /></button>
                <button className="btn ghost icon" onClick={onDiscardLast} title="Discard"><Trash2 size={13} /></button>
              </div>
            </div>
          </div>
        )}
      </Section>

      <Section title="Stills & frame sequences" defaultOpen={false}>
        <button className="btn wide" onClick={onScreenshot} disabled={!canCapture}>
          <Image size={13} /> Export PNG still · {captureSize.height}p
        </button>
        <div className="capture-meta">
          <span><Video size={12} /> {fpsFrames} frames · {recSettings.duration}s @ {recSettings.fps}fps</span>
          <span>ZIP</span>
        </div>
        <button
          className="btn wide"
          onClick={onExportSequence}
          disabled={!!exportState || !canCapture || fpsFrames > frameLimit}
        >
          <Camera size={13} /> Render PNG sequence (.zip)
        </button>
        {fpsFrames > frameLimit && (
          <div className="inline-error">
            {fpsFrames} frames is too many for this resolution. Lower the duration or frame rate (safe limit ≈ {frameLimit}).
          </div>
        )}
        {exportState?.active && (
          <div className="export-progress">
            <div className="export-bar"><i style={{ width: `${(exportState.progress / exportState.total) * 100}%` }} /></div>
            <div className="export-line">
              <span>Rendering frame {exportState.progress} / {exportState.total}</span>
              <button className="mini-btn" onClick={onCancelExport}>Cancel</button>
            </div>
          </div>
        )}
        <div className="hint-text">
          Frame sequences use a fixed timestep and restart from the current seed, so the result is deterministic and
          repeatable. Shader engines render natively at the chosen resolution.
        </div>
      </Section>

      <Section title="Project" defaultOpen={false}>
        <div className="project-actions">
          <button className="btn" onClick={onShare}><Share2 size={13} /> Copy link</button>
          <button className="btn" onClick={onExportProject}><FileJson size={13} /> Save JSON</button>
          <button className="btn" onClick={() => projectRef.current?.click()}><FolderOpen size={13} /> Load JSON</button>
          <button className="btn" onClick={onResetSeed}><RefreshCw size={13} /> New seed</button>
          <input
            ref={projectRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) onImportProject(file)
              e.target.value = ''
            }}
          />
        </div>
        <div className="seed-line">
          <span>Seed</span>
          <strong className="mono">{seed}</strong>
          <Check size={11} />
        </div>
        <div className="hint-text">
          A project captures the engine, seed, parameters, palette, post FX, audio mappings, show/deck setup, MIDI
          mappings and animation keyframes. Share links reopen the same setup — but not your music file. After
          opening a shared link, load your own track in FX → Audio file to restart reactivity.
        </div>
        {initialAudioNote && <div className="inline-note">{initialAudioNote}</div>}
      </Section>

      <button className="btn ghost wide" onClick={onHelp}>
        <CircleHelp size={13} /> Shortcuts & about
      </button>
      <div className="support-note">
        {recSettings.duration === 0 ? 'Duration 0 is manual.' : 'Recording stops automatically.'} MP4 (H.264) is
        used only when the browser offers it natively; otherwise recording falls back to WebM (VP9/VP8). Audio is
        embedded when “Record show audio” is on and an input is running. The active show is autosaved locally.
      </div>
    </>
  )
}
