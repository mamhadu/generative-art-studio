import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Camera,
  CircleHelp,
  Download,
  Expand,
  Image,
  Maximize2,
  Pause,
  Play,
  Radio,
  Redo2,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Video,
  WandSparkles,
  X,
} from 'lucide-react'
import { ENGINE_MAP, PRESETS, defaultParams, mergeParams } from './studio/catalog'
import {
  DEFAULT_AUDIO,
  DEFAULT_POST,
  DEFAULT_RECORDING,
  EMPTY_LEVELS,
  captureSize as computeCaptureSize,
  createInitialState,
  encodeSnapshot,
  formatBytes,
  formatTime,
  mutateEngine,
  randomizeEngine,
  readSnapshotFromLocation,
  sanitizeSnapshot,
  snapshotJson,
} from './studio/defaults'
import type {
  AudioLevels,
  AudioSettings,
  EngineId,
  EngineInstance,
  ParamMap,
  PointerState,
  PostParams,
  RecordingSettings,
  StudioSnapshot,
  TimelineState,
} from './studio/types'
import { createEngine } from './engines/registry'
import { Compositor } from './studio/compositor'
import { AudioEngine } from './studio/audio'
import { CanvasRecorder, bestMime, type RecordResult } from './studio/recorder'
import { buildZip, downloadBlob, type ZipEntry } from './studio/zip'
import { resolveParams } from './studio/timeline'
import { addKeyframe } from './studio/timeline'
import { EngineStrip, LeftPanel } from './components/LeftPanel'
import { ParameterPanel } from './components/ParameterPanel'
import { EffectsPanel } from './components/EffectsPanel'
import { CapturePanel, type ExportState, type RecordState } from './components/CapturePanel'
import { TimelinePanel } from './components/TimelinePanel'
import type { ParamDef } from './studio/types'

type Tab = 'controls' | 'fx' | 'capture'
type Size = { width: number; height: number }

const EMPTY_POINTER: PointerState = {
  x: 0,
  y: 0,
  px: 0,
  py: 0,
  dx: 0,
  dy: 0,
  down: false,
  inside: false,
  over: false,
  wheel: 0,
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms))
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()))
}

export default function App() {
  const initialRef = useRef<StudioSnapshot | null>(null)
  if (!initialRef.current) initialRef.current = readSnapshotFromLocation() ?? createInitialState()
  const [studio, setStudio] = useState<StudioSnapshot>(initialRef.current)
  const [running, setRunning] = useState(true)
  const [playhead, setPlayhead] = useState(0)
  const [simTime, setSimTime] = useState(0)
  const [fps, setFps] = useState(0)
  const [presetId, setPresetId] = useState('rd-coral')
  const [tab, setTab] = useState<Tab>('controls')
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [toast, setToast] = useState<{ message: string; kind: 'info' | 'error' } | null>(null)
  const [engineError, setEngineError] = useState('')
  const [engineReady, setEngineReady] = useState(false)
  const [resetToken, setResetToken] = useState(0)
  const [stageSize, setStageSize] = useState<Size>({ width: 900, height: 600 })
  const [recSettings, setRecSettings] = useState<RecordingSettings>(DEFAULT_RECORDING)
  const [recState, setRecState] = useState<RecordState>('idle')
  const [recElapsed, setRecElapsed] = useState(0)
  const [countdownLeft, setCountdownLeft] = useState(0)
  const [lastRecording, setLastRecording] = useState<RecordResult | null>(null)
  const [exportState, setExportState] = useState<ExportState>(null)
  const [audioLevels, setAudioLevels] = useState<AudioLevels>(EMPTY_LEVELS)
  const [audioBusy, setAudioBusy] = useState(false)
  const [audioError, setAudioError] = useState('')
  const [historyTick, setHistoryTick] = useState(0)

  const stageRef = useRef<HTMLDivElement>(null)
  const presentRef = useRef<HTMLCanvasElement>(null)
  const presentCtxRef = useRef<CanvasRenderingContext2D | null>(null)
  const compositorRef = useRef<Compositor | null>(null)
  const engineRef = useRef<EngineInstance | null>(null)
  const audioRef = useRef<AudioEngine | null>(null)
  const recorderRef = useRef<CanvasRecorder | null>(null)
  const recordCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const pointerRef = useRef<PointerState>({ ...EMPTY_POINTER })
  const studioRef = useRef(studio)
  studioRef.current = studio
  const playheadRef = useRef(0)
  const simTimeRef = useRef(0)
  const runningRef = useRef(true)
  runningRef.current = running
  const recSettingsRef = useRef(recSettings)
  recSettingsRef.current = recSettings
  const recStateRef = useRef<RecordState>('idle')
  recStateRef.current = recState
  const recordingRef = useRef(false)
  const exportingRef = useRef(false)
  const exportCancelRef = useRef(false)
  const stageSizeRef = useRef(stageSize)
  stageSizeRef.current = stageSize
  const lastSizeRef = useRef<Size>({ width: 0, height: 0 })
  const fpsRef = useRef({ frames: 0, last: 0 })
  const toastTimer = useRef<number>(0)
  const recTimer = useRef<number>(0)
  const autoStopTimer = useRef<number>(0)
  const stopWatchdogTimer = useRef<number>(0)
  const countdownCancelRef = useRef(false)
  const engineErrorRef = useRef(false)
  const lastRecordingUrlRef = useRef('')
  const suppressResizeRef = useRef(false)

  const committedRef = useRef<StudioSnapshot>(initialRef.current)
  const pendingRef = useRef<StudioSnapshot>(initialRef.current)
  const pastRef = useRef<StudioSnapshot[]>([])
  const futureRef = useRef<StudioSnapshot[]>([])
  const applyingHistoryRef = useRef(false)
  const commitTimerRef = useRef<number>(0)

  const meta = ENGINE_MAP[studio.engineId]
  const capture = useMemo(
    () => computeCaptureSize(stageSize.width, stageSize.height, recSettings.height),
    [stageSize.width, stageSize.height, recSettings.height],
  )
  // Native MediaRecorder support only: bestMime returns an MP4 type when the
  // browser offers one out of the box, otherwise a WebM type. Nothing is ever
  // requested that the browser did not report as supported.
  const supportedMime = useMemo(
    () => bestMime(capture.width, capture.height),
    [capture.width, capture.height],
  )
  const recordingSupported = typeof MediaRecorder !== 'undefined'

  const notify = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 3600)
  }, [])

  const seek = useCallback((t: number) => {
    const next = Math.max(0, Math.min(studioRef.current.timeline.duration, t))
    playheadRef.current = next
    setPlayhead(next)
  }, [])

  const resetClock = useCallback(() => {
    playheadRef.current = 0
    simTimeRef.current = 0
    setPlayhead(0)
    setSimTime(0)
  }, [])

  // ---------------------------------------------------------------- engine lifecycle
  useEffect(() => {
    let instance: EngineInstance | null = null
    engineErrorRef.current = false
    try {
      instance = createEngine(studio.engineId, studio.seed, studioRef.current.params)
      const rect = stageRef.current?.getBoundingClientRect()
      const width = rect?.width || 900
      const height = rect?.height || 600
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      instance.resize(width, height, dpr)
      lastSizeRef.current = { width, height }
      engineRef.current = instance
      setEngineReady(true)
      setEngineError('')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      setEngineError(message)
      setEngineReady(false)
      engineRef.current = null
    }
    return () => {
      if (engineRef.current === instance) engineRef.current = null
      instance?.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio.engineId, studio.seed, resetToken])

  // ---------------------------------------------------------------- resize tracking
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect
      if (!box) return
      setStageSize({ width: Math.max(2, box.width), height: Math.max(2, box.height) })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // ---------------------------------------------------------------- animation loop
  useEffect(() => {
    const compositor = new Compositor()
    compositorRef.current = compositor
    let raf = 0
    let last = performance.now()
    let uiLast = 0
    const pointer = pointerRef.current

    const drawPresent = (ctx: CanvasRenderingContext2D, engine: EngineInstance, w: number, h: number, gate = 1) => {
      compositor.draw(ctx, engine.canvas, w, h, studioRef.current.post, engine.pixelated)
      // Visualizer silence gate: while audio drives the show, fade the picture
      // to black as the music stops (gate 0 = digital silence) and bring it
      // back with the next sound. Applied last so post FX layers can't leak
      // graphics through a blackout.
      if (gate < 0.999) {
        ctx.save()
        ctx.globalCompositeOperation = 'source-over'
        ctx.globalAlpha = 1
        ctx.filter = 'none'
        ctx.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, 1 - gate))})`
        ctx.fillRect(0, 0, w, h)
        ctx.restore()
      }
    }

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      const dt = Math.min(0.08, Math.max(0, (now - last) / 1000))
      last = now
      if (exportingRef.current) return
      const engine = engineRef.current
      const canvas = presentRef.current
      if (!engine || !canvas) return
      const wrap = stageRef.current
      if (!wrap) return
      const rect = wrap.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = Math.max(2, Math.floor(rect.width * dpr))
      const h = Math.max(2, Math.floor(rect.height * dpr))
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      const ctx = presentCtxRef.current ?? canvas.getContext('2d', { alpha: false })
      if (!ctx) return
      presentCtxRef.current = ctx

      if (
        !recordingRef.current &&
        !exportingRef.current &&
        (Math.abs(rect.width - lastSizeRef.current.width) > 0.5 ||
          Math.abs(rect.height - lastSizeRef.current.height) > 0.5)
      ) {
        engine.resize(rect.width, rect.height, dpr)
        lastSizeRef.current = { width: rect.width, height: rect.height }
      }

      const current = studioRef.current
      const timeline = current.timeline
      if (runningRef.current) {
        simTimeRef.current += dt
        if (timeline.animate) {
          let t = playheadRef.current + dt
          if (timeline.loop) t = timeline.duration > 0 ? t % timeline.duration : 0
          else t = Math.min(t, timeline.duration)
          playheadRef.current = t
        }
      }
      const loop =
        timeline.animate && timeline.loop && timeline.duration > 0
          ? Math.min(0.999999, (playheadRef.current % timeline.duration) / timeline.duration)
          : null
      let levels = EMPTY_LEVELS
      if (audioRef.current) levels = audioRef.current.read(current.audio)
      const effective = resolveParams(
        current.engineId,
        current.params,
        timeline,
        playheadRef.current,
        current.audio,
        levels,
        current.audioOverrides,
      )
      const gate = current.audio.enabled && levels.active ? levels.gate : 1
      pointer.dx = pointer.x - pointer.px
      pointer.dy = pointer.y - pointer.py
      const clock = {
        dt: runningRef.current ? dt : 0,
        loop,
        paletteId: current.paletteId,
      }
      try {
        engine.step(clock, effective, pointer)
      } catch (error) {
        if (!engineErrorRef.current) {
          engineErrorRef.current = true
          const message = error instanceof Error ? error.message : String(error)
          setEngineError(message)
        }
        drawPresent(ctx, engine, w, h, gate)
        return
      }
      drawPresent(ctx, engine, w, h, gate)

      if (recordingRef.current && recordCanvasRef.current) {
        const record = recordCanvasRef.current
        const rctx = record.getContext('2d', { alpha: false })
        if (rctx) {
          compositor.draw(rctx, engine.canvas, record.width, record.height, current.post, engine.pixelated)
          if (gate < 0.999) {
            rctx.save()
            rctx.globalCompositeOperation = 'source-over'
            rctx.globalAlpha = 1
            rctx.filter = 'none'
            rctx.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, 1 - gate))})`
            rctx.fillRect(0, 0, record.width, record.height)
            rctx.restore()
          }
        }
      }

      pointer.px = pointer.x
      pointer.py = pointer.y
      pointer.wheel = 0

      if (now - uiLast > 120) {
        uiLast = now
        setPlayhead(playheadRef.current)
        setSimTime(simTimeRef.current)
        setAudioLevels(levels)
      }
      fpsRef.current.frames += 1
      if (now - fpsRef.current.last > 600) {
        setFps(Math.round((fpsRef.current.frames * 1000) / (now - fpsRef.current.last)))
        fpsRef.current.frames = 0
        fpsRef.current.last = now
      }
    }
    raf = requestAnimationFrame(frame)
    fpsRef.current.last = performance.now()
    return () => {
      cancelAnimationFrame(raf)
      compositorRef.current = null
    }
  }, [])

  // ---------------------------------------------------------------- pointer + wheel
  useEffect(() => {
    const canvas = presentRef.current
    if (!canvas) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      pointerRef.current.wheel += event.deltaY
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [])

  const pointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const pointer = pointerRef.current
    pointer.x = event.clientX - rect.left
    pointer.y = event.clientY - rect.top
    pointer.inside = true
    pointer.over = true
  }

  const pointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    const rect = event.currentTarget.getBoundingClientRect()
    const pointer = pointerRef.current
    pointer.x = event.clientX - rect.left
    pointer.y = event.clientY - rect.top
    pointer.px = pointer.x
    pointer.py = pointer.y
    pointer.dx = 0
    pointer.dy = 0
    pointer.down = true
    pointer.inside = true
  }

  const pointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointerRef.current.down = false
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const pointerLeave = () => {
    pointerRef.current.down = false
    pointerRef.current.inside = false
    pointerRef.current.over = false
  }

  // ---------------------------------------------------------------- studio mutation helpers
  const updateParams = (key: string, value: number) => {
    setStudio((state) => ({ ...state, params: { ...state.params, [key]: value } }))
  }

  // Per-parameter Auto checkbox: checked (default) the parameter follows the
  // music; unchecked it is pinned to its manual/timeline value (override).
  const setAudioAuto = (key: string, auto: boolean) => {
    setStudio((state) => {
      const audioOverrides = { ...state.audioOverrides }
      const track = `${state.engineId}.${key}`
      if (auto) delete audioOverrides[track]
      else audioOverrides[track] = false
      return { ...state, audioOverrides }
    })
  }

  const updateTimeline = (timeline: TimelineState) => {
    setStudio((state) => ({ ...state, timeline }))
  }

  const addKey = (param: string, value: number) => {
    setStudio((state) => ({
      ...state,
      timeline: addKeyframe(state.timeline, state.engineId, param, value, playheadRef.current),
    }))
    setTimelineOpen(true)
    notify(`Keyframe set at ${playheadRef.current.toFixed(2)}s`)
  }

  const resetParam = (def: ParamDef) => {
    updateParams(def.key, def.default)
  }

  const resetAllParams = () => {
    setStudio((state) => ({ ...state, params: defaultParams(state.engineId) }))
    notify('Parameters reset')
  }

  const changeEngine = (id: EngineId) => {
    if (id === studio.engineId) return
    setStudio((state) => ({
      ...state,
      engineId: id,
      params: mergeParams(id, undefined, state.params),
    }))
    setPresetId('custom')
    resetClock()
    setResetToken((v) => v + 1)
    setEngineReady(false)
    void nextFrame().then(() => setEngineReady(true))
  }

  const loadPreset = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id)
    if (!preset) return
    setStudio((state) => ({
      ...state,
      engineId: preset.engineId,
      params: mergeParams(preset.engineId, preset.params),
      paletteId: preset.paletteId,
      seed: preset.seed,
    }))
    setPresetId(preset.id)
    resetClock()
    setResetToken((v) => v + 1)
    setEngineReady(false)
    void nextFrame().then(() => setEngineReady(true))
    notify(`Loaded “${preset.name}”`)
  }

  const randomize = () => {
    const current = studioRef.current
    const next = randomizeEngine(current.engineId, current.params)
    setStudio((state) => ({ ...state, params: next.params, paletteId: next.paletteId, seed: next.seed }))
    setPresetId('custom')
    resetClock()
    setResetToken((v) => v + 1)
    setEngineReady(false)
    void nextFrame().then(() => setEngineReady(true))
    notify('New universe generated')
  }

  const mutate = () => {
    setStudio((state) => ({ ...state, params: mutateEngine(state.engineId, state.params) }))
    setPresetId('custom')
    notify('Mutated current experiment')
  }

  const newSeed = () => {
    const seed = Math.floor(Math.random() * 99991) + 1
    setStudio((state) => ({ ...state, seed }))
    resetClock()
    setResetToken((v) => v + 1)
    setPresetId('custom')
    notify(`New seed · ${seed}`)
  }

  const changePalette = (id: string) => {
    setStudio((state) => ({ ...state, paletteId: id }))
  }

  const changePost = (key: keyof PostParams, value: number) => {
    setStudio((state) => ({ ...state, post: { ...state.post, [key]: value } }))
  }

  const changeAudio = <K extends keyof AudioSettings>(key: K, value: AudioSettings[K]) => {
    if (key === 'enabled' && !value && audioRef.current) {
      // Turning modulation off keeps the source running; Stop releases it.
    }
    setStudio((state) => ({ ...state, audio: { ...state.audio, [key]: value } }))
  }

  const getAudio = () => {
    if (!audioRef.current) audioRef.current = new AudioEngine()
    return audioRef.current
  }

  const startMic = async () => {
    setAudioBusy(true)
    setAudioError('')
    try {
      await getAudio().startMic()
      setStudio((state) => ({ ...state, audio: { ...state.audio, enabled: true, source: 'mic', fileName: '' } }))
      notify('Microphone input active')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Microphone unavailable'
      setAudioError(message)
      notify(message, 'error')
    } finally {
      setAudioBusy(false)
    }
  }

  const startAudioFile = async (file: File) => {
    setAudioBusy(true)
    setAudioError('')
    try {
      await getAudio().startFile(file)
      setStudio((state) => ({
        ...state,
        audio: { ...state.audio, enabled: true, source: 'file', fileName: file.name },
      }))
      notify(`Audio loaded · ${file.name}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not decode that audio file'
      setAudioError(message)
      notify(message, 'error')
    } finally {
      setAudioBusy(false)
    }
  }

  const stopAudio = () => {
    audioRef.current?.stop()
    setStudio((state) => ({ ...state, audio: { ...state.audio, enabled: false } }))
    setAudioLevels(EMPTY_LEVELS)
    notify('Audio input stopped')
  }

  // ---------------------------------------------------------------- history
  const serialize = (snap: StudioSnapshot) => JSON.stringify(snap)

  useEffect(() => {
    pendingRef.current = studio
    if (applyingHistoryRef.current) {
      applyingHistoryRef.current = false
      committedRef.current = studio
      return
    }
    window.clearTimeout(commitTimerRef.current)
    commitTimerRef.current = window.setTimeout(() => {
      if (serialize(committedRef.current) === serialize(pendingRef.current)) return
      pastRef.current.push(committedRef.current)
      if (pastRef.current.length > 80) pastRef.current.shift()
      futureRef.current = []
      committedRef.current = pendingRef.current
      setHistoryTick((v) => v + 1)
    }, 380)
    return () => window.clearTimeout(commitTimerRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio])

  const applySnapshot = (snapshot: StudioSnapshot, resetClockFlag: boolean) => {
    applyingHistoryRef.current = true
    setStudio({ ...snapshot, audio: { ...snapshot.audio, enabled: false } })
    if (resetClockFlag) resetClock()
    if (snapshot.engineId !== studioRef.current.engineId || snapshot.seed !== studioRef.current.seed) {
      setEngineReady(false)
      void nextFrame().then(() => setEngineReady(true))
    }
    setPresetId('custom')
  }

  const flushHistory = () => {
    window.clearTimeout(commitTimerRef.current)
    if (serialize(committedRef.current) !== serialize(pendingRef.current)) {
      pastRef.current.push(committedRef.current)
      if (pastRef.current.length > 80) pastRef.current.shift()
      committedRef.current = pendingRef.current
      futureRef.current = []
    }
  }

  const undo = () => {
    flushHistory()
    const previous = pastRef.current.pop()
    if (!previous) {
      notify('Nothing to undo')
      return
    }
    futureRef.current.push(committedRef.current)
    applySnapshot(previous, false)
    setHistoryTick((v) => v + 1)
    notify('Undo')
  }

  const redo = () => {
    const next = futureRef.current.pop()
    if (!next) {
      notify('Nothing to redo')
      return
    }
    pastRef.current.push(committedRef.current)
    applySnapshot(next, false)
    setHistoryTick((v) => v + 1)
    notify('Redo')
  }

  // ---------------------------------------------------------------- project I/O
  const makeSnapshot = (): StudioSnapshot => ({ ...studioRef.current, audio: { ...studioRef.current.audio, enabled: false } })

  const saveProject = () => {
    const json = snapshotJson(makeSnapshot())
    downloadBlob(new Blob([json], { type: 'application/json' }), `generative-art-project-${Date.now()}.json`)
    notify('Project saved')
  }

  const loadProject = async (file: File) => {
    try {
      const text = await file.text()
      const snapshot = sanitizeSnapshot(JSON.parse(text))
      if (!snapshot) throw new Error('That file is not a valid project')
      applySnapshot(snapshot, true)
      setResetToken((v) => v + 1)
      notify('Project loaded')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load project'
      notify(message, 'error')
    }
  }

  const share = async () => {
    const encoded = encodeSnapshot(makeSnapshot())
    const url = `${window.location.origin}${window.location.pathname}#p=${encoded}`
    try {
      await navigator.clipboard.writeText(url)
      notify('Share link copied to clipboard')
    } catch {
      window.prompt('Copy this share link', url)
    }
  }

  // ---------------------------------------------------------------- capture
  const restorePreviewSize = () => {
    const engine = engineRef.current
    const wrap = stageRef.current
    if (!engine || !wrap) return
    const rect = wrap.getBoundingClientRect()
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    engine.resize(rect.width, rect.height, dpr)
    lastSizeRef.current = { width: rect.width, height: rect.height }
  }

  const currentLoop = () => {
    const timeline = studioRef.current.timeline
    if (!timeline.animate || !timeline.loop || timeline.duration <= 0) return null
    return Math.min(0.999999, (playheadRef.current % timeline.duration) / timeline.duration)
  }

  const screenshot = () => {
    const engine = engineRef.current
    if (!engine) return
    const current = studioRef.current
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    const size = computeCaptureSize(rect.width, rect.height, recSettings.height)
    const out = document.createElement('canvas')
    out.width = size.width
    out.height = size.height
    const ctx = out.getContext('2d')
    if (!ctx) return
    const compositor = compositorRef.current
    if (!compositor) return
    const metaInfo = ENGINE_MAP[current.engineId]
    if (metaInfo.nativeExport && !recordingRef.current) {
      try {
        engine.resize(size.width, size.height, 1)
        const effective = resolveParams(current.engineId, current.params, current.timeline, playheadRef.current, current.audio, null)
        engine.step({ dt: 0, loop: currentLoop(), paletteId: current.paletteId }, effective, pointerRef.current)
        compositor.draw(ctx, engine.canvas, size.width, size.height, current.post, engine.pixelated)
      } finally {
        restorePreviewSize()
      }
    } else {
      compositor.draw(ctx, engine.canvas, size.width, size.height, current.post, engine.pixelated)
    }
    out.toBlob((blob) => {
      if (!blob) return
      downloadBlob(blob, `generative-art-${Date.now()}-${size.width}x${size.height}.png`)
      notify(`PNG still exported · ${size.width}×${size.height}`)
    }, 'image/png')
  }

  const stopRecordingInternal = useCallback(() => {
    window.clearTimeout(autoStopTimer.current)
    window.clearInterval(recTimer.current)
    countdownCancelRef.current = true
    if (recStateRef.current === 'countdown') {
      setRecState('idle')
      recordingRef.current = false
      return
    }
    const recorder = recorderRef.current
    recordingRef.current = false
    // Always finalize when we believe a take is running, even if the recorder
    // reports inactive: stop() flushes whatever was captured, and the watchdog
    // below guarantees the UI can never wedge in REC/ENCODING if the callback
    // never arrives.
    if (recorder && (recorder.active || recStateRef.current === 'recording')) {
      recorder.stop()
      setRecState('processing')
      window.clearTimeout(stopWatchdogTimer.current)
      stopWatchdogTimer.current = window.setTimeout(() => {
        if (recStateRef.current === 'processing') {
          setRecState('idle')
          restorePreviewSize()
          notify('Recording could not be finalized. Try a shorter or lower-resolution take.', 'error')
        }
      }, 8000)
    }
    restorePreviewSize()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const startRecording = async () => {
    if (!recordingSupported) {
      notify('Video recording is not supported in this browser', 'error')
      return
    }
    const engine = engineRef.current
    const rect = stageRef.current?.getBoundingClientRect()
    if (!engine || !rect) return
    const settings = recSettingsRef.current
    const size = computeCaptureSize(rect.width, rect.height, settings.height)
    setTab('capture')
    setLastRecording((previous) => {
      if (previous) URL.revokeObjectURL(previous.url)
      return previous
    })
    countdownCancelRef.current = false
    recordingRef.current = false
    if (settings.countdown > 0) {
      setRecState('countdown')
      for (let i = settings.countdown; i > 0; i -= 1) {
        if (countdownCancelRef.current) {
          setCountdownLeft(0)
          setRecState('idle')
          return
        }
        setCountdownLeft(i)
        await sleep(1000)
      }
      setCountdownLeft(0)
      if (countdownCancelRef.current) {
        setRecState('idle')
        return
      }
    }

    const metaInfo = ENGINE_MAP[studioRef.current.engineId]
    if (metaInfo.nativeExport) {
      engine.resize(size.width, size.height, 1)
    }
    if (!recordCanvasRef.current) recordCanvasRef.current = document.createElement('canvas')
    const recordCanvas = recordCanvasRef.current
    recordCanvas.width = size.width
    recordCanvas.height = size.height
    const recordCtx = recordCanvas.getContext('2d', { alpha: false })
    if (recordCtx) {
      recordCtx.fillRect(0, 0, size.width, size.height)
      // Seed the recording with the current frame so the first captured frame is artwork, not black.
      // The present canvas is used when available because WebGL engine buffers are cleared
      // after presentation; the present canvas always holds the last composited frame.
      const seedSource = presentRef.current && presentRef.current.width > 0 ? presentRef.current : engine.canvas
      compositorRef.current?.draw(
        recordCtx,
        seedSource,
        size.width,
        size.height,
        studioRef.current.post,
        engine.pixelated,
      )
    }
    if (!recorderRef.current) recorderRef.current = new CanvasRecorder()
    recordingRef.current = true
    setRecElapsed(0)
    const started = performance.now()
    window.clearInterval(recTimer.current)
    recTimer.current = window.setInterval(() => {
      setRecElapsed((performance.now() - started) / 1000)
    }, 200)
    try {
      recorderRef.current.start(recordCanvas, size.width, size.height, { ...settings, mime: supportedMime }, (result) => {
        recordingRef.current = false
        window.clearTimeout(stopWatchdogTimer.current)
        window.clearInterval(recTimer.current)
        setRecElapsed(result.seconds)
        setRecState('idle')
        setLastRecording((previous) => {
          if (previous) URL.revokeObjectURL(previous.url)
          return result
        })
        lastRecordingUrlRef.current = result.url
        restorePreviewSize()
        notify(`Recording ready · ${formatBytes(result.blob.size)}`)
      })
      setRecState('recording')
      if (settings.duration > 0) {
        window.clearTimeout(autoStopTimer.current)
        autoStopTimer.current = window.setTimeout(() => stopRecordingInternal(), settings.duration * 1000)
      }
    } catch (error) {
      recordingRef.current = false
      setRecState('idle')
      restorePreviewSize()
      const message = error instanceof Error ? error.message : 'Could not start recording'
      notify(message, 'error')
    }
  }

  const saveLastRecording = () => {
    if (!lastRecording) return
    downloadBlob(lastRecording.blob, lastRecording.filename)
  }

  const discardLastRecording = () => {
    if (lastRecording) URL.revokeObjectURL(lastRecording.url)
    setLastRecording(null)
    lastRecordingUrlRef.current = ''
  }

  const exportSequence = async () => {
    const engine = engineRef.current
    const rect = stageRef.current?.getBoundingClientRect()
    if (!engine || !rect || exportingRef.current) return
    const settings = recSettingsRef.current
    const total = Math.round(settings.fps * settings.duration)
    const limit = settings.height >= 2160 ? 90 : settings.height >= 1440 ? 180 : settings.height >= 1080 ? 360 : 600
    if (total > limit) {
      notify(`Too many frames for this resolution. Limit is ${limit}.`, 'error')
      return
    }
    const size = computeCaptureSize(rect.width, rect.height, settings.height)
    const out = document.createElement('canvas')
    out.width = size.width
    out.height = size.height
    const ctx = out.getContext('2d')
    const compositor = compositorRef.current
    if (!ctx || !compositor) return
    const current = studioRef.current
    const metaInfo = ENGINE_MAP[current.engineId]
    exportingRef.current = true
    exportCancelRef.current = false
    setExportState({ active: true, progress: 0, total, cancelled: false })
    const entries: ZipEntry[] = []
    try {
      if (metaInfo.nativeExport) engine.resize(size.width, size.height, 1)
      engine.reset(current.seed, current.params)
      const dt = 1 / settings.fps
      const neutral: PointerState = { ...EMPTY_POINTER }
      const present = presentCtxRef.current
      for (let i = 0; i < total; i += 1) {
        if (exportCancelRef.current) break
        const seconds = i * dt
        const timelineT =
          current.timeline.duration > 0 ? seconds % current.timeline.duration : seconds
        const loop =
          current.timeline.animate && current.timeline.loop && current.timeline.duration > 0
            ? Math.min(0.999999, timelineT / current.timeline.duration)
            : null
        const effective = resolveParams(
          current.engineId,
          current.params,
          current.timeline,
          timelineT,
          null,
          null,
        )
        engine.step({ dt, loop, paletteId: current.paletteId }, effective, neutral)
        compositor.draw(ctx, engine.canvas, size.width, size.height, current.post, engine.pixelated)
        const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, 'image/png'))
        if (blob) {
          entries.push({
            name: `frame_${String(i + 1).padStart(5, '0')}.png`,
            data: new Uint8Array(await blob.arrayBuffer()),
          })
        }
        if (i % 2 === 0) setExportState({ active: true, progress: i + 1, total, cancelled: false })
        if (present && i % 4 === 0) {
          const canvas = presentRef.current
          if (canvas) {
            present.setTransform(1, 0, 0, 1, 0, 0)
            present.drawImage(out, 0, 0, canvas.width, canvas.height)
          }
        }
        await nextFrame()
      }
      if (!exportCancelRef.current && entries.length) {
        const zip = buildZip(entries)
        downloadBlob(zip, `generative-art-frames-${size.width}x${size.height}-${Date.now()}.zip`)
        notify(`${entries.length} PNG frames exported · ${formatBytes(zip.size)}`)
      } else if (exportCancelRef.current) {
        notify('Frame export cancelled')
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Frame export failed'
      notify(message, 'error')
    } finally {
      restorePreviewSize()
      engine.reset(current.seed, current.params)
      resetClock()
      exportingRef.current = false
      setExportState(null)
    }
  }

  const cancelSequence = () => {
    exportCancelRef.current = true
    setExportState((state) => (state ? { ...state, cancelled: true } : state))
  }

  // ---------------------------------------------------------------- fullscreen + keyboard
  const fullscreen = () => {
    const wrap = stageRef.current
    if (!wrap) return
    if (!document.fullscreenElement) void wrap.requestFullscreen?.()
    else void document.exitFullscreen?.()
  }

  const actionsRef = useRef({
    undo,
    redo,
    randomize,
    mutate,
    fullscreen,
    screenshot,
    toggleTimeline: () => setTimelineOpen((v) => !v),
    toggleAnimate: () =>
      setStudio((state) => ({ ...state, timeline: { ...state.timeline, animate: !state.timeline.animate } })),
    toggleRunning: () => setRunning((v) => !v),
  })
  actionsRef.current = {
    undo,
    redo,
    randomize,
    mutate,
    fullscreen,
    screenshot,
    toggleTimeline: () => setTimelineOpen((v) => !v),
    toggleAnimate: () =>
      setStudio((state) => ({ ...state, timeline: { ...state.timeline, animate: !state.timeline.animate } })),
    toggleRunning: () => setRunning((v) => !v),
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const typing =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) actionsRef.current.redo()
        else actionsRef.current.undo()
        return
      }
      if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        actionsRef.current.redo()
        return
      }
      if (typing) return
      const key = event.key.toLowerCase()
      if (event.code === 'Space') {
        event.preventDefault()
        actionsRef.current.toggleRunning()
      } else if (key === 'r') {
        actionsRef.current.randomize()
      } else if (key === 'm') {
        actionsRef.current.mutate()
      } else if (key === 'f') {
        actionsRef.current.fullscreen()
      } else if (key === 't') {
        actionsRef.current.toggleTimeline()
      } else if (key === 'a') {
        actionsRef.current.toggleAnimate()
      } else if (key === 'p') {
        actionsRef.current.screenshot()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    return () => {
      window.clearTimeout(toastTimer.current)
      window.clearInterval(recTimer.current)
      window.clearTimeout(autoStopTimer.current)
      recorderRef.current?.dispose()
      audioRef.current?.dispose()
      if (lastRecordingUrlRef.current) URL.revokeObjectURL(lastRecordingUrlRef.current)
    }
  }, [])

  // ---------------------------------------------------------------- render
  const canUndo = pastRef.current.length > 0
  const canRedo = futureRef.current.length > 0
  void historyTick
  const timelineTracks = Object.keys(studio.timeline.tracks).filter((key) => key.startsWith(`${studio.engineId}.`)).length
  const loopActive = studio.timeline.animate && studio.timeline.loop
  const presetName = PRESETS.find((p) => p.id === presetId)?.name ?? 'Custom experiment'

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Activity size={18} /></div>
          <div className="brand-text">
            <strong>GENERATIVE</strong>
            <span>ART STUDIO <i>0.2</i></span>
          </div>
        </div>
        <div className="top-center">
          <span className={`live-dot ${running ? '' : 'paused'}`} />
          <span className="top-engine">{meta.name}</span>
          <span className="top-sep">/</span>
          <span className="top-preset">{presetName}</span>
          {loopActive && <span className="top-badge">LOOP</span>}
        </div>
        <div className="top-actions">
          <button className="icon-btn" title="Undo (⌘Z)" onClick={undo} disabled={!canUndo}><Undo2 size={16} /></button>
          <button className="icon-btn" title="Redo (⇧⌘Z)" onClick={redo} disabled={!canRedo}><Redo2 size={16} /></button>
          <button className="icon-btn" title="Shortcuts & about" onClick={() => setHelpOpen(true)}><CircleHelp size={16} /></button>
          <button className="icon-btn" title="Fullscreen canvas (F)" onClick={fullscreen}><Expand size={16} /></button>
          <button className="icon-btn" title="Export PNG still (P)" onClick={screenshot} disabled={!engineReady}><Camera size={16} /></button>
          <button className="export-btn" onClick={screenshot} disabled={!engineReady}>
            <Image size={14} /> Still
          </button>
          <button
            className={`quick-rec ${recState === 'recording' ? 'live' : ''}`}
            title="Open capture studio"
            onClick={() => {
              setTab('capture')
              setTimelineOpen((open) => open && true)
            }}
          >
            <Radio size={14} /> <span className="quick-rec-label">{recState === 'recording' ? 'REC' : 'Record'}</span>
          </button>
        </div>
      </header>

      <div className={`workspace ${timelineOpen ? 'with-timeline' : ''}`}>
        <LeftPanel
          engineId={studio.engineId}
          presetId={presetId}
          onEngine={changeEngine}
          onPreset={loadPreset}
          onRandomize={randomize}
          onMutate={mutate}
        />

        <section className="stage-column">
          <EngineStrip engineId={studio.engineId} onEngine={changeEngine} />
          <div className="stage-toolbar">
            <div className="stage-title-wrap">
              <span className="eyebrow mono">LIVE CANVAS / 01</span>
              <div className="stage-title-line">
                <h1>{meta.name}</h1>
                <span className="stage-tagline">{meta.tagline}</span>
              </div>
              <div className="stage-sub">
                <span className="mono">SEED {studio.seed}</span>
                <span className="dot-sep">·</span>
                <span className="mono">{timelineTracks ? `${timelineTracks} animated params` : latestHint(studio.engineId)}</span>
              </div>
            </div>
            <div className="stage-tools">
              <div className="stage-stat mono"><span>{fps} FPS</span><span>{stageSize.width.toFixed(0)}×{stageSize.height.toFixed(0)}</span></div>
              <button className="btn small" onClick={() => setRunning((v) => !v)} title="Space">
                {running ? <Pause size={12} /> : <Play size={12} />} {running ? 'Pause' : 'Play'}
              </button>
              <button className="icon-btn small" title="Restart simulation with current seed" onClick={() => { setStudio((s) => ({ ...s })); resetClock(); setResetToken((v) => v + 1) }}>
                <RotateCcw size={14} />
              </button>
              <button className="icon-btn small" title="Randomize (R)" onClick={randomize}><Shuffle size={14} /></button>
              <button
                className={`icon-btn small ${studio.timeline.animate ? 'accent' : ''}`}
                title="Toggle animation (A)"
                onClick={() => setStudio((s) => ({ ...s, timeline: { ...s.timeline, animate: !s.timeline.animate } }))}
              >
                <Sparkles size={14} />
              </button>
              <button className={`btn small ${timelineOpen ? 'active' : ''}`} onClick={() => setTimelineOpen((v) => !v)} title="Toggle timeline (T)">
                <SlidersHorizontal size={12} /> Timeline
              </button>
            </div>
          </div>

          <div className="canvas-wrap" ref={stageRef}>
            <canvas
              ref={presentRef}
              className="stage-canvas"
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={pointerUp}
              onPointerLeave={pointerLeave}
              onContextMenu={(e) => e.preventDefault()}
            />
            <div className="canvas-overlay tl mono">
              <span className="ov-label">GAS / {studio.engineId.toUpperCase()}</span>
              <span className="ov-sub">{meta.loopSafe ? 'LOOP-SAFE ENGINE' : 'IRREVERSIBLE SIM'}</span>
            </div>
            <div className="canvas-overlay tr mono">
              <span>{meta.nativeExport ? 'GPU NATIVE' : 'GPU / CPU'}</span>
              <span className="ov-sub">{capture.width}×{capture.height} CAPTURE</span>
            </div>
            <div className="canvas-overlay bl mono">
              <span>DRAG TO INTERACT · WHEEL TO ZOOM</span>
            </div>
            <div className="canvas-overlay br mono">
              <span className={running ? 'green' : 'amber'}>{running ? '● SIMULATING' : 'Ⅱ PAUSED'}</span>
              <span className="ov-sub">{formatTime(studio.timeline.animate ? playhead : simTime)}</span>
            </div>

            {recState === 'countdown' && (
              <div className="countdown-overlay"><span>{countdownLeft}</span><small>STARTING CAPTURE</small></div>
            )}
            {recState === 'recording' && (
              <div className="rec-overlay mono"><span className="rec-pulse" /> REC {formatTime(recElapsed)}</div>
            )}
            {exportState?.active && (
              <div className="export-overlay">
                <div className="export-card">
                  <span className="mono">RENDERING FRAME SEQUENCE</span>
                  <strong>{Math.round((exportState.progress / exportState.total) * 100)}%</strong>
                  <div className="export-bar large"><i style={{ width: `${(exportState.progress / exportState.total) * 100}%` }} /></div>
                  <small>{exportState.progress} / {exportState.total} frames · {capture.width}×{capture.height}</small>
                  <button className="btn small" onClick={cancelSequence}><X size={12} /> Cancel</button>
                </div>
              </div>
            )}
            {engineError && (
              <div className="error-overlay">
                <div>
                  <strong>Rendering engine error</strong>
                  <p>{engineError}</p>
                  <small>Try another engine or reload the page. WebGL2 + float render targets are required for the simulation engines.</small>
                </div>
              </div>
            )}
            {!engineReady && !engineError && <div className="loading-overlay mono">INITIALISING ENGINE…</div>}
          </div>

          <div className="transport">
            <div className="transport-group">
              <button className="transport-btn" onClick={() => setRunning((v) => !v)} title="Play / pause">
                {running ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <span className={`status ${running ? 'on' : ''}`}>{running ? 'RUNNING' : 'PAUSED'}</span>
              <span className="transport-divider" />
              <span className="mono transport-label">{studio.timeline.animate ? 'TIMELINE' : 'SIM TIME'}</span>
              <strong className="mono time-read">{formatTime(studio.timeline.animate ? playhead : simTime)}</strong>
            </div>
            <div className="transport-group center">
              <span className="mono transport-label">SEED</span>
              <strong className="mono time-read">{studio.seed}</strong>
              <button className="text-btn" onClick={newSeed}><RefreshCw size={12} /> New seed</button>
            </div>
            <div className="transport-group">
              <span className={`loop-state ${loopActive ? 'on' : ''}`}>{loopActive ? '∞ LOOP ACTIVE' : 'FREE TIME'}</span>
              <button className="text-btn" onClick={undo}><Undo2 size={12} /> Undo</button>
              <button className="text-btn" onClick={() => setHelpOpen(true)}><CircleHelp size={12} /> Help</button>
            </div>
          </div>
        </section>

        <aside className="right-panel panel">
          <div className="tabs">
            <button className={tab === 'controls' ? 'active' : ''} onClick={() => setTab('controls')}><SlidersHorizontal size={13} /> Controls</button>
            <button className={tab === 'fx' ? 'active' : ''} onClick={() => setTab('fx')}><Sparkles size={13} /> FX</button>
            <button className={tab === 'capture' ? 'active' : ''} onClick={() => setTab('capture')}><Video size={13} /> Capture</button>
          </div>
          <div className="right-scroll">
            {tab === 'controls' && (
              <ParameterPanel
                engineId={studio.engineId}
                params={studio.params}
                timeline={studio.timeline}
                playhead={playhead}
                paletteId={studio.paletteId}
                audioOverrides={studio.audioOverrides}
                onChange={updateParams}
                onKeyframe={addKey}
                onResetParam={resetParam}
                onPalette={changePalette}
                onResetAll={resetAllParams}
                onAudioAutoChange={setAudioAuto}
              />
            )}
            {tab === 'fx' && (
              <EffectsPanel
                post={studio.post}
                onPostChange={changePost}
                audio={studio.audio}
                levels={audioLevels}
                audioBusy={audioBusy}
                audioError={audioError}
                onAudioChange={changeAudio}
                onMic={startMic}
                onFile={startAudioFile}
                onStopAudio={stopAudio}
                onResetPost={() => setStudio((s) => ({ ...s, post: { ...DEFAULT_POST } }))}
              />
            )}
            {tab === 'capture' && (
              <CapturePanel
                recSettings={recSettings}
                onRecSettings={setRecSettings}
                recState={recState}
                onStartRecording={startRecording}
                onStopRecording={stopRecordingInternal}
                elapsed={recElapsed}
                lastRecording={lastRecording}
                onSaveLast={saveLastRecording}
                onDiscardLast={discardLastRecording}
                exportState={exportState}
                onExportSequence={exportSequence}
                onCancelExport={cancelSequence}
                onScreenshot={screenshot}
                onExportProject={saveProject}
                onImportProject={loadProject}
                onShare={share}
                onResetSeed={newSeed}
                seed={studio.seed}
                captureSize={capture}
                mime={supportedMime || recSettings.mime}
                onHelp={() => setHelpOpen(true)}
                recordingSupported={recordingSupported}
                canCapture={engineReady}
              />
            )}
          </div>
        </aside>
      </div>

      <TimelinePanel
        open={timelineOpen}
        engineId={studio.engineId}
        params={studio.params}
        timeline={studio.timeline}
        playhead={playhead}
        running={running}
        onOpenChange={setTimelineOpen}
        onTimelineChange={updateTimeline}
        onPlayhead={seek}
        onToggleRunning={() => setRunning((v) => !v)}
        canAnimate={meta.loopSafe}
      />

      <footer className="footer mono">
        <span className="footer-left"><span className={`live-dot ${running ? '' : 'paused'}`} /> LOCAL RENDERING · NO CLOUD</span>
        <span className="footer-center">
          SPACE play · R randomize · M mutate · P still · T timeline · A animate · F fullscreen
        </span>
        <span className="footer-right">v0.2 · GPU SIMULATIONS · {studio.engineId === 'cells' || studio.engineId === 'particles' ? 'CPU HYBRID' : 'WEBGL2'}</span>
      </footer>

      {helpOpen && (
        <div className="modal-backdrop" onClick={() => setHelpOpen(false)}>
          <div className="help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="help-head">
              <div>
                <span className="eyebrow mono">GENERATIVE ART STUDIO / 0.2</span>
                <h2>An artistic laboratory, not a filter.</h2>
              </div>
              <button className="icon-btn" onClick={() => setHelpOpen(false)}><X size={16} /></button>
            </div>
            <p className="help-lead">
              Six independent engines share one render pipeline, one timeline and one capture studio. Everything runs
              locally in your browser — no account, no upload, no cloud rendering.
            </p>
            <div className="help-grid">
              <div>
                <h3>Engines</h3>
                <ul>
                  <li><b>Reaction–Diffusion</b> — real Gray–Scott solver, ping-pong float targets.</li>
                  <li><b>Fluid</b> — GPU advection, vorticity confinement and pressure projection.</li>
                  <li><b>Particles</b> — curl-noise fields with up to 120k trails.</li>
                  <li><b>Fractals</b> — Mandelbrot, Julia, Burning Ship, Tricorn, Celtic.</li>
                  <li><b>Noise & Waves</b> — domain-warped fBm, marble, contour and cymatic fields.</li>
                  <li><b>Cellular Automata</b> — cyclic waves, Conway life, Brian’s brain, Seeds.</li>
                </ul>
              </div>
              <div>
                <h3>Workflow</h3>
                <ul>
                  <li>Drag on the canvas to seed, paint or stir.</li>
                  <li>Click the <b>diamond</b> beside a parameter to keyframe it at the playhead.</li>
                  <li>Enable <b>Animate + Loop</b> for seamless loops on loop-safe engines.</li>
                  <li>Record video, export a PNG still or render a deterministic PNG sequence ZIP.</li>
                  <li>Use <b>Save JSON</b> or <b>Copy link</b> to reproduce a seed and parameter set.</li>
                  <li>Audio reactivity uses the mic or a local file; audio is never recorded.</li>
                </ul>
              </div>
            </div>
            <div className="shortcut-grid">
              <span><kbd>Space</kbd> play / pause</span>
              <span><kbd>R</kbd> randomize</span>
              <span><kbd>M</kbd> mutate</span>
              <span><kbd>P</kbd> PNG still</span>
              <span><kbd>T</kbd> timeline</span>
              <span><kbd>A</kbd> animate</span>
              <span><kbd>F</kbd> fullscreen</span>
              <span><kbd>⌘Z</kbd> undo</span>
            </div>
            <button className="btn primary" onClick={() => setHelpOpen(false)}>Back to the studio</button>
          </div>
        </div>
      )}

      {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}
    </div>
  )
}

function latestHint(engineId: EngineId): string {
  switch (engineId) {
    case 'reaction':
      return 'drag to seed chemistry'
    case 'particles':
      return 'drag to bend the field'
    case 'fluid':
      return 'drag to stir ink'
    case 'fractals':
      return 'drag to pan · wheel to zoom'
    case 'noise':
      return 'drag to pan · wheel to zoom'
    case 'cells':
      return 'drag to paint cells'
  }
}
