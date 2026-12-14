import { useState, type CSSProperties } from 'react'
import { ChevronDown, Diamond, Play, Pause, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { EngineId, ParamMap, TimelineState } from '../studio/types'
import { ENGINE_MAP } from '../studio/catalog'
import { trackKey } from '../studio/defaults'
import { addKeyframe, clearTrack, removeKeyframe } from '../studio/timeline'
import { NumberField } from './ui'

export function TimelinePanel({
  open,
  engineId,
  params,
  timeline,
  playhead,
  running,
  onOpenChange,
  onTimelineChange,
  onPlayhead,
  onToggleRunning,
  canAnimate,
}: {
  open: boolean
  engineId: EngineId
  params: ParamMap
  timeline: TimelineState
  playhead: number
  running: boolean
  onOpenChange: (open: boolean) => void
  onTimelineChange: (timeline: TimelineState) => void
  onPlayhead: (t: number) => void
  onToggleRunning: () => void
  canAnimate: boolean
}) {
  const [hovered, setHovered] = useState<string | null>(null)
  const meta = ENGINE_MAP[engineId]
  const rows = meta.params
    .filter((def) => !def.options)
    .map((def) => ({ def, key: trackKey(engineId, def.key), frames: timeline.tracks[trackKey(engineId, def.key)] ?? [] }))
    .filter((row) => row.frames.length > 0)
  const extraRows = Object.keys(timeline.tracks)
    .filter((key) => key.startsWith(`${engineId}.`) && !rows.some((r) => r.key === key))
    .map((key) => ({ def: { key: key.slice(key.indexOf('.') + 1), label: key.slice(key.indexOf('.') + 1) }, key, frames: timeline.tracks[key] ?? [] }))
  const allRows = [...rows, ...extraRows]
  const pct = timeline.duration > 0 ? (playhead / timeline.duration) * 100 : 0

  const setDuration = (duration: number) => {
    const tracks: TimelineState['tracks'] = {}
    for (const [key, frames] of Object.entries(timeline.tracks)) {
      tracks[key] = frames
        .filter((f) => f.t <= duration)
        .map((f) => ({ ...f, t: Math.min(f.t, duration) }))
      if (!tracks[key].length) delete tracks[key]
    }
    onTimelineChange({ ...timeline, duration, tracks })
    onPlayhead(Math.min(playhead, duration))
  }

  return (
    <div className={`timeline-panel ${open ? 'open' : ''}`}>
      <div className="timeline-head">
        <button className="timeline-toggle" onClick={() => onOpenChange(!open)}>
          <ChevronDown size={13} className="chev" />
          <span>ANIMATION</span>
          <small>{Object.keys(timeline.tracks).filter((k) => k.startsWith(`${engineId}.`)).length} tracks</small>
        </button>
        <div className="timeline-controls">
          <button
            className={`mini-toggle ${timeline.animate ? 'on' : ''}`}
            onClick={() => onTimelineChange({ ...timeline, animate: !timeline.animate })}
            title="Animate parameters and loop time-based engines"
          >
            Animate
          </button>
          <button
            className={`mini-toggle ${timeline.loop ? 'on' : ''}`}
            onClick={() => onTimelineChange({ ...timeline, loop: !timeline.loop })}
            title="Loop the timeline"
          >
            Loop
          </button>
          <span className="mono timeline-time">
            {playhead.toFixed(2)} / {timeline.duration.toFixed(0)}s
          </span>
          <button className="mini-btn" onClick={onToggleRunning} title={running ? 'Pause' : 'Play'}>
            {running ? <Pause size={11} /> : <Play size={11} />}
          </button>
          {allRows.length > 0 && (
            <button
              className="mini-btn"
              onClick={() => {
                if (window.confirm('Clear all keyframes for this project?')) {
                  onTimelineChange({ ...timeline, tracks: {} })
                }
              }}
              title="Clear all tracks"
            >
              <RotateCcw size={11} />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="timeline-body">
          <div className="timeline-topline">
            <div className="timeline-ruler">
              <input
                type="range"
                min={0}
                max={timeline.duration}
                step={0.01}
                value={Math.min(playhead, timeline.duration)}
                onChange={(e) => onPlayhead(Number(e.target.value))}
                style={{ '--pct': `${pct}%` } as CSSProperties}
              />
              <div className="ruler-marks">
                {Array.from({ length: 7 }, (_, i) => (
                  <span key={i} style={{ left: `${(i / 6) * 100}%` }}>
                    {((i / 6) * timeline.duration).toFixed(0)}s
                  </span>
                ))}
              </div>
              <div className="playhead-line" style={{ left: `${pct}%` }} />
            </div>
            <div className="timeline-meta">
              <NumberField label="Duration" value={timeline.duration} min={2} max={120} onChange={setDuration} suffix="s" />
              {!canAnimate && <span className="warn-note">Not loop-safe</span>}
            </div>
          </div>

          {allRows.length === 0 ? (
            <div className="timeline-empty">
              <Diamond size={16} />
              <div>
                <strong>No keyframes yet</strong>
                <p>
                  Click the diamond beside any parameter to capture its current value at the playhead. Add another
                  later, then enable <b>Animate</b>.
                </p>
              </div>
              <button
                className="btn small"
                onClick={() => {
                  const speed = params.speed ?? 1
                  onTimelineChange(addKeyframe(timeline, engineId, 'speed', speed, playhead))
                }}
              >
                <Plus size={12} /> Animate speed
              </button>
            </div>
          ) : (
            <div className="track-list">
              {allRows.map((row) => {
                const frames = row.frames
                return (
                  <div className="track-row" key={row.key} onMouseEnter={() => setHovered(row.key)} onMouseLeave={() => setHovered(null)}>
                    <div className="track-label">
                      <span>{row.def.label}</span>
                      <div className="track-label-actions">
                        <button
                          className="mini-btn"
                          title="Add keyframe at playhead"
                          onClick={() =>
                            onTimelineChange(
                              addKeyframe(
                                timeline,
                                engineId,
                                row.key.slice(row.key.indexOf('.') + 1),
                                params[row.key.slice(row.key.indexOf('.') + 1)] ?? 0,
                                playhead,
                              ),
                            )
                          }
                        >
                          <Plus size={10} />
                        </button>
                        <button
                          className="mini-btn"
                          title="Remove track"
                          onClick={() => onTimelineChange(clearTrack(timeline, row.key))}
                        >
                          <Trash2 size={10} />
                        </button>
                      </div>
                    </div>
                    <div className="track-lane">
                      <div className="track-line" />
                      <div className="track-playhead" style={{ left: `${pct}%` }} />
                      {frames.map((frame) => (
                        <button
                          key={frame.id}
                          className={`keyframe ${hovered === row.key ? 'show-value' : ''}`}
                          style={{ left: `${(frame.t / timeline.duration) * 100}%` }}
                          title={`${frame.t.toFixed(2)}s · ${frame.v.toFixed(3)}  (shift-click to delete)`}
                          onClick={(e) => {
                            if (e.shiftKey) {
                              onTimelineChange(removeKeyframe(timeline, row.key, frame.id))
                            } else {
                              onPlayhead(frame.t)
                            }
                          }}
                        >
                          <Diamond size={9} fill="currentColor" />
                          <span className="keyframe-value">{frame.v.toFixed(2)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )
              })}
              <div className="timeline-foot">
                <span><Diamond size={9} /> Shift-click a keyframe to delete it.</span>
                <span>Linear-smooth interpolation</span>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
