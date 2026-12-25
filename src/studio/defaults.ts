import type {
  AudioLevels,
  AudioSettings,
  CaptureSize,
  DeckState,
  EngineId,
  Keyframe,
  MidiBinding,
  MidiTarget,
  ParamMap,
  PostParams,
  RecordingSettings,
  SceneState,
  ShowSettings,
  StudioSnapshot,
  TimelineState,
} from './types'
import { ANIMATABLE_KEYS, ENGINE_MAP, ENGINES, PRESETS, mergeParams } from './catalog'
import { PALETTES } from './palettes'

export const DEFAULT_POST: PostParams = {
  bloom: 0.22,
  grain: 0.055,
  vignette: 0.34,
  chromatic: 0.08,
  scanlines: 0,
  contrast: 1.03,
  brightness: 1,
}

export const AUDIO_DRIVE_EXEMPT: readonly EngineId[] = []

export const DEFAULT_AUDIO: AudioSettings = {
  enabled: false,
  source: 'mic',
  fileName: '',
  gain: 0.8,
  mapSpeed: 0.45,
  mapScale: 0.4,
  mapShift: 0.55,
  mapStrength: 0.5,
  masterIntensity: 1,
  autoDrive: {
    reaction: 1,
    particles: 1,
    fluid: 1,
    fractals: 1,
    noise: 1,
    cells: 1,
  },
  manualBpm: 0,
  latencyMs: 0,
}

export const DEFAULT_RECORDING: RecordingSettings = {
  height: 1080,
  fps: 30,
  duration: 10,
  countdown: 0,
  mime: '',
  captureAudio: true,
  audioOffsetMs: 0,
}

export const DEFAULT_TIMELINE: TimelineState = {
  duration: 12,
  loop: true,
  animate: false,
  tracks: {},
}

export const EMPTY_LEVELS: AudioLevels = {
  level: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  gate: 0,
  active: false,
  bpm: 0,
  beatPhase: 0,
  beatPulse: 0,
  beatCount: 0,
  barCount: 0,
  tempoLocked: false,
}

export const DEFAULT_SHOW: ShowSettings = {
  paletteBars: 0,
  sceneBars: 0,
  sceneQueue: ['rd-coral', 'pf-vortex', 'fl-nebula', 'fr-deep', 'nw-aurora', 'ca-life'],
  sceneQueuePos: 0,
}

/** Build a full scene snapshot from the current studio state. */
export function sceneFromState(state: Pick<StudioSnapshot, 'engineId' | 'seed' | 'params' | 'paletteId'>): SceneState {
  return {
    engineId: state.engineId,
    seed: state.seed,
    params: { ...state.params },
    paletteId: state.paletteId,
  }
}

export function sceneFromPreset(presetId: string): SceneState | null {
  const preset = PRESETS.find((p) => p.id === presetId)
  if (!preset) return null
  return {
    engineId: preset.engineId,
    seed: preset.seed,
    params: mergeParams(preset.engineId, preset.params),
    paletteId: preset.paletteId,
  }
}

export function defaultDeck(state: Pick<StudioSnapshot, 'engineId' | 'seed' | 'params' | 'paletteId'>): DeckState {
  const b = sceneFromPreset('pf-vortex') ?? sceneFromPreset(PRESETS[Math.min(6, PRESETS.length - 1)].id) ?? sceneFromState(state)
  return {
    a: sceneFromState(state),
    b,
    mix: 0,
    transitionSec: 2,
  }
}

let keySeq = 0
export function newKeyId(): string {
  keySeq += 1
  return `k${Date.now().toString(36)}${keySeq.toString(36)}`
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function trackKey(engineId: EngineId, param: string): string {
  return `${engineId}.${param}`
}

export function splitTrackKey(key: string): { engineId: EngineId; param: string } {
  const dot = key.indexOf('.')
  return { engineId: key.slice(0, dot) as EngineId, param: key.slice(dot + 1) }
}

export function createInitialState(): StudioSnapshot {
  const engineId: EngineId = 'reaction'
  const base = {
    engineId,
    seed: 4231,
    params: mergeParams(engineId, {
      feed: 0.024,
      kill: 0.049,
      steps: 10,
      resolution: 3,
      brush: 34,
      speed: 0.9,
    }),
    paletteId: 'reef',
  }
  return {
    version: 3,
    ...base,
    post: { ...DEFAULT_POST },
    timeline: { ...DEFAULT_TIMELINE, tracks: {} },
    audio: { ...DEFAULT_AUDIO, autoDrive: { ...DEFAULT_AUDIO.autoDrive } },
    audioOverrides: {},
    show: { ...DEFAULT_SHOW, sceneQueue: [...DEFAULT_SHOW.sceneQueue] },
    deck: defaultDeck(base),
    midiBindings: [],
  }
}

const commonPreserved = ['speed', 'interact', 'paletteShift', 'saturation'] as const

export function randomizeEngine(
  engineId: EngineId,
  current: ParamMap,
): { params: ParamMap; paletteId: string; seed: number } {
  const meta = ENGINE_MAP[engineId]
  const next: ParamMap = {}
  const preserveValues: ParamMap = {}
  for (const key of commonPreserved) {
    // Common artistic controls are preserved; the engine's own physics is randomised.
    if (key in current) preserveValues[key] = current[key]
  }
  for (const def of meta.params) {
    if (def.key in preserveValues) {
      next[def.key] = preserveValues[def.key]
      continue
    }
    if (def.options) {
      next[def.key] = def.options[Math.floor(Math.random() * def.options.length)].value
      continue
    }
    const { min, max } = def
    const low = min + (max - min) * 0.18
    const high = min + (max - min) * 0.78
    const raw = low + Math.random() * (high - low)
    next[def.key] = quantize(raw, def.step)
  }
  // Keep chemistry inside the known living regime. A purely random pair
  // frequently lands in a dead zone where the B chemical decays to zero.
  if (engineId === 'reaction') {
    // Regimes verified to keep evolving indefinitely (no static saturation or
    // extinction) on a finite grid. The old coral/worms/maze pairs settled into
    // frozen labyrinths after ~10–20s.
    const regimes: [number, number][] = [
      [0.024, 0.049],
      [0.026, 0.051],
      [0.022, 0.055],
      [0.03, 0.053],
      [0.02, 0.053],
      [0.018, 0.051],
      [0.014, 0.049],
      [0.016, 0.049],
    ]
    const pair = regimes[Math.floor(Math.random() * regimes.length)]
    next.feed = quantize(pair[0] + (Math.random() - 0.5) * 0.001, 0.0001)
    next.kill = quantize(pair[1] + (Math.random() - 0.5) * 0.0006, 0.0001)
    next.steps = Math.round(8 + Math.random() * 5)
    next.resolution = 3
  }
  if (engineId === 'fluid') {
    next.resolution = 2
    next.auto = Math.max(0.5, next.auto)
  }
  if (engineId === 'particles') {
    next.count = Math.round((18000 + Math.random() * 48000) / 1000) * 1000
  }
  if (engineId === 'cells') {
    next.cellSize = Math.round(4 + Math.random() * 5)
  }
  const palette = PALETTES[Math.floor(Math.random() * PALETTES.length)]
  return { params: next, paletteId: palette.id, seed: Math.floor(Math.random() * 99991) + 1 }
}

export function mutateEngine(engineId: EngineId, current: ParamMap): ParamMap {
  const meta = ENGINE_MAP[engineId]
  const next: ParamMap = { ...current }
  for (const def of meta.params) {
    if (def.options) {
      if (Math.random() < 0.25) {
        const options = def.options
        next[def.key] = options[Math.floor(Math.random() * options.length)].value
      }
      continue
    }
    const span = def.max - def.min
    const drift = (Math.random() - 0.5) * span * 0.12
    next[def.key] = quantize(clamp((current[def.key] ?? def.default) + drift, def.min, def.max), def.step)
  }
  return next
}

export function quantize(value: number, step: number): number {
  if (!step) return value
  const q = Math.round(value / step) * step
  const decimals = Math.max(0, Math.ceil(-Math.log10(step)) + 1)
  return Number(q.toFixed(decimals))
}

export function captureSize(_cssWidth: number, _cssHeight: number, height: number): CaptureSize {
  // Capture presets are standard 16:9 frames (1080p = 1920x1080).
  const h = Math.max(2, Math.round(height))
  const w = Math.max(2, Math.round((h * 16) / 9))
  return { width: w - (w % 2), height: h - (h % 2) }
}

export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds)
  const m = Math.floor(s / 60)
  const rest = s - m * 60
  return `${String(m).padStart(2, '0')}:${rest.toFixed(1).padStart(4, '0')}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function newTrackFrame(t: number, v: number): Keyframe {
  return { id: newKeyId(), t, v }
}

function sanitizeScene(raw: unknown, fallback: SceneState): SceneState {
  if (!raw || typeof raw !== 'object') return fallback
  const s = raw as Record<string, unknown>
  const engineId = ENGINES.some((e) => e.id === s.engineId) ? (s.engineId as EngineId) : fallback.engineId
  const seed =
    typeof s.seed === 'number' && Number.isFinite(s.seed) ? Math.floor(s.seed) : fallback.seed
  const paletteId =
    typeof s.paletteId === 'string' && PALETTES.some((p) => p.id === s.paletteId)
      ? s.paletteId
      : mergePaletteForEngine(engineId, fallback.paletteId)
  const params = mergeParams(engineId, (s.params ?? {}) as Partial<ParamMap>)
  return { engineId, seed, params, paletteId }
}

function mergePaletteForEngine(_engineId: EngineId, fallback: string): string {
  return PALETTES.some((p) => p.id === fallback) ? fallback : PALETTES[0].id
}

function sanitizeMidiTarget(raw: unknown): MidiTarget | null {
  if (!raw || typeof raw !== 'object') return null
  const t = raw as Record<string, unknown>
  if (t.kind === 'param') {
    if (typeof t.engineId !== 'string' || !ENGINES.some((e) => e.id === t.engineId)) return null
    if (typeof t.param !== 'string') return null
    const engineId = t.engineId as EngineId
    const ok =
      t.param === 'paletteShift' || ENGINE_MAP[engineId].params.some((d) => d.key === t.param)
    return ok ? { kind: 'param', engineId, param: t.param } : null
  }
  if (t.kind === 'setting') {
    const settings = ['masterIntensity', 'gain', 'mapSpeed', 'mapScale', 'mapShift', 'mapStrength']
    return settings.includes(t.setting as string)
      ? ({ kind: 'setting', setting: t.setting } as MidiTarget)
      : null
  }
  if (t.kind === 'action') {
    const actions = [
      'blackout',
      'freeze',
      'randomize',
      'mutate',
      'transition',
      'toggleAuto',
      'nextScene',
      'prevScene',
      'nextPalette',
      'prevPalette',
    ]
    return actions.includes(t.action as string)
      ? ({ kind: 'action', action: t.action } as MidiTarget)
      : null
  }
  if (t.kind === 'preset') {
    return typeof t.presetId === 'string' && PRESETS.some((p) => p.id === t.presetId)
      ? { kind: 'preset', presetId: t.presetId }
      : null
  }
  return null
}

function sanitizeMidiBindings(raw: unknown): MidiBinding[] {
  if (!Array.isArray(raw)) return []
  const out: MidiBinding[] = []
  const seen = new Set<string>()
  raw.slice(0, 128).forEach((item, i) => {
    if (!item || typeof item !== 'object') return
    const b = item as Record<string, unknown>
    if (b.type !== 'cc' && b.type !== 'note') return
    if (typeof b.number !== 'number' || !Number.isFinite(b.number)) return
    const number = Math.round(clamp(b.number, 0, 127))
    const channel =
      typeof b.channel === 'number' && Number.isFinite(b.channel)
        ? Math.round(clamp(b.channel, -1, 15))
        : -1
    const target = sanitizeMidiTarget(b.target)
    if (!target) return
    let id = typeof b.id === 'string' && b.id ? b.id.slice(0, 48) : `m${i}`
    while (seen.has(id)) id = `${id}_`
    seen.add(id)
    out.push({
      id,
      type: b.type,
      channel,
      number,
      target,
      autoOverride: b.autoOverride === true,
    })
  })
  return out
}

export function sanitizeSnapshot(raw: unknown): StudioSnapshot | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const engineId = ENGINES.some((e) => e.id === r.engineId) ? (r.engineId as EngineId) : 'reaction'
  const fallback = createInitialState()
  const params = mergeParams(engineId, (r.params ?? {}) as Partial<ParamMap>)
  const paletteId =
    typeof r.paletteId === 'string' && PALETTES.some((p) => p.id === r.paletteId) ? r.paletteId : fallback.paletteId
  const seed = typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.floor(r.seed) : fallback.seed
  const post = { ...DEFAULT_POST }
  if (r.post && typeof r.post === 'object') {
    for (const key of Object.keys(DEFAULT_POST) as (keyof PostParams)[]) {
      const val = (r.post as Record<string, unknown>)[key]
      if (typeof val === 'number' && Number.isFinite(val)) post[key] = val
    }
  }
  const timeline: TimelineState = { ...DEFAULT_TIMELINE, tracks: {} }
  if (r.timeline && typeof r.timeline === 'object') {
    const t = r.timeline as Record<string, unknown>
    if (typeof t.duration === 'number' && Number.isFinite(t.duration)) timeline.duration = clamp(t.duration, 1, 600)
    timeline.loop = typeof t.loop === 'boolean' ? t.loop : true
    timeline.animate = typeof t.animate === 'boolean' ? t.animate : false
    if (t.tracks && typeof t.tracks === 'object') {
      for (const [key, frames] of Object.entries(t.tracks as Record<string, unknown>)) {
        if (!Array.isArray(frames)) continue
        if (!key.includes('.')) continue
        const [eid, param] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)]
        if (!ENGINES.some((e) => e.id === eid)) continue
        if (!ANIMATABLE_KEYS(eid as EngineId).some((d) => d.key === param)) continue
        const clean: Keyframe[] = frames
          .filter(
            (f): f is Keyframe =>
              !!f &&
              typeof f === 'object' &&
              typeof (f as Keyframe).t === 'number' &&
              typeof (f as Keyframe).v === 'number' &&
              Number.isFinite((f as Keyframe).t) &&
              Number.isFinite((f as Keyframe).v),
          )
          .map((f) => ({ id: f.id ?? newKeyId(), t: clamp(f.t, 0, timeline.duration), v: f.v }))
          .sort((a, b) => a.t - b.t)
          .slice(0, 120)
        if (clean.length) timeline.tracks[key] = clean
      }
    }
  }
  const audio = { ...DEFAULT_AUDIO, autoDrive: { ...DEFAULT_AUDIO.autoDrive } }
  if (r.audio && typeof r.audio === 'object') {
    const a = r.audio as Record<string, unknown>
    audio.enabled = false
    audio.source = a.source === 'file' ? 'file' : a.source === 'system' ? 'system' : 'mic'
    audio.fileName = typeof a.fileName === 'string' ? a.fileName.slice(0, 120) : ''
    for (const key of ['gain', 'mapSpeed', 'mapScale', 'mapShift', 'mapStrength', 'masterIntensity'] as const) {
      const val = a[key]
      if (typeof val === 'number' && Number.isFinite(val)) audio[key] = clamp(val, 0, 2)
    }
    if (typeof a.manualBpm === 'number' && Number.isFinite(a.manualBpm)) {
      audio.manualBpm = a.manualBpm === 0 ? 0 : clamp(Math.round(a.manualBpm), 30, 240)
    }
    if (typeof a.latencyMs === 'number' && Number.isFinite(a.latencyMs)) {
      audio.latencyMs = clamp(Math.round(a.latencyMs), -300, 300)
    }
    if (a.autoDrive && typeof a.autoDrive === 'object') {
      for (const meta of ENGINES) {
        const val = (a.autoDrive as Record<string, unknown>)[meta.id]
        if (typeof val === 'number' && Number.isFinite(val)) audio.autoDrive[meta.id] = clamp(val, 0, 2)
      }
    }
  }
  const audioOverrides: Record<string, boolean> = {}
  if (r.audioOverrides && typeof r.audioOverrides === 'object') {
    for (const [key, value] of Object.entries(r.audioOverrides as Record<string, unknown>)) {
      if (value !== false || !key.includes('.')) continue
      const [eid, param] = [key.slice(0, key.indexOf('.')), key.slice(key.indexOf('.') + 1)]
      if (!ENGINES.some((e) => e.id === eid)) continue
      const def = ENGINE_MAP[eid as EngineId].params.find((d) => d.key === param)
      // Palette shift is driven by treble globally even though it has no band tag.
      if (def && (def.audio || param === 'paletteShift')) audioOverrides[key] = false
    }
  }
  const show: ShowSettings = { ...DEFAULT_SHOW, sceneQueue: [...DEFAULT_SHOW.sceneQueue] }
  if (r.show && typeof r.show === 'object') {
    const s = r.show as Record<string, unknown>
    const paletteBars = [0, 1, 2, 4, 8]
    const sceneBars = [0, 2, 4, 8, 16]
    if (paletteBars.includes(s.paletteBars as number)) show.paletteBars = s.paletteBars as number
    if (sceneBars.includes(s.sceneBars as number)) show.sceneBars = s.sceneBars as number
    if (Array.isArray(s.sceneQueue)) {
      const queue = (s.sceneQueue as unknown[])
        .filter((id): id is string => typeof id === 'string' && PRESETS.some((p) => p.id === id))
        .slice(0, 32)
      show.sceneQueue = queue.length ? queue : []
    }
    if (typeof s.sceneQueuePos === 'number' && Number.isFinite(s.sceneQueuePos)) {
      show.sceneQueuePos = show.sceneQueue.length
        ? Math.round(clamp(s.sceneQueuePos, 0, show.sceneQueue.length - 1))
        : 0
    }
  }
  const baseScene: SceneState = { engineId, seed, params, paletteId }
  const fallbackDeck = defaultDeck(baseScene)
  const deck: DeckState = { ...fallbackDeck }
  if (r.deck && typeof r.deck === 'object') {
    const d = r.deck as Record<string, unknown>
    deck.a = sanitizeScene(d.a, fallbackDeck.a)
    deck.b = sanitizeScene(d.b, fallbackDeck.b)
    if (typeof d.mix === 'number' && Number.isFinite(d.mix)) deck.mix = clamp(d.mix, 0, 1)
    if (typeof d.transitionSec === 'number' && Number.isFinite(d.transitionSec)) {
      deck.transitionSec = clamp(d.transitionSec, 0.1, 12)
    }
  }
  const midiBindings = sanitizeMidiBindings(r.midiBindings)
  return {
    version: 3,
    engineId,
    seed,
    params,
    paletteId,
    post,
    timeline,
    audio,
    audioOverrides,
    show,
    deck,
    midiBindings,
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(text: string): Uint8Array {
  const normalized = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

export function encodeSnapshot(snapshot: StudioSnapshot): string {
  const compact: StudioSnapshot = {
    ...snapshot,
    timeline: { ...snapshot.timeline, animate: false },
  }
  const bytes = new TextEncoder().encode(JSON.stringify(compact))
  return bytesToBase64Url(bytes)
}

export function decodeSnapshot(text: string): StudioSnapshot | null {
  try {
    const bytes = base64UrlToBytes(text)
    const json = new TextDecoder().decode(bytes)
    return sanitizeSnapshot(JSON.parse(json))
  } catch {
    return null
  }
}

export function readSnapshotFromLocation(): StudioSnapshot | null {
  try {
    const hash = window.location.hash
    const match = hash.match(/(?:^#|&)p=([^&]+)/)
    if (!match) return null
    return decodeSnapshot(match[1])
  } catch {
    return null
  }
}

export function snapshotJson(snapshot: StudioSnapshot): string {
  return JSON.stringify({ ...snapshot, timeline: { ...snapshot.timeline, animate: false } }, null, 2)
}
