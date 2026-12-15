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

export type AudioSettings = {
  enabled: boolean
  source: 'mic' | 'file'
  fileName: string
  gain: number
  mapSpeed: number
  mapScale: number
  mapShift: number
  mapStrength: number
}

export type AudioLevels = {
  level: number
  bass: number
  mid: number
  treble: number
  /** Silence gate 0..1: fast attack, slow release. 0 = no sound (screen blacks out). */
  gate: number
  active: boolean
}

export type RecordingSettings = {
  height: number
  fps: number
  duration: number
  countdown: number
  mime: string
}

export type StudioSnapshot = {
  version: 2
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
}

export type CaptureSize = {
  width: number
  height: number
}
