export type EngineId =
  | 'reaction'
  | 'particles'
  | 'fluid'
  | 'fractals'
  | 'noise'
  | 'cells'

export type ParamValue = number
export type ParamMap = Record<string, number>

export type ParamDef = {
  key: string
  label: string
  min: number
  max: number
  step: number
  default: number
  unit?: string
  group: string
  /** Render a segmented select instead of a slider. */
  options?: { label: string; value: number }[]
  /** Param is scaled by a live audio band. */
  audio?: AudioBand
  /** Not shown in the timeline track picker. */
  noKeyframe?: boolean
}

export type AudioBand = 'level' | 'bass' | 'mid' | 'treble'

export type Preset = {
  id: string
  name: string
  engineId: EngineId
  paletteId: string
  seed: number
  params: Partial<ParamMap>
}

export type EngineMeta = {
  id: EngineId
  name: string
  shortName: string
  tagline: string
  description: string
  accent: string
  loopSafe: boolean
  nativeExport: boolean
  params: ParamDef[]
}

export type PointerState = {
  x: number
  y: number
  px: number
  py: number
  dx: number
  dy: number
  down: boolean
  inside: boolean
  over: boolean
  wheel: number
}

export type Clock = {
  /** Seconds since last frame (0 while paused). */
  dt: number
  /** 0..1 when the timeline is looping; otherwise null. */
  loop: number | null
  /** Active palette id, supplied by the studio. */
  paletteId: string
}

export type EngineInstance = {
  readonly canvas: HTMLCanvasElement
  readonly pixelated: boolean
  resize(width: number, height: number, dpr: number): void
  step(clock: Clock, params: ParamMap, pointer: PointerState): void
  reset(seed: number, params: ParamMap): void
  dispose(): void
}

export type EngineFactory = (seed: number, params: ParamMap) => EngineInstance

export type Keyframe = {
  id: string
  t: number
  v: number
}

export type TimelineTrack = {
  key: string
  frames: Keyframe[]
}

export type TimelineState = {
  duration: number
  loop: boolean
  animate: boolean
  /** Track keys are `${engineId}.${paramKey}`. */
  tracks: Record<string, Keyframe[]>
}

export type PostParams = {
  bloom: number
  grain: number
  vignette: number
  chromatic: number
  scanlines: number
  contrast: number
  brightness: number
}

export type AudioSource = 'mic' | 'file' | 'system'

export type MidiAction =
  | 'blackout'
  | 'freeze'
  | 'randomize'
  | 'mutate'
  | 'transition'
  | 'toggleAuto'
  | 'nextScene'
  | 'prevScene'
  | 'nextPalette'
  | 'prevPalette'

export type MidiSetting = 'masterIntensity' | 'gain' | 'mapSpeed' | 'mapScale' | 'mapShift' | 'mapStrength'

export type MidiTarget =
  | { kind: 'param'; engineId: EngineId; param: string }
  | { kind: 'setting'; setting: MidiSetting }
  | { kind: 'action'; action: MidiAction }
  | { kind: 'preset'; presetId: string }

export type MidiBinding = {
  id: string
  /** CC for knobs/faders, note for pads/keys. */
  type: 'cc' | 'note'
  /** 0..15, or -1 to listen on every channel. */
  channel: number
  /** CC number or note number, 0..127. */
  number: number
  target: MidiTarget
  /** Param targets only: moving the mapped control turns audio auto-adjust off. */
  autoOverride: boolean
}

export type AudioSettings = {
  enabled: boolean
  source: AudioSource
  fileName: string
  gain: number
  mapSpeed: number
  mapScale: number
  mapShift: number
  mapStrength: number
  /** Global multiplier for audio-driven parameter movement. 0..2, 1 = normal. */
  masterIntensity: number
  /** Per-engine multiplier for audio-driven parameter movement. */
  autoDrive: Record<EngineId, number>
  /** Manual BPM override; 0 = automatic beat detection. */
  manualBpm: number
  /** Beat-grid latency compensation in ms (positive shifts beats later). */
  latencyMs: number
}

export type AudioLevels = {
  level: number
  bass: number
  mid: number
  treble: number
  /** Silence gate 0..1: fast attack, slow release. 0 = no sound (screen blacks out). */
  gate: number
  active: boolean
  /** Estimated tempo in BPM (0 while unlocked). */
  bpm: number
  /** 0..1 progress through the current beat. */
  beatPhase: number
  /** 1 right on a beat, decaying toward the next. */
  beatPulse: number
  /** Monotonic beat and bar counters used for quantized scene changes. */
  beatCount: number
  barCount: number
  /** True when tempo is locked (auto-detected or manual BPM). */
  tempoLocked: boolean
}

export type RecordingSettings = {
  height: number
  fps: number
  duration: number
  countdown: number
  mime: string
  /** Mix the active audio source into the recording. */
  captureAudio: boolean
  /** Extra audio delay inside the recording in ms, to line up sound and picture. */
  audioOffsetMs: number
}

export type SceneState = {
  engineId: EngineId
  seed: number
  params: ParamMap
  paletteId: string
}

export type DeckState = {
  a: SceneState
  b: SceneState
  /** Crossfader: 0 = A, 1 = B. */
  mix: number
  /** Seconds for an automatic A/B crossfade transition. */
  transitionSec: number
}

export type ShowSettings = {
  /** 0 = off; otherwise auto-cycle palettes every N bars. */
  paletteBars: number
  /** 0 = off; otherwise auto-advance the scene queue every N bars. */
  sceneBars: number
  /** Preset ids queued for automatic scene changes. */
  sceneQueue: string[]
  /** Next queue entry to play. */
  sceneQueuePos: number
}

export type StudioSnapshot = {
  version: 3
  engineId: EngineId
  seed: number
  params: ParamMap
  paletteId: string
  post: PostParams
  timeline: TimelineState
  audio: AudioSettings
  /**
   * Per-parameter audio auto-adjust overrides, keyed `${engineId}.${paramKey}`.
   * Only `false` entries (auto-adjust overridden by the user) are stored;
   * a missing key means the parameter follows the music.
   */
  audioOverrides: Record<string, boolean>
  show: ShowSettings
  deck: DeckState
  midiBindings: MidiBinding[]
}

export type CaptureSize = {
  width: number
  height: number
}
