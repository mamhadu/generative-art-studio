# Generative Art Studio — Project Memory

_Last updated: 2026-12-25_

This file is the working memory for the project: architecture, conventions, commands, invariants, and feature status. Keep it current when behaviour changes.

## Git workflow policy

- **Always create a new branch for feature work, push that branch, and open a PR for approval.** Do not push directly to `main`.
- If work was already pushed to `main`, rewind `main` to the baseline commit (force-push is allowed only when no other commits are on it) and move the feature work to the branch; then open the PR. The PR targets `main`.

## What this is

A browser-based generative art studio / live VJ visualizer (React 18 + TypeScript + Vite, no backend). Six generative engines share a dark minimalist laboratory UI with controls, palettes, timeline, post FX, audio reactivity, show/deck controls, MIDI, and local image/video/PNG-sequence export.

- Live site: https://mamhadu.github.io/generative-art-studio/
- Repo: https://github.com/mamhadu/generative-art-studio (branch `main`, GitHub Pages via Actions)
- App title: Generative Art Studio (v0.3)

## Commands

```bash
npm run dev -- --port 4173   # Vite dev server, host 0.0.0.0, port 4173
npm run build                # tsc -b && vite build
npm run preview -- --host 0.0.0.0
```

- Node v22.14.0 / npm 10.9.2 at `~/.local/node/bin` (symlinked into `~/.local/bin`).
- Push to `main` triggers `.github/workflows/deploy.yml` (GitHub Pages, `base: './'`).
- Deploy workflow uses action majors `checkout@v7`, `setup-node@v7`, `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5`.
- `NODE_OPTIONS=--no-deprecation` on the deploy step suppresses an upstream `deploy-pages@v5.0.1` punycode DEP0040 warning. Remove only after a newer release + deploy log verified free of DEP0040; `.github/workflows/check-deploy-pages-fix.yml` checks weekly and opens an issue when a newer release exists.

## Source map

```
index.html
src/main.tsx                  React root
src/App.tsx                   Studio shell, RAF loop, history, capture orchestration
src/styles.css                Full UI styling
src/components/
  ui.tsx                      Section, RangeControl (with audio badge + Auto checkbox), OptionControl, Toggle, NumberField
  LeftPanel.tsx               Engine list + presets
  ParameterPanel.tsx          Per-engine controls, palette lab, overrides pass-through
  EffectsPanel.tsx            Post FX, audio input/meters/mappings (FILE / MIC / SYSTEM), beat BPM display
  CapturePanel.tsx            Recording, still, PNG sequence, project save/load/share
  TimelinePanel.tsx           Keyframe timeline editor
  ShowPanel.tsx               Show/performance: deck A/B, crossfade, queue, blackout/freeze, output window, MIDI learn
src/engines/
  gl.ts                       WebGL2 helpers, ShaderEngine base, shared palette/noise GLSL
  reaction.ts                 Gray–Scott reaction–diffusion (WebGL2 ping-pong float targets)
  fluid.ts                    GPU advection, vorticity confinement and pressure projection
  fractals.ts                 Fractal escape-time (WebGL2)
  noise.ts                    Domain-warped fBm, marble, contour and cymatic fields
  particles.ts                curl-noise fields with up to 120k trails
  cells.ts                    cyclic waves, Conway life, Brian’s brain, Seeds
src/studio/
  types.ts                    Shared types incl. StudioSnapshot, AudioLevels, ShowSettings, MIDI bindings
  catalog.ts                  Engine/param definitions, audio band tags, presets, defaults
  defaults.ts                 DEFAULT_*, createInitialState, randomize/mutate, snapshot sanitize/encode/decode
  palettes.ts                 Shared 5-colour palettes + gradient sampling
  timeline.ts                 Keyframes, interpolation, resolveParams (timeline + audio drive)
  audio.ts                    AudioEngine: file/mic/system capture, band levels, gate, beat/BPM tracker, tap tempo, recording tap
  beat.ts                     Beat helpers (tempo/phase/tap tempo utilities)
  midi.ts                     Web MIDI manager (CC/note routing, learn, bindings)
  autosave.ts                 localStorage autosave/restore helpers
  pwa.ts                      Service worker registration + install prompt helper
  webgl.ts                    WebGL2 capability detection
  deck.ts                     A/B scene deck helpers + crossfade state
  outputWindow.ts             Second-monitor popup mirroring the present canvas
  compositor.ts               Shared post FX (bloom, grain, vignette, chromatic, scanlines) + audio-reactive boosts
  recorder.ts                 Native MediaRecorder video capture (+ optional audio track + sync offset)
  zip.ts                      Dependency-free store-only ZIP for PNG sequences
  shortcuts.ts                Show keyboard shortcut definitions (optional)
public/
  manifest.webmanifest, sw.js, icons/
PROJECT_MEMORY.md
README.md
```

## Core architecture

### Studio state

- `StudioSnapshot` in `src/studio/types.ts` is the durable project state: `version: 3`, `engineId`, `seed`, `params`, `paletteId`, `post`, `timeline`, `audio`, `audioOverrides`, plus show/deck/MIDI state (`show`, `deck`, `midiBindings`).
- `src/studio/defaults.ts` owns `DEFAULT_*`, `createInitialState()`, `sanitizeSnapshot` (validates everything; share links/project loads/autosave all pass through it), `encodeSnapshot`/`decodeSnapshot` (`#p=` base64url JSON), `readSnapshotFromLocation()`.
- Undo/redo lives in `App.tsx` using debounced commits (`committedRef` / `pastRef` / `futureRef`).
- `resolveParams(engineId, base, timeline, t, audio, levels, audioOverrides?)` applies timeline keyframes then audio modulation; audio overrides keyed `${engineId}.${param}` (`false` = manual override) skip only that param. `paletteShift` is treble-driven even without a band tag.
- Audio drive is range-aware: `scaled = base + (max - base) * drive`, `drive = energy * amount * 0.85 * intensity`, clamped. Must remain safe under strong gain; per-engine autoDrive and masterIntensity multiply intensity. `audio.enabled=false` disables modulation and gate.
- `StudioSnapshot` audio flags: `sanitizeSnapshot` forces `audio.enabled=false` and `audio.source` only `'mic'|'file'|'system'`, strips invalid mapping values; never store audio blobs/files.
- `audio.enabled=false` disables modulation and gate; `audio.enabled=true` enables Auto checkboxes and beat detection.

### Engine contract

`EngineInstance { canvas, pixelated, resize(w,h,dpr), step(clock, params, pointer), reset(seed, params), dispose() }`; `Clock { dt, loop, paletteId }`.

- GL engines (`reaction`, `fluid`, `fractals`, `noise`) use `ShaderEngine` + `setupGL` (WebGL2, `preserveDrawingBuffer: true`, requires EXT_color_buffer_float or half_float). GL shaders receive palette via `setPaletteUniforms`.
- CPU engines: `particles` (typed arrays; infinite respawn) and `cells` (ImageData; rule 0 cyclic, 1 Life, 2 Brian's Brain, 3 Seeds with activity reseeding).
- All six engines are infinite/self-sustaining (see Decisions).

### Audio / visualizer behaviour

- `AudioEngine.read(settings)` returns smoothed `AudioLevels { level, bass, mid, treble, gate, active, bpm, beatPhase, beatPulse, beatCount, barCount }`. Frequency bands: bass ≤2% bins, mid ≤20%, treble ≤75%.
- Sources: local audio file (looped, Web Audio decode, never uploaded), microphone, system/tab audio (`getDisplayMedia({ audio: true, video: true })`, Chrome/Chromium; only audio track used).
- **Silence gate**: slow-release envelope (attack `.45`, release `.035`, smoothstep `(env-.04)/.18`). While audio modulation is enabled and active, `gate` fades composited stage AND recording canvas to black when music is silent; silence returns to close to black within ~1s. When modulation is off or no audio is active, gate is 1 (ungated).
- Every generator reacts: band-tagged parameters in `catalog.ts`:
  - Reaction–Diffusion: `steps` bass, `speed` level
  - Particle Flow Fields: `flowStrength` bass, `swirl` treble, `flowScale` mid, `speed` level
  - Fluid: `auto` bass, `splatForce` bass, `vorticity` treble, `exposure` treble, `speed` level
  - Fractals: `zoom` bass, `warp` mid, `colorCycles` treble, `speed` level
  - Noise & Waves: `warp` bass, `frequency` mid, `colorCycles` treble, `contrast` level, `speed` level
  - Cellular Automata: `speed`/`stepsSec` level, `decay` treble
  - Plus shared treble-driven `paletteShift` on every engine.
- Per-parameter **Auto** checkbox in Controls: checked = follows music; unchecked = pinned manual (override persisted in `audioOverrides`). It survives engine switches, undo/redo, project saves, share links, autosave.
- Beat/tempo: AudioEngine estimates BPM from onset intervals (or manual BPM), exposes beat phase/pulse/count/bar count with latency offset compensation; tap tempo sets manual BPM. Beat quantized palette/scene changes use `barCount`.
- Audio-reactive post FX: bass boosts bloom, treble boosts chromatic aberration on top of manual `PostParams` while modulation is active.
- Audio in recordings: FX tab / Capture tab "Record audio" option mixes the active audio output into the recording stream (file/mic/system); sync offset (`recording.audioOffsetMs`) compensates for audio/visual latency.

### Show / performance features

- **Performance/Show mode** (key `H` or Show panel): hides all panels/toolbars, canvas fills viewport; show bar with big touch-friendly buttons for scenes/presets, A/B deck, blackout (`B`), freeze, exit. `F` toggles browser fullscreen on the stage.
- **A/B deck** (`deck` in snapshot): two scene slots (engine, seed, params, palette, post); capture current scene to A or B, load A/B, crossfade between them (`mix` 0..1, transition seconds). Both engines can run simultaneously during crossfade; output/capture crossfades cleanly.
- **Scene queue / palette cycle**: auto-advance built-in presets/scenes every N bars and/or cycle palette every N bars (beat-quantized), configurable in Show panel; uses `barCount`.
- **Blackout** overlays black on stage + recordings immediately; **Freeze** stops simulation stepping while keeping current frame and audio metering. Keyboard shortcuts: `1`–`6` switch engine, `Shift+1..9` recall preset, `R` randomize, `M` mutate, `Space` play/pause, `B` blackout, `F` fullscreen, `H` show mode, `T` timeline, `A` animate, `P` still, `Esc` exit show/blackout; ignore while typing in inputs.
- **MIDI** (`src/studio/midi.ts` + ShowPanel UI): Web MIDI connect, Learn flow. Targets: any current engine parameter, master intensity, palette shift, audio mapping sliders (band strengths), actions/pads (randomize, blackout, freeze, preset/next/prev scene, play/pause, show mode, screenshot). Continuous mappings normalize 0..1; pads trigger on note-on. Optional auto-override: moving a mapped control for a band-tagged parameter turns that parameter's Auto off (sets `audioOverrides[`${engineId}.${param}`] = false`). Bindings persisted in snapshot.
- **Output window**: button opens a popup second-screen mirror of the stage via `canvas.captureStream()` + `<video>`; works on a second monitor; popup blocked handled with toast.
- **Autosave**: debounced localStorage snapshot restore on reload (URL `#p=` share snapshot takes precedence); no audio files stored, so reload shows a hint to load track again. Capture panel offers reset/new project.
- **PWA**: web manifest, icons, service worker with runtime caching for offline after first load; install button appears when `beforeinstallprompt` fires.
- **WebGL2 robustness**: `detectWebGL2()` check at boot; clear banner/message if unsupported, with one-click switch to CPU engines (`particles`/`cells`). GL engine creation errors show actionable message instead of silent blank stage.
- **Share links**: carry parameters, palettes, timeline, post, show/deck/MIDI bindings — never audio files. Opening a shared link with a filename shows/notes "load your own track in FX → Audio file". Share link strips `audio.enabled`.

### Decisions & invariants

- Rebuilt v0.1 rather than patched: real solvers, WebGL2 where applicable, no RAF restart on parameter change. `EngineInstance` owns its canvas; App composites into present canvas for uniform post-processing/recording.
- Reaction–diffusion randomization restricted to curated living `[feed, kill]` regimes (feed/kill defaults `.024/.049`; old `.0545/.062` saturated into static labyrinths). Periodic soft clear/seed auto-splats keep even manually static chemistry active. Keep regimes stable and active; test long-run after changes.
- Fluid solver NaN/clamp guards, small splats, rebalanced presets (must remain stable over time).
- Particle respawn bug fixed: never overwrite respawned position with old off-screen coordinates. Cells rules fixed (Seeds B2/S0) + low-activity epoch reseeding. Do not regress.
- PNG sequence ZIPs are dependency-free store-only ZIP, deterministic fixed-step rendering; caps: 720p 600 / 1080p 360 / 1440p 180 / 4K 90 frames.
- Video recording is **native MediaRecorder-only**: dimension-aware MP4 candidates first (`avc1.42E01E`/`avc1.4D401E` ≤1080p; `avc1.640033`/`avc1.64002a`/`avc1.640028` larger), generic `video/mp4`, then WebM VP9/VP8. No WebCodecs/mp4-muxer. If browser lacks MP4 encoder, save `.webm`; Chrome/Edge (and supported Safari) save `.mp4`. Manual frame capture uses `captureStream(0)` + `requestFrame` (falls back to timed `captureStream(fps)`). Recorder tries each MIME candidate by constructing/starting and moves on failure; saved extension follows `recorder.mimeType`. Stop/encode has 8s watchdog. Optional audio track must be mixed into the same MediaStream and stop cleanly with recording; never break native-MP4 selection.
- Capture canvas dimensions set only when changes, preserving seed frame. Preview centre-cropped; shader engines native capture aspect.
- `base: './'` for GitHub Pages subpath; don't hardcode root-absolute asset URLs (except manifest/SW careful relative handling).
- Palette gradients shared CPU/GLSL via `paletteId` in `Clock`.
- Timeline tracks keyed `${engineId}.${param}`, smoothstep interpolation. Keyframe duration 1..600s.
- Browser automated `requestAnimationFrame` is throttled; tests should use manual stepping or timers. Vite dev server may serve stale module after rapid edits — restart server if modules appear stale.

## Verification checklist after changes

1. `npm run build` passes (strict TS).
2. In dev server, load app with no console errors; all six engines render and stay active; audio file/mic/system shows LIVE and levels; silence gate blacks stage; Auto overrides pin params.
3. Test show mode, deck crossfade, blackout/freeze, keyboard shortcuts, beat/BPM display, queue/palette cycling.
4. Test MIDI module with synthetic MIDI messages if hardware unavailable; test autosave restore; PWA registration; WebGL2 detect; output window popup (if possible).
5. Rebuild, commit to `main`, push, confirm Actions deploy succeeds and site returns 200. Verify live bundle includes new feature strings.

## Feature status (2026-12-25)

- [x] Six engines, palettes, presets, params, timeline, undo/redo, screenshot, video recording (MP4 when native else WebM), PNG sequence ZIP, project save/load, share links
- [x] All-engine audio reactivity, silence gate, Auto override, infinite engines
- [x] Performance/Show mode, A/B deck crossfade, scene queue, blackout/freeze, expanded shortcuts
- [x] Beat/tempo detection, BPM/latency, tap tempo, beat-quantized palette/scene changes
- [x] System/tab audio capture, recording with embedded audio + sync offset
- [x] Web MIDI + learn + mapped auto-override
- [x] Second-monitor output window
- [x] Autosave, PWA/offline, WebGL2 fallback warning, share-link audio note
- [x] Audio-reactive post FX (bass→bloom, treble→chromatic)
- [x] ShowPanel HUD, touch-friendly scene buttons, MIDI Learn flow, audio system (mic/system/file), recording with mixed audio track, PWA install button, output window popup, WebGL2 fallback banner, show-mode CSS/HUD, ShowPanel props, App integration, keyboard shortcuts, build verification, commit & push