import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowLeftRight,
  BookOpen,
  Camera,
  CircleHelp,
  Download,
  Expand,
  Image,
  Maximize2,
  MonitorPlay,
  Music,
  Pause,
  Play,
  Radio,
  Redo2,
  RefreshCw,
  RotateCcw,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Square,
  Undo2,
  Video,
  WandSparkles,
  X,
  Zap,
} from 'lucide-react'
import { ENGINE_MAP, ENGINES, PRESETS, defaultParams, mergeParams } from './studio/catalog'
import { PALETTES } from './studio/palettes'
import {
  DEFAULT_AUDIO,
  DEFAULT_POST,
  DEFAULT_RECORDING,
  DEFAULT_SHOW,
  EMPTY_LEVELS,
  captureSize as computeCaptureSize,
  createInitialState,
  defaultDeck,
  encodeSnapshot,
  formatBytes,
  formatTime,
  mutateEngine,
  randomizeEngine,
  readSnapshotFromLocation,
  sanitizeSnapshot,
  sceneFromPreset,
  sceneFromState,
  snapshotJson,
} from './studio/defaults'
import type {
  AudioLevels,
  AudioSettings,
  DeckState,
  EngineId,
  EngineInstance,
  MidiBinding,
  MidiSetting,
  ParamMap,
  PointerState,
  PostParams,
  RecordingSettings,
  SceneState,
  ShowSettings,
  StudioSnapshot,
  TimelineState,
} from './studio/types'
import { createEngine } from './engines/registry'
import { Compositor } from './studio/compositor'
import { AudioEngine } from './studio/audio'
import { TapTempo } from './studio/beat'
import { CanvasRecorder, bestMime, type RecordResult } from './studio/recorder'
import { buildZip, downloadBlob, type ZipEntry } from './studio/zip'
import { resolveParams } from './studio/timeline'
import { addKeyframe } from './studio/timeline'
import { loadAutosave, saveAutosave } from './studio/autosave'
import { initInstallPrompt, isIos, isStandalone, onInstallAvailability, promptInstall } from './studio/pwa'
import { detectWebGLSupport, engineNeedsWebGL, fallbackEngineFor } from './studio/webgl'
import { OutputWindow } from './studio/outputWindow'
import { LearnPanel } from './components/LearnPanel'
import { useMidiController } from './hooks/useMidi'
import { EngineStrip, LeftPanel } from './components/LeftPanel'
import { ParameterPanel } from './components/ParameterPanel'
import { EffectsPanel } from './components/EffectsPanel'
import { ShowPanel } from './components/ShowPanel'
import { CapturePanel, type ExportState, type RecordState } from './components/CapturePanel'
import { TimelinePanel } from './components/TimelinePanel'
import type { ParamDef } from './studio/types'
import { getSyncFactor } from './studio/beatSync'

type Tab = 'controls' | 'fx' | 'show' | 'capture' | 'learn'
type Size = { width: number; height: number }
type Transition = {
  engine: EngineInstance
  scene: SceneState
  target: 'a' | 'b' | null
  startedAt: number
  duration: number
}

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
  const initialSourceRef = useRef<'share' | 'autosave' | 'fresh'>('fresh')
  if (!initialRef.current) {
    const shared = readSnapshotFromLocation()
    if (shared) {
      initialRef.current = shared
      initialSourceRef.current = 'share'
    } else {
      const saved = loadAutosave()
      if (saved) {
        initialRef.current = saved.snapshot
        initialSourceRef.current = 'autosave'
      } else {
        initialRef.current = createInitialState()
      }
    }
  }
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
  const gl = useMemo(() => detectWebGLSupport(), [])
  const [showMode, setShowMode] = useState(false)
  const [blackout, setBlackout] = useState(false)
  const [freeze, setFreeze] = useState(false)
  const [outputOpen, setOutputOpen] = useState(false)
  const [installAvailable, setInstallAvailable] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [transitionTarget, setTransitionTarget] = useState<'a' | 'b' | null>(null)
  const [transitionProgress, setTransitionProgress] = useState(0)
  const [audioReloadNote, setAudioReloadNote] = useState('')
  const [glNoticeDismissed, setGlNoticeDismissed] = useState(false)

  const stageRef = useRef<HTMLDivElement>(null)
  const presentRef = useRef<HTMLCanvasElement>(null)
  const presentCtxRef = useRef<CanvasRenderingContext2D | null>(null)
  const compositorRef = useRef<Compositor | null>(null)
  const engineRef = useRef<EngineInstance | null>(null)
  const transitionRef = useRef<Transition | null>(null)
  const startTransitionRef = useRef<(scene: SceneState, target: 'a' | 'b' | null) => void>(() => {})
  const adoptedRef = useRef<{ engineId: EngineId; seed: number; engine: EngineInstance } | null>(null)
  const lastBarRef = useRef(-1)
  const audioRef = useRef<AudioEngine | null>(null)
  const outputWindowRef = useRef<OutputWindow | null>(null)
  const tapTempoRef = useRef(new TapTempo())
  const recorderRef = useRef<CanvasRecorder | null>(null)
  const recordCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const pointerRef = useRef<PointerState>({ ...EMPTY_POINTER })
  const studioRef = useRef(studio)
  studioRef.current = studio
  const playheadRef = useRef(0)
  const simTimeRef = useRef(0)
  const runningRef = useRef(true)
  runningRef.current = running
  const blackoutRef = useRef(false)
  blackoutRef.current = blackout
  const freezeRef = useRef(false)
  freezeRef.current = freeze
  const showModeRef = useRef(false)
  showModeRef.current = showMode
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

  // Restored session notice (shared links never carry audio files; browsers
  // never resume autoplayed audio on refresh).
  useEffect(() => {
    const saved = initialRef.current
    if (!saved) return
    const source = initialSourceRef.current
    if (source === 'autosave') notify('Restored your autosaved show')
    if (source === 'share') notify('Shared show loaded · load your own track in FX if needed')
    if (source !== 'fresh' && saved.audio.fileName) {
      setAudioReloadNote(
        source === 'share'
          ? `This shared link includes the visual setup, not the music file “${saved.audio.fileName}”. Open FX → Audio file to load your track and restart reactivity.`
          : `Restored your autosaved show. Browsers require you to reload audio: open FX → Audio file to restart “${saved.audio.fileName}”.`,
      )
    }
  }, [notify])

  // Installable PWA prompt.
  useEffect(() => {
    const detachPrompt = initInstallPrompt()
    const off = onInstallAvailability(setInstallAvailable)
    return () => {
      off()
      detachPrompt()
    }
  }, [])

  // Local autosave so a refresh never loses the show setup (audio.enabled stays
  // false in storage for the same reason snapshots force it off).
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveAutosave({ ...studio, audio: { ...studio.audio, enabled: false } })
    }, 450)
    return () => window.clearTimeout(timer)
  }, [studio])

  // Show mode takes over the whole viewport; stop the page behind it scrolling.
  useEffect(() => {
    document.body.classList.toggle('show-mode-active', showMode)
    return () => document.body.classList.remove('show-mode-active')
  }, [showMode])

  // Keep the output-window button in sync if the popup is closed from its own
  // window (Esc) or by the browser.
  useEffect(() => {
    const id = window.setInterval(() => {
      const out = outputWindowRef.current
      if (out) setOutputOpen(out.isOpen)
    }, 600)
    return () => window.clearInterval(id)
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
    engineErrorRef.current = false

    // A deck crossfade can hand over its already-running target engine to the
    // lifecycle so the swap happens without dropping a frame.
    const adopted = adoptedRef.current
    if (adopted && adopted.engineId === studio.engineId && adopted.seed === studio.seed) {
      adoptedRef.current = null
      const instance = adopted.engine
      engineRef.current = instance
      setEngineReady(true)
      setEngineError('')
      return () => {
        if (engineRef.current === instance) engineRef.current = null
        instance.dispose()
      }
    }

    // WebGL2 machines: auto-fall back to the CPU engine with a clear notice.
    if (engineNeedsWebGL(studio.engineId) && !gl.supported) {
      const fallback = fallbackEngineFor(studio.engineId)
      const currentName = ENGINE_MAP[studio.engineId].name
      const fallbackName = ENGINE_MAP[fallback].name
      setEngineReady(false)
      setEngineError('')
      notify(
        `${currentName} needs WebGL2 (${gl.reason || 'not available'}). Switched to ${fallbackName}.`,
        'error',
      )
      setStudio((state) =>
        state.engineId === fallback
          ? state
          : { ...state, engineId: fallback, params: mergeParams(fallback, undefined) },
      )
      setPresetId('custom')
      setResetToken((v) => v + 1)
      return
    }

    let instance: EngineInstance | null = null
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
      // A machine that has WebGL2 but cannot initialise float-target shaders
      // gets the same CPU fallback as a machine without WebGL2 at all.
      if (engineNeedsWebGL(studio.engineId)) {
        const fallback = fallbackEngineFor(studio.engineId)
        notify(
          `${ENGINE_MAP[studio.engineId].name} failed to initialise (${message}). Switched to ${ENGINE_MAP[fallback].name}.`,
          'error',
        )
        setStudio((state) => ({
          ...state,
          engineId: fallback,
          params: mergeParams(fallback, undefined),
        }))
        setPresetId('custom')
        setResetToken((v) => v + 1)
        setEngineReady(false)
        return
      }
      setEngineError(message)
      setEngineReady(false)
      engineRef.current = null
    }
    return () => {
      if (engineRef.current === instance) engineRef.current = null
      instance?.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studio.engineId, studio.seed, resetToken, gl])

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

    const fillBlack = (ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number) => {
      if (alpha <= 0) return
      ctx.save()
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = 1
      ctx.filter = 'none'
      ctx.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, alpha))})`
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }

    const paint = (
      ctx: CanvasRenderingContext2D,
      main: EngineInstance,
      w: number,
      h: number,
      gate: number,
      levels: AudioLevels | null,
      black: boolean,
      mix = 0,
    ) => {
      const current = studioRef.current
      const trans = transitionRef.current
      if (trans) {
        compositor.drawCrossfade(
          ctx,
          main.canvas,
          trans.engine.canvas,
          mix,
          w,
          h,
          current.post,
          main.pixelated || trans.engine.pixelated,
          levels,
        )
      } else {
        compositor.draw(ctx, main.canvas, w, h, current.post, main.pixelated, levels)
      }
      // Visualizer silence gate: while audio drives the show, fade the picture
      // to black as the music stops (gate 0 = digital silence) and bring it
      // back with the next sound. Applied last so post FX layers can't leak
      // graphics through a blackout.
      if (gate < 0.999) fillBlack(ctx, w, h, 1 - gate)
      if (black) fillBlack(ctx, w, h, 1)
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
      const moving = runningRef.current && !freezeRef.current
      if (moving) {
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
        dt: moving ? dt : 0,
        loop,
        paletteId: current.paletteId,
      }
      const trans = transitionRef.current
      let mix = 0
      if (trans) {
        mix = Math.min(1, Math.max(0, (now - trans.startedAt) / Math.max(1, trans.duration)))
      }
      try {
        engine.step(clock, effective, pointer)
        if (trans) {
          const targetEffective = resolveParams(
            trans.scene.engineId,
            trans.scene.params,
            timeline,
            playheadRef.current,
            current.audio,
            levels,
            current.audioOverrides,
          )
          trans.engine.step(
            { dt: moving ? dt : 0, loop, paletteId: trans.scene.paletteId },
            targetEffective,
            pointer,
          )
        }
      } catch (error) {
        if (!engineErrorRef.current) {
          engineErrorRef.current = true
          const message = error instanceof Error ? error.message : String(error)
          setEngineError(message)
        }
        paint(ctx, engine, w, h, gate, levels, blackoutRef.current, mix)
        return
      }
      paint(ctx, engine, w, h, gate, levels, blackoutRef.current, mix)

      if (recordingRef.current && recordCanvasRef.current) {
        const record = recordCanvasRef.current
        const rctx = record.getContext('2d', { alpha: false })
        if (rctx) paint(rctx, engine, record.width, record.height, gate, levels, blackoutRef.current, mix)
      }

      // Beat-quantised show automation. Changes land on bar lines while the
      // tempo grid is locked; silence stops the automation and resets the cursor.
      if (levels.active && levels.tempoLocked && moving) {
        if (lastBarRef.current < 0) lastBarRef.current = levels.barCount
        const bar = levels.barCount
        if (bar !== lastBarRef.current) {
          lastBarRef.current = bar
          const state = studioRef.current
          if (bar > 0 && state.show.paletteBars > 0 && bar % state.show.paletteBars === 0) {
            const idx = PALETTES.findIndex((p) => p.id === state.paletteId)
            const nextId = PALETTES[(idx + 1) % PALETTES.length]?.id
            if (nextId) setStudio((st) => ({ ...st, paletteId: nextId }))
          }
          if (
            bar > 0 &&
            state.show.sceneBars > 0 &&
            state.show.sceneQueue.length > 0 &&
            bar % state.show.sceneBars === 0 &&
            !transitionRef.current
          ) {
            const pos = state.show.sceneQueuePos % state.show.sceneQueue.length
            const scene = sceneFromPreset(state.show.sceneQueue[pos])
            const nextPos = (pos + 1) % state.show.sceneQueue.length
            if (scene) {
              setStudio((st) => ({ ...st, show: { ...st.show, sceneQueuePos: nextPos } }))
              startTransitionRef.current(scene, null)
            }
          }
        }
      } else if (!levels.active) {
        lastBarRef.current = -1
      }

      // Finish an A/B crossfade: hand the target engine to the lifecycle effect
      // (via adoptedRef) and let the old engine's effect cleanup dispose it.
      if (trans && mix >= 1) {
        adoptedRef.current = {
          engineId: trans.scene.engineId,
          seed: trans.scene.seed,
          engine: trans.engine,
        }
        engineRef.current = trans.engine
        transitionRef.current = null
        setTransitioning(false)
        setTransitionProgress(0)
        setTransitionTarget(null)
        setStudio((st) => ({
          ...st,
          engineId: trans.scene.engineId,
          seed: trans.scene.seed,
          params: { ...trans.scene.params },
          paletteId: trans.scene.paletteId,
        }))
        setPresetId('custom')
        setResetToken((v) => v + 1)
      }

      pointer.px = pointer.x
      pointer.py = pointer.y
      pointer.wheel = 0

      if (now - uiLast > 120) {
        uiLast = now
        setPlayhead(playheadRef.current)
        setSimTime(simTimeRef.current)
        setAudioLevels(levels)
        const syncFactor = getSyncFactor(audioLevels);
        if (syncFactor > 0) {
          const current = studioRef.current;
          const post = current.post || {};
          const bloomMod = Math.min(1, 0.5 + syncFactor * 0.5);
          const chromaMod = Math.min(1, 0.2 + syncFactor * 0.3);
          post.bloom = Math.min(1, post.bloom + (bloomMod - 0.5) * 0.2);
          post.chromatic = Math.min(1, post.chromatic + (chromaMod - 0.2) * 0.4);
        }
        if (transitionRef.current) {
          const t = transitionRef.current
          setTransitionProgress(Math.min(1, Math.max(0, (now - t.startedAt) / Math.max(1, t.duration))))
        }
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
      const t = transitionRef.current
      transitionRef.current = null
      t?.engine.dispose()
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

  // ---------------------------------------------------------------- transitions
  const cancelTransition = () => {
    const trans = transitionRef.current
    transitionRef.current = null
    trans?.engine.dispose()
    if (trans) {
      setTransitioning(false)
      setTransitionTarget(null)
      setTransitionProgress(0)
    }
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
    cancelTransition()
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
    cancelTransition()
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
    cancelTransition()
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
    cancelTransition()
    setStudio((state) => ({ ...state, params: mutateEngine(state.engineId, state.params) }))
    setPresetId('custom')
    notify('Mutated current experiment')
  }

  const newSeed = () => {
    cancelTransition()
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
    if (key === 'manualBpm' && value === 0) tapTempoRef.current.reset()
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
      setAudioReloadNote('')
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
      setAudioReloadNote('')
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

  const startSystemAudio = async () => {
    setAudioBusy(true)
    setAudioError('')
    try {
      await getAudio().startSystemAudio()
      setAudioReloadNote('')
      setStudio((state) => ({
        ...state,
        audio: { ...state.audio, enabled: true, source: 'system', fileName: '' },
      }))
      notify('System audio active — play music in another tab')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'System audio capture unavailable'
      setAudioError(message)
      notify(message, 'error')
    } finally {
      setAudioBusy(false)
    }
  }

  const stopAudio = () => {
    audioRef.current?.stop()
    tapTempoRef.current.reset()
    setStudio((state) => ({ ...state, audio: { ...state.audio, enabled: false } }))
    setAudioLevels(EMPTY_LEVELS)
    notify('Audio input stopped')
  }

  // ---------------------------------------------------------------- live show / deck / tempo
  const updateShow = (patch: Partial<ShowSettings>) => {
    setStudio((state) => ({ ...state, show: { ...state.show, ...patch } }))
  }

  const changeEngineDrive = (engineId: EngineId, value: number) => {
    setStudio((state) => ({
      ...state,
      audio: {
        ...state.audio,
        autoDrive: { ...state.audio.autoDrive, [engineId]: Math.max(0, Math.min(2, value)) },
      },
    }))
  }

  const cyclePalette = (direction: 1 | -1) => {
    setStudio((state) => {
      const idx = PALETTES.findIndex((p) => p.id === state.paletteId)
      const next = PALETTES[(idx + direction + PALETTES.length) % PALETTES.length]
      return next ? { ...state, paletteId: next.id } : state
    })
  }

  const toggleBlackout = () => {
    setBlackout((v) => {
      const next = !v
      notify(next ? 'Blackout on' : 'Blackout off')
      return next
    })
  }

  const toggleFreeze = () => {
    setFreeze((v) => {
      const next = !v
      notify(next ? 'Simulation frozen' : 'Simulation running')
      return next
    })
  }

  const toggleShowMode = () => {
    setShowMode((v) => {
      const next = !v
      notify(next ? 'Show mode — Esc to exit' : 'Studio view')
      return next
    })
  }

  const toggleAudioAuto = () => {
    setStudio((state) => {
      const next = !state.audio.enabled
      notify(next ? 'Audio auto-adjust on' : 'Audio auto-adjust off')
      return { ...state, audio: { ...state.audio, enabled: next } }
    })
  }

  const toggleOutput = () => {
    const canvas = presentRef.current
    if (!canvas) return
    if (!outputWindowRef.current) outputWindowRef.current = new OutputWindow()
    const out = outputWindowRef.current
    const wasOpen = out.isOpen
    const opened = out.toggle(canvas)
    setOutputOpen(out.isOpen)
    if (out.isOpen) notify('Clean output window opened')
    else if (wasOpen) notify('Output window closed')
    else if (!opened) notify('Popup blocked — allow popups to open the clean output', 'error')
  }

  const installApp = async () => {
    if (isStandalone()) {
      notify('Already running as an installed app')
      return
    }
    if (installAvailable) {
      const result = await promptInstall()
      if (result === 'accepted') notify('App installed')
      else if (result === 'dismissed') notify('Install dismissed')
      else if (isIos()) notify('On iPhone/iPad: tap Share → Add to Home Screen')
      else notify('Use your browser menu → Install app')
      return
    }
    if (isIos()) notify('On iPhone/iPad: tap Share → Add to Home Screen')
    else notify('Use your browser menu → Install app or Add to Home screen')
  }

  const captureDeck = (side: 'a' | 'b') => {
    const scene = sceneFromState(studioRef.current)
    setStudio((state) => ({ ...state, deck: { ...state.deck, [side]: scene } }))
    notify(`Captured current scene to Deck ${side.toUpperCase()}`)
  }

  const startTransition = (scene: SceneState, target: 'a' | 'b' | null) => {
    if (!engineRef.current) {
      notify('Engine is still starting', 'error')
      return
    }
    if (transitionRef.current) {
      notify('A crossfade is already running')
      return
    }
    const rect = stageRef.current?.getBoundingClientRect()
    if (!rect) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let effectiveScene = scene
    if (engineNeedsWebGL(scene.engineId) && !gl.supported) {
      const fallbackId = fallbackEngineFor(scene.engineId)
      effectiveScene = {
        engineId: fallbackId,
        seed: scene.seed,
        params: mergeParams(fallbackId, undefined),
        paletteId: scene.paletteId,
      }
    }
    let nextEngine: EngineInstance
    try {
      nextEngine = createEngine(effectiveScene.engineId, effectiveScene.seed, effectiveScene.params)
      nextEngine.resize(rect.width, rect.height, dpr)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not start crossfade'
      notify(message, 'error')
      return
    }
    transitionRef.current = {
      engine: nextEngine,
      scene: { ...effectiveScene, params: { ...effectiveScene.params } },
      target,
      startedAt: performance.now(),
      duration: Math.max(150, (studioRef.current.deck.transitionSec || 2) * 1000),
    }
    setTransitioning(true)
    setTransitionTarget(target)
    setTransitionProgress(0)
    if (target) {
      setStudio((state) => ({ ...state, deck: { ...state.deck, mix: target === 'b' ? 1 : 0 } }))
    }
    notify(`Fading to ${sceneTitle(effectiveScene)}`)
  }
  startTransitionRef.current = startTransition

  const fadeDeck = (side: 'a' | 'b') => {
    const scene = studioRef.current.deck[side]
    if (!scene) return
    startTransition(scene, side)
  }

  const loadDeck = (side: 'a' | 'b') => {
    const scene = studioRef.current.deck[side]
    if (!scene) return
    cancelTransition()
    setStudio((state) => ({
      ...state,
      engineId: scene.engineId,
      seed: scene.seed,
      params: { ...scene.params },
      paletteId: scene.paletteId,
      deck: { ...state.deck, mix: side === 'b' ? 1 : 0 },
    }))
    const preset = PRESETS.find(
      (p) => p.engineId === scene.engineId && p.seed === scene.seed && p.paletteId === scene.paletteId,
    )
    setPresetId(preset?.id ?? 'custom')
    resetClock()
    setResetToken((v) => v + 1)
    setEngineReady(false)
    void nextFrame().then(() => setEngineReady(true))
    notify(`Loaded Deck ${side.toUpperCase()} · ${sceneTitle(scene)}`)
  }

  const updateDeck = (patch: Partial<Pick<DeckState, 'transitionSec'>>) => {
    setStudio((state) => ({ ...state, deck: { ...state.deck, ...patch } }))
  }

  const playQueuedScene = (direction: 1 | -1) => {
    const state = studioRef.current
    const queue = state.show.sceneQueue
    if (!queue.length) {
      notify('Scene queue is empty — add presets in Show', 'error')
      return
    }
    const len = queue.length
    const current = ((state.show.sceneQueuePos % len) + len) % len
    const index = direction > 0 ? current : (current - 1 + len) % len
    const nextPos = direction > 0 ? (current + 1) % len : current
    const scene = sceneFromPreset(queue[index])
    if (!scene) {
      notify('Queued scene could not be found', 'error')
      return
    }
    setStudio((s) => ({ ...s, show: { ...s.show, sceneQueuePos: nextPos } }))
    if (transitionRef.current) {
      notify('Next scene queued after the current crossfade')
      return
    }
    startTransition(scene, null)
  }

  const resetQueue = () => {
    setStudio((state) => ({
      ...state,
      show: { ...state.show, sceneQueue: [...DEFAULT_SHOW.sceneQueue], sceneQueuePos: 0 },
    }))
    notify('Scene queue reset')
  }

  const handleTapTempo = () => {
    const bpm = tapTempoRef.current.tap(performance.now())
    if (bpm == null) {
      notify('Tap again to set tempo')
      return
    }
    const rounded = Math.max(30, Math.min(240, Math.round(bpm * 10) / 10))
    setStudio((state) => ({ ...state, audio: { ...state.audio, manualBpm: rounded } }))
    notify(`Tap tempo · ${rounded.toFixed(1)} BPM`)
  }

  // ---------------------------------------------------------------- MIDI performance control
  const handleMidiControl = (binding: MidiBinding, value: number) => {
    const target = binding.target
    const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
    if (target.kind === 'param') {
      const meta = ENGINE_MAP[target.engineId]
      const def = meta.params.find((d) => d.key === target.param)
      if (!def) return
      const raw = def.min + v * (def.max - def.min)
      const step = def.step > 0 ? def.step : (def.max - def.min) / 100
      const stepped = def.min + Math.round((raw - def.min) / step) * step
      const nextValue = Number(Math.max(def.min, Math.min(def.max, stepped)).toFixed(4))
      setStudio((state) => {
        const audioOverrides = { ...state.audioOverrides }
        if (binding.autoOverride) audioOverrides[`${target.engineId}.${target.param}`] = false
        return {
          ...state,
          params: { ...state.params, [target.param]: nextValue },
          audioOverrides,
        }
      })
      return
    }
    if (target.kind === 'setting') {
      const ranges: Record<MidiSetting, { min: number; max: number; step: number }> = {
        masterIntensity: { min: 0, max: 2, step: 0.05 },
        gain: { min: 0.1, max: 2, step: 0.05 },
        mapSpeed: { min: 0, max: 1.5, step: 0.05 },
        mapScale: { min: 0, max: 1.5, step: 0.05 },
        mapShift: { min: 0, max: 1.5, step: 0.05 },
        mapStrength: { min: 0, max: 1.5, step: 0.05 },
      }
      const range = ranges[target.setting]
      if (!range) return
      const raw = range.min + v * (range.max - range.min)
      const stepped = range.min + Math.round((raw - range.min) / range.step) * range.step
      const nextValue = Number(Math.max(range.min, Math.min(range.max, stepped)).toFixed(4))
      setStudio((state) => ({ ...state, audio: { ...state.audio, [target.setting]: nextValue } }))
    }
  }

  const handleMidiTrigger = (binding: MidiBinding) => {
    const target = binding.target
    if (target.kind === 'preset') {
      loadPreset(target.presetId)
      return
    }
    if (target.kind !== 'action') return
    switch (target.action) {
      case 'blackout':
        toggleBlackout()
        break
      case 'freeze':
        toggleFreeze()
        break
      case 'randomize':
        randomize()
        break
      case 'mutate':
        mutate()
        break
      case 'transition':
        fadeDeck(studioRef.current.deck.mix >= 0.5 ? 'a' : 'b')
        break
      case 'toggleAuto':
        toggleAudioAuto()
        break
      case 'nextScene':
        playQueuedScene(1)
        break
      case 'prevScene':
        playQueuedScene(-1)
        break
      case 'nextPalette':
        cyclePalette(1)
        break
      case 'prevPalette':
        cyclePalette(-1)
        break
    }
  }

  const midiController = useMidiController({
    bindings: studio.midiBindings,
    onBindingsChange: (bindings) => setStudio((state) => ({ ...state, midiBindings: bindings })),
    onControl: handleMidiControl,
    onTrigger: handleMidiTrigger,
  })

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
    cancelTransition()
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
      const audioStream = settings.captureAudio
        ? audioRef.current?.getRecordingStream(settings.audioOffsetMs) ?? null
        : null
      recorderRef.current.start(
        recordCanvas,
        size.width,
        size.height,
        { ...settings, mime: supportedMime },
        (result) => {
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
          notify(`Recording ready · ${formatBytes(result.blob.size)}${audioStream ? ' · audio embedded' : ''}`)
        },
        audioStream,
      )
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

  const selectEngineByNumber = (n: number) => {
    const engine = ENGINES[n - 1]
    if (engine) changeEngine(engine.id)
  }

  const selectPresetByNumber = (n: number) => {
    const preset = PRESETS[n - 1]
    if (preset) loadPreset(preset.id)
  }

  const fadeOtherDeck = () => fadeDeck(studioRef.current.deck.mix >= 0.5 ? 'a' : 'b')

  const baseActions = {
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
    toggleShowMode,
    toggleBlackout,
    toggleFreeze,
    toggleOutput,
    toggleAudioAuto,
    fadeOtherDeck,
    selectEngine: selectEngineByNumber,
    selectPreset: selectPresetByNumber,
    escape: () => {
      if (showModeRef.current) toggleShowMode()
      setHelpOpen(false)
    },
  }
  const actionsRef = useRef(baseActions)
  actionsRef.current = baseActions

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
      if (event.key === 'Escape') {
        actionsRef.current.escape()
        return
      }
      if (typing) return
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)
      if (digit) {
        const n = Number(digit[1])
        if (event.shiftKey) actionsRef.current.selectPreset(n)
        else if (n <= 6) actionsRef.current.selectEngine(n)
        return
      }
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
      } else if (key === 'h') {
        actionsRef.current.toggleShowMode()
      } else if (key === 'b') {
        actionsRef.current.toggleBlackout()
      } else if (key === 'g') {
        actionsRef.current.toggleFreeze()
      } else if (key === 'd') {
        actionsRef.current.fadeOtherDeck()
      } else if (key === 'o') {
        actionsRef.current.toggleOutput()
      } else if (key === 'u') {
        actionsRef.current.toggleAudioAuto()
      } else if (key === 'l') {
        setTab('learn')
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
      outputWindowRef.current?.dispose()
      outputWindowRef.current = null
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
    <div className={`app-shell ${showMode ? 'show-mode' : ''}`}>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Activity size={18} /></div>
          <div className="brand-text">
            <strong>GENERATIVE</strong>
            <span>ART STUDIO <i>0.3</i></span>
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
          <button className={`icon-btn ${showMode ? 'accent' : ''}`} title="Show mode (H)" onClick={toggleShowMode}><MonitorPlay size={16} /></button>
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

      {!gl.supported && !glNoticeDismissed && (
        <div className="app-banner warning">
          <MonitorPlay size={14} />
          <span>
            <strong>WebGL2 unavailable</strong> — {gl.reason || 'this browser cannot create WebGL2 float render targets'}.
            GPU engines fall back to the CPU Particles engine; Cells is also CPU.
          </span>
          <button className="mini-btn" onClick={() => setGlNoticeDismissed(true)}><X size={11} /> Dismiss</button>
        </div>
      )}
      {audioReloadNote && (
        <div className="app-banner info">
          <Music size={14} />
          <span>{audioReloadNote}</span>
          <button className="mini-btn" onClick={() => { setShowMode(false); setTab('fx') }}>Open FX audio</button>
          <button className="mini-btn" onClick={() => setAudioReloadNote('')} title="Dismiss"><X size={11} /></button>
        </div>
      )}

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
            <button className={tab === 'show' ? 'active' : ''} onClick={() => setTab('show')}><Zap size={13} /> Show</button>
            <button className={tab === 'capture' ? 'active' : ''} onClick={() => setTab('capture')}><Video size={13} /> Capture</button>
            <button className={tab === 'learn' ? 'active' : ''} onClick={() => setTab('learn')}><BookOpen size={13} /> Learn</button>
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
                onSystem={startSystemAudio}
                onStopAudio={stopAudio}
                onResetPost={() => setStudio((s) => ({ ...s, post: { ...DEFAULT_POST } }))}
              />
            )}
            {tab === 'show' && (
              <ShowPanel
                studio={studio}
                levels={audioLevels}
                running={running}
                blackout={blackout}
                freeze={freeze}
                showMode={showMode}
                outputOpen={outputOpen}
                transitioning={transitioning}
                transitionTarget={transitionTarget}
                transitionProgress={transitionProgress}
                installAvailable={installAvailable}
                onUpdateShow={updateShow}
                onCaptureDeck={captureDeck}
                onLoadDeck={loadDeck}
                onFadeDeck={fadeDeck}
                onDeckSettings={updateDeck}
                onAudioChange={changeAudio}
                onEngineDrive={changeEngineDrive}
                onTapTempo={handleTapTempo}
                onToggleShowMode={toggleShowMode}
                onToggleBlackout={toggleBlackout}
                onToggleFreeze={toggleFreeze}
                onToggleOutput={toggleOutput}
                onInstall={installApp}
                onNextScene={() => playQueuedScene(1)}
                onPrevScene={() => playQueuedScene(-1)}
                onResetQueue={resetQueue}
                midiController={midiController}
                onMidiBindingsChange={(bindings) => setStudio((state) => ({ ...state, midiBindings: bindings }))}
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
                audioActive={audioLevels.active}
                audioFileName={studio.audio.fileName}
                initialAudioNote={
                  initialSourceRef.current === 'share' && !audioLevels.active
                    ? 'Shared links carry visuals, not audio. Load your own track in FX → Audio file to replay your show with sound.'
                    : audioReloadNote
                }
              />
            )}
            {tab === 'learn' && (
              <LearnPanel onOpenHelp={() => setHelpOpen(true)} />
            )}
          </div>
        </aside>
      </div>

      {showMode && (
        <div className="show-hud">
          <div className="show-hud-top">
            <div className="show-hud-status">
              <span className={`live-dot ${running && !freeze ? '' : 'paused'}`} />
              <div className="show-hud-title">
                <strong>{meta.name}</strong>
                <span className="mono">{presetName} · SEED {studio.seed}</span>
              </div>
              <div className="show-hud-tempo mono">
                <span>{audioLevels.tempoLocked ? `${audioLevels.bpm.toFixed(1)} BPM` : studio.audio.manualBpm > 0 ? `${studio.audio.manualBpm.toFixed(1)} BPM` : 'WAITING FOR BEAT'}</span>
                {audioLevels.active && audioLevels.tempoLocked && (
                  <>
                    <span>BAR {audioLevels.barCount + 1} · BEAT {(audioLevels.beatCount % 4) + 1}/4</span>
                    <i
                      className="show-beat-pulse"
                      style={{
                        transform: `scale(${0.7 + audioLevels.beatPulse * 0.7})`,
                        opacity: 0.35 + audioLevels.beatPulse * 0.65,
                      }}
                    />
                  </>
                )}
              </div>
              {blackout && <span className="show-hud-flag danger">BLACKOUT</span>}
              {freeze && <span className="show-hud-flag">FROZEN</span>}
              {transitioning && <span className="show-hud-flag accent">FADE {Math.round(transitionProgress * 100)}%</span>}
            </div>
            <div className="show-hud-actions">
              <button className={blackout ? 'danger' : ''} onClick={toggleBlackout} title="Blackout (B)">
                <Square size={15} /> Blackout
              </button>
              <button className={freeze ? 'active' : ''} onClick={toggleFreeze} title="Freeze (G)">
                <RefreshCw size={15} /> Freeze
              </button>
              <button className={outputOpen ? 'active' : ''} onClick={toggleOutput} title="Output window (O)">
                <MonitorPlay size={15} /> Output
              </button>
              <button onClick={() => setShowMode(false)} title="Exit show mode (Esc)">
                <X size={15} /> Exit
              </button>
            </div>
          </div>

          <div className="show-hud-bottom">
            <div className="show-deck-row">
              {(['a', 'b'] as const).map((side) => {
                const scene = studio.deck[side]
                const activeSide = side === 'a' ? studio.deck.mix < 0.5 : studio.deck.mix >= 0.5
                return (
                  <div className={`show-deck ${side} ${activeSide ? 'active' : ''}`} key={side}>
                    <button className="show-deck-load" onClick={() => loadDeck(side)} title={`Load deck ${side.toUpperCase()}`}>
                      <span className="mono">DECK {side.toUpperCase()}</span>
                      <strong>{sceneTitle(scene)}</strong>
                      <small className="mono">SEED {scene.seed}</small>
                    </button>
                    <button
                      className="show-deck-fade"
                      onClick={() => fadeDeck(side)}
                      disabled={transitioning}
                      title={`Fade to deck ${side.toUpperCase()}`}
                    >
                      <ArrowLeftRight size={15} /> Fade
                    </button>
                  </div>
                )
              })}
            </div>

            <div className="show-hud-pads">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  className={`show-pad ${presetId === preset.id ? 'active' : ''}`}
                  onClick={() => loadPreset(preset.id)}
                  title={preset.name}
                >
                  <span>{ENGINE_MAP[preset.engineId].shortName}</span>
                  <strong>{preset.name}</strong>
                </button>
              ))}
            </div>

            <div className="show-hud-tools">
              <button onClick={randomize} title="Randomize (R)">
                <Shuffle size={16} /><span>Randomize</span>
              </button>
              <button onClick={mutate} title="Mutate (M)">
                <WandSparkles size={16} /><span>Mutate</span>
              </button>
              <button onClick={() => cyclePalette(1)} title="Next palette">
                <Sparkles size={16} /><span>Palette</span>
              </button>
              <button onClick={() => playQueuedScene(1)} title="Next queued scene">
                <Play size={16} /><span>Next scene</span>
              </button>
              <button onClick={() => setRunning((v) => !v)} title="Play / pause (Space)">
                {running ? <Pause size={16} /> : <Play size={16} />}
                <span>{running ? 'Pause' : 'Play'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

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
          SPACE play · R randomize · M mutate · P still · H show · B blackout · G freeze · D fade A↔B · O output · U audio auto
        </span>
        <span className="footer-right">v0.3 · LIVE SHOW · GPU/CPU · PWA</span>
      </footer>

      {helpOpen && (
        <div className="modal-backdrop" onClick={() => setHelpOpen(false)}>
          <div className="help-modal" onClick={(e) => e.stopPropagation()}>
            <div className="help-head">
              <div>
                <span className="eyebrow mono">GENERATIVE ART STUDIO / 0.3</span>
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
                  <li>Use <b>Save JSON</b> or <b>Copy link</b> to reproduce a seed and parameter set. Links carry visuals, not music files — reload your track after opening one.</li>
                  <li>Audio reactivity uses the mic, a local file or Chrome/Edge system/tab audio; recordings can embed the live audio tap with a sync offset.</li>
                  <li><b>Show mode</b> hides every panel for performance. The <b>Show</b> tab adds the A/B deck crossfade, scene queue, tempo quantisation, MIDI Learn, blackout/freeze and second-screen output. Your show is autosaved locally.</li>
                  <li>A PWA install button appears when the browser offers it. Offline support registers in production builds.</li>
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
              <span><kbd>H</kbd> show mode</span>
              <span><kbd>B</kbd> blackout</span>
              <span><kbd>G</kbd> freeze</span>
              <span><kbd>D</kbd> fade A↔B</span>
              <span><kbd>O</kbd> output window</span>
              <span><kbd>U</kbd> audio auto on/off</span>
              <span><kbd>1–6</kbd> switch engine</span>
              <span><kbd>⇧1–9</kbd> recall preset</span>
              <span><kbd>Esc</kbd> exit show / close</span>
              <span><kbd>⌘Z</kbd> undo · <kbd>⇧⌘Z</kbd> redo</span>
            </div>
            <button className="btn primary" onClick={() => setHelpOpen(false)}>Back to the studio</button>
          </div>
        </div>
      )}

      {toast && <div className={`toast ${toast.kind}`}>{toast.message}</div>}
    </div>
  )
}

function sceneTitle(scene: SceneState): string {
  const preset = PRESETS.find(
    (p) => p.engineId === scene.engineId && p.seed === scene.seed && p.paletteId === scene.paletteId,
  )
  if (preset) return preset.name
  return `${ENGINE_MAP[scene.engineId].shortName} · ${scene.paletteId}`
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
