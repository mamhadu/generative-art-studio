import type { AudioLevels, AudioSettings, EngineId, ParamMap, TimelineState } from './types'
import { ENGINE_MAP } from './catalog'
import { clamp, newTrackFrame, trackKey } from './defaults'

export function addKeyframe(
  timeline: TimelineState,
  engineId: EngineId,
  param: string,
  value: number,
  time: number,
): TimelineState {
  const key = trackKey(engineId, param)
  const t = clamp(time, 0, timeline.duration)
  const existing = timeline.tracks[key] ?? []
  const filtered = existing.filter((f) => Math.abs(f.t - t) > 0.001)
  const frames = [...filtered, newTrackFrame(t, value)].sort((a, b) => a.t - b.t)
  return { ...timeline, animate: true, tracks: { ...timeline.tracks, [key]: frames } }
}

export function removeKeyframe(timeline: TimelineState, key: string, frameId: string): TimelineState {
  const frames = (timeline.tracks[key] ?? []).filter((f) => f.id !== frameId)
  const tracks = { ...timeline.tracks }
  if (frames.length) tracks[key] = frames
  else delete tracks[key]
  return { ...timeline, tracks }
}

export function moveKeyframe(timeline: TimelineState, key: string, frameId: string, t: number): TimelineState {
  const frames = (timeline.tracks[key] ?? [])
    .map((f) => (f.id === frameId ? { ...f, t: clamp(t, 0, timeline.duration) } : f))
    .sort((a, b) => a.t - b.t)
  return { ...timeline, tracks: { ...timeline.tracks, [key]: frames } }
}

export function clearTrack(timeline: TimelineState, key: string): TimelineState {
  const tracks = { ...timeline.tracks }
  delete tracks[key]
  return { ...timeline, tracks }
}

export function clearAllTracks(timeline: TimelineState): TimelineState {
  return { ...timeline, tracks: {} }
}

export function evaluateTrack(frames: TimelineState['tracks'][string], t: number): number {
  if (!frames.length) return 0
  if (frames.length === 1) return frames[0].v
  if (t <= frames[0].t) return frames[0].v
  if (t >= frames[frames.length - 1].t) return frames[frames.length - 1].v
  for (let i = 0; i < frames.length - 1; i += 1) {
    const a = frames[i]
    const b = frames[i + 1]
    if (t >= a.t && t <= b.t) {
      const span = b.t - a.t
      if (span <= 0.00001) return b.v
      let f = (t - a.t) / span
      f = f * f * (3 - 2 * f)
      return a.v + (b.v - a.v) * f
    }
  }
  return frames[frames.length - 1].v
}

export function resolveParams(
  engineId: EngineId,
  base: ParamMap,
  timeline: TimelineState,
  t: number,
  audio: AudioSettings | null,
  levels: AudioLevels | null,
  audioOverrides?: Record<string, boolean>,
): ParamMap {
  const out: ParamMap = { ...base }
  const meta = ENGINE_MAP[engineId]
  for (const def of meta.params) {
    const key = trackKey(engineId, def.key)
    const frames = timeline.tracks[key]
    if (frames && frames.length) out[def.key] = clamp(evaluateTrack(frames, t), def.min, def.max)
  }
  if (audio?.enabled && levels?.active) {
    // Global intensity + per-engine auto-drive scale the modulation depth.
    // Both default to 1, so existing behaviour is preserved.
    const driveGain = Math.max(
      0,
      (audio.masterIntensity ?? 1) * (audio.autoDrive?.[engineId] ?? 1),
    )
    const bands = {
      level: levels.level,
      bass: levels.bass,
      mid: levels.mid,
      treble: levels.treble,
    }
    for (const def of meta.params) {
      if (!def.audio) continue
      // Per-parameter override: unchecking Auto in the controls panel pins
      // this parameter to its manual/timeline value while the rest follow the music.
      if (audioOverrides?.[trackKey(engineId, def.key)] === false) continue
      const amount =
        def.audio === 'level'
          ? audio.mapSpeed
          : def.audio === 'bass'
            ? audio.mapStrength
            : def.audio === 'mid'
              ? audio.mapScale
              : audio.mapShift
      const energy = bands[def.audio]
      const baseValue = out[def.key] ?? def.default
      // Range-aware upward drive: move from the base value toward the
      // parameter maximum in proportion to band energy. Unlike a plain
      // multiplier this also works for zero-based params (e.g. warp at 0)
      // and negative ones (Julia constants), and it saturates at the max
      // instead of overshooting when gain is cranked. Silence (energy 0)
      // leaves the base value untouched.
      const drive = energy * amount * 0.85 * driveGain
      const scaled = baseValue + (def.max - baseValue) * drive
      out[def.key] = clamp(scaled, def.min, def.max)
    }
    if ('paletteShift' in out && audioOverrides?.[trackKey(engineId, 'paletteShift')] !== false) {
      out.paletteShift =
        (((out.paletteShift + levels.treble * audio.mapShift * 0.35 * driveGain) % 1) + 1) % 1
    }
  }
  return out
}

export function hasAnyTracks(timeline: TimelineState): boolean {
  return Object.keys(timeline.tracks).length > 0
}

export function hasEngineTracks(engineId: EngineId, timeline: TimelineState): boolean {
  return Object.keys(timeline.tracks).some((key) => key.startsWith(`${engineId}.`))
}

export function trackKeys(engineId: EngineId, timeline: TimelineState): string[] {
  return Object.keys(timeline.tracks)
    .filter((key) => key.startsWith(`${engineId}.`))
    .sort()
}
