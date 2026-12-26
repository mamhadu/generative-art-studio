# Generative Art Studio

A browser-based generative art laboratory. Six independent engines — two of them real
GPU simulations — share one render pipeline, one timeline and one capture studio.
Everything runs locally in the browser: no backend, accounts, API keys or cloud rendering.

**Version 0.3.0** · React 18 + TypeScript + Vite · WebGL2 · Live‑performance VJ suite

## Live demo

The studio is published on GitHub Pages — open it in any modern browser, no
installation required:

**https://mamhadu.github.io/generative-art-studio/**

The site is rebuilt and redeployed automatically on every push to `main`
(see `.github/workflows/deploy.yml`).

## New in 0.3 — Live‑performance VJ suite

- **Performance / Show mode** (`H`): hides every panel, full‑canvas stage, big touch‑friendly scene pads; `Esc` exits.
- **A/B scene deck** (`D`): crossfade between two captured scenes; capture/load deck cards and scene queue.
- **Beat & tempo**: automatic BPM detection (60–200), beat phase/bar counter, tap tempo, manual BPM override, latency offset; palette/scene changes land on bar lines.
- **Audio polish**: system/tab audio capture (Chrome/Edge), recording embeds live audio with a dry/wet sync offset, bass→bloom and treble→chromatic post‑FX, per‑engine auto‑drive + master intensity.
- **Web MIDI**: Learn flow maps CC knobs/faders and pads to any param, setting, action or preset; optional autoOverride turns a mapped parameter's Auto off when moved.
- **Robustness**: offline‑capable PWA with install button, WebGL2 detection with clear warning + CPU fallback, autosave/restore, share links carry visuals/params but **not** audio files — load your own track after opening a shared link.
- Expanded keyboard shortcuts: `B` blackout, `G` freeze, `O` output window (second monitor), `U` toggle audio auto‑adjust, `1–6` engines, `Shift+1–9` presets.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- A WebGL2-capable browser (Chrome/Edge/Firefox). Recording uses `MediaRecorder`;
  MP4/H.264 is preferred and WebM/VP9 is the fallback.

## Run locally

```bash
npm install
npm run dev
```

Open the URL printed by Vite. For a production build:

```bash
npm run build
npm run preview
```

## Engines

| Engine | Backend | What actually runs |
| --- | --- | --- |
| Reaction–Diffusion | WebGL2 | Gray–Scott solver on RGBA16F ping-pong targets, pointer splats, palette display pass |
| Fluid Simulation | WebGL2 | Stable-fluids solver: advection, curl/vorticity confinement, divergence, Jacobi pressure, gradient projection, dye advection |
| Particle Flow Fields | CPU + 2D trails | Up to 120k particles through curl-noise, perlin, vortex, radial or kaleidoscope fields |
| Fractals | WebGL2 | Escape-time shaders: Mandelbrot, Julia, Burning Ship, Tricorn, Celtic |
| Noise & Waves | WebGL2 | Domain-warped fBm, marble, aurora, contour/cymatic and cloud fields |
| Cellular Automata | CPU + ImageData | Cyclic waves, Conway Life, Brian's Brain and Seeds on a pixelated grid |

Each engine exposes its own parameter set and curated presets. Shader engines render
natively at the capture resolution; CPU engines are upscaled by the compositor.

## Studio layout

- **Left** — engine picker and per-engine presets.
- **Center** — canvas stage. Drag to paint, seed, stir or pan depending on the engine;
  wheel zooms on fractals and noise.
- **Right** — five tabs:
  - **Controls** — live parameters grouped by section, palette library, randomization.
  - **FX** — bloom, grain, vignette, chromatic aberration, scanlines, contrast, brightness; audio source controls + tempo readout.
  - **Show** — master intensity, per‑engine auto‑drive, BPM/beat readout + tap tempo, A/B deck capture/load/fade, scene‑queue editor, MIDI panel, install button.
  - **Capture** — recording settings, stills, frame sequences, project save/load/share.
  - **Learn** — quick start guide, engine overview, live‑performance feature list and shortcuts; opens the Help modal.
- **Bottom** — timeline with keyframe tracks and transport.
- **Top** — undo/redo, randomize, mutate, palette shift, fullscreen, PNG still, **Show mode (H)**, **Output window (O)**.

## Interaction

- Paint/drag on the canvas to seed reaction–diffusion, stir fluid, push particles,
  ripple noise or reset cells.
- **Randomize** builds a fresh viable parameter set from the current seed; **Mutate**
  nudges the current set. Randomization for reaction–diffusion stays inside curated
  living `[feed, kill]` regimes.
- Undo/redo covers parameter, palette, engine and timeline changes.
- Keyboard: `Space` play/pause, `R` randomize, `M` mutate, `P` PNG still, `T` timeline,
  `A` animate, `F` fullscreen, `Cmd/Ctrl+Z` undo, `Shift+Cmd/Ctrl+Z` redo.
- Live‑performance keys: `H` show mode, `B` blackout, `G` freeze, `D` fade A↔B, `O` output
  window, `U` toggle audio auto‑adjust, `L` learn tab, `1–6` engines, `Shift+1–9` presets, `Esc` exit show mode.

## Timeline

- Click the diamond beside any parameter to keyframe it at the playhead.
- Tracks are stored per engine (`engineId.param`), so switching engines keeps their
  timelines independent.
- Values interpolate with smoothstep; **Animate** drives the playhead and **Loop**
  wraps it for seamless loops on loop-safe engines.
- Audio modulation (bass/mid/treble) can add temporary offsets to speed, scale and
  palette shift without overwriting keyframes.

## Capture and export

- **PNG still** — standard 16:9 frames at 720p, 1080p, 1440p or 4K. The preview is
  center-cropped to the export aspect, so no stretching occurs.
- **Video recording** — 24/30/60 fps, duration and optional countdown. MP4
  (H.264) is recorded when the browser offers it natively through
  `MediaRecorder` (Chrome/Edge/Safari); browsers without an MP4 encoder out of
  the box (e.g. Firefox on Linux) fall back to WebM (VP9/VP8). Auto-stop ends
  the take.
- **Recording with embedded audio** — enable “Record show audio” to mix the
  live system/file/mic audio (tapped straight from the analyser) with the
  canvas video per MIME candidate. An audio sync offset (0–2000 ms) delays
  the audio track in the recording to align it with the video. Deterministic
  PNG still / PNG sequence exports always stay video‑only (null audio passed
  to the compositor).
- **PNG sequence** — deterministic frame-by-frame render at a fixed `1/fps` step,
  packaged as a dependency-free store-only ZIP. Frame caps protect against oversized
  exports (600 frames at 720p, 360 at 1080p, 180 at 1440p, 90 at 4K).
- Post FX are baked into every export. All rendering stays local.

## Projects and sharing

- **Save JSON** downloads the full snapshot: engine, seed, parameters, palette, post FX,
  timeline and audio settings.
- **Load JSON** restores a saved snapshot.
- **Copy link** encodes the same snapshot in the URL hash (`#p=...`), so a reload or a
  shared link reproduces the piece exactly.

## Audio reactivity

Load a local audio file or enable the mic in the FX tab. Levels are analysed locally
with the Web Audio API and smoothed into level/bass/mid/treble bands. Audio is never
recorded or uploaded.

Every engine responds. Parameters tagged with a band in the Controls panel are driven
toward their maximum in proportion to that band's energy (silence leaves the base value
untouched), and the four mapping sliders — Level→speed, Bass→strength, Mid→scale,
Treble→colour — set how strongly each band drives its parameters:

- **Reaction–Diffusion** — bass pulses the solver steps; level drives speed
- **Particle Flow Fields** — bass drives field strength, mids reshape the field scale,
  highs add swirl
- **Fluid Simulation** — bass spawns more ambient emitters and stronger splats, highs
  raise vorticity and ink exposure
- **Fractals** — bass pulses the zoom, mids morph the orbit warp, highs cycle colours
- **Noise & Waves** — bass drives the warp, mids drive frequency, level drives contrast
- **Cellular Automata** — level drives the evolution rate, highs quicken trail decay

Treble additionally cycles the shared palette shift on every engine.

While audio modulation is on the studio behaves like a live visualizer: a slow-release
silence gate fades the picture to black when the music stops and brings it back with the
next sound, so the screen only shows graphics while music is actually playing. Any
auto-driven parameter can be pinned manually with its **Auto** checkbox in the Controls
panel — uncheck it and that parameter keeps your value while everything else keeps
following the music. Turning "Use audio modulation" off (or stopping the audio input)
restores the ungated picture.

## Architecture

```
src/
  App.tsx                 studio shell, RAF loop, history, capture orchestration
  components/             panels and shared UI primitives
  engines/
    gl.ts                 WebGL2 helpers, shader engine base, palette/noise GLSL
    reaction.ts           Gray–Scott GPU solver
    fluid.ts              stable-fluids GPU solver
    fractals.ts           escape-time shader engine
    noise.ts              domain-warped noise/wave shader engine
    particles.ts          CPU flow-field particles with trail canvas
    cells.ts              CPU cellular automata on ImageData
    registry.ts           engine factory registry
  studio/
    types.ts              Clock, EngineInstance, StudioSnapshot, settings types
    catalog.ts            engine metadata, parameter definitions, presets
    defaults.ts           defaults, randomization, snapshot encode/decode
    palettes.ts           14 five-stop palettes shared by CPU and GLSL
    timeline.ts           keyframes, interpolation, audio modulation
    compositor.ts         post FX and capture compositing
    recorder.ts           MediaRecorder wrapper
    audio.ts              mic/file analyser with smoothed bands
    zip.ts                store-only ZIP writer and download helper
  styles.css              dark laboratory UI
```

An `EngineInstance` owns its own canvas and lifecycle (`resize`, `reset`, `step`,
`dispose`). The app composites that canvas into a single present canvas, which keeps
post-processing, recording and still export identical across engines.

## Notes and limitations

- Reaction–diffusion and fluid are real GPU solvers, but run at preview resolution
  fractions for interactivity; capture re-renders at the requested size.
- PNG sequence export holds frames in memory before zipping — the frame caps keep
  memory bounded, and very long 4K sequences are intentionally refused.
- Video container depends on the browser's native `MediaRecorder` encoders:
  Chrome/Edge/Safari record MP4 (H.264) where offered; browsers without an MP4
  encoder (e.g. Firefox on Linux) record WebM (VP9/VP8). Metadata may not
  include a duration until the file is played or probed with `ffprobe`.
- Cellular automata and particles are CPU-bound; large preview sizes reduce frame rate.
