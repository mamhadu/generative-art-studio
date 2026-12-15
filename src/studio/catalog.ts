import type { EngineId, EngineMeta, ParamDef, ParamMap, Preset } from './types'

const p = (
  key: string,
  label: string,
  min: number,
  max: number,
  step: number,
  value: number,
  group: string,
  extra: Partial<ParamDef> = {},
): ParamDef => ({ key, label, min, max, step, default: value, group, ...extra })

const colourParams = (): ParamDef[] => [
  p('paletteShift', 'Palette shift', 0, 1, 0.005, 0, 'Color', { noKeyframe: false }),
  p('saturation', 'Saturation', 0, 165, 1, 100, 'Color', { unit: '%', noKeyframe: false }),
]

const motionParams = (speedLabel = 'Simulation speed'): ParamDef[] => [
  p('speed', speedLabel, 0.05, 2.5, 0.01, 1, 'Motion', { audio: 'level' }),
  p('interact', 'Pointer influence', 0, 2, 0.05, 1, 'Interaction'),
]

export const ENGINES: EngineMeta[] = [
  {
    id: 'reaction',
    name: 'Reaction–Diffusion',
    shortName: 'Reaction',
    tagline: 'Gray–Scott solver',
    description: 'Two chemicals, one living field. Coral, cells and fingerprints that never stop growing.',
    accent: '#c6f36a',
    loopSafe: false,
    nativeExport: false,
    params: [
      p('feed', 'Feed rate', 0.005, 0.09, 0.0001, 0.0545, 'Chemistry'),
      p('kill', 'Kill rate', 0.03, 0.08, 0.0001, 0.0620, 'Chemistry'),
      p('diffA', 'Diffusion A', 0.4, 1.4, 0.01, 1, 'Chemistry'),
      p('diffB', 'Diffusion B', 0.15, 0.8, 0.01, 0.5, 'Chemistry'),
      p('steps', 'Solver steps / frame', 1, 24, 1, 8, 'Simulation', { audio: 'bass' }),
      p('resolution', 'Simulation grid', 0, 4, 1, 3, 'Simulation', {
        options: [
          { label: '192', value: 0 },
          { label: '256', value: 1 },
          { label: '384', value: 2 },
          { label: '512', value: 3 },
          { label: '768', value: 4 },
        ],
      }),
      p('brush', 'Brush radius', 2, 90, 1, 28, 'Interaction', { unit: 'px' }),
      ...motionParams(),
      ...colourParams(),
    ],
  },
  {
    id: 'particles',
    name: 'Particle Flow Fields',
    shortName: 'Flow',
    tagline: 'Curl-noise swarm',
    description: 'Tens of thousands of particles tracing invisible vector fields. Smoke, galaxies, silk.',
    accent: '#62d9f5',
    loopSafe: true,
    nativeExport: false,
    params: [
      p('count', 'Particle count', 1000, 120000, 1000, 32000, 'Simulation'),
      p('field', 'Vector field', 0, 4, 1, 0, 'Simulation', {
        options: [
          { label: 'Curl noise', value: 0 },
          { label: 'Perlin drift', value: 1 },
          { label: 'Vortex', value: 2 },
          { label: 'Radial', value: 3 },
          { label: 'Kaleidoscope', value: 4 },
        ],
      }),
      p('flowScale', 'Field scale', 0.2, 8, 0.1, 2.2, 'Simulation', { audio: 'mid' }),
      p('flowStrength', 'Field strength', 0.1, 5, 0.05, 1.1, 'Simulation', { audio: 'bass' }),
      p('swirl', 'Swirl', 0, 3, 0.05, 0.6, 'Simulation', { audio: 'treble' }),
      p('trails', 'Trail persistence', 0.005, 0.25, 0.005, 0.055, 'Look'),
      p('lineWidth', 'Trail width', 0.2, 3, 0.1, 0.8, 'Look'),
      ...motionParams('Motion speed'),
      ...colourParams(),
    ],
  },
  {
    id: 'fluid',
    name: 'Fluid Simulation',
    shortName: 'Fluid',
    tagline: 'Stable fluids solver',
    description: 'A GPU Navier–Stokes solve. Drag through ink, velocity and vorticity in real time.',
    accent: '#7dd3fc',
    loopSafe: false,
    nativeExport: false,
    params: [
      p('resolution', 'Solver grid', 0, 4, 1, 2, 'Simulation', {
        options: [
          { label: '128', value: 0 },
          { label: '160', value: 1 },
          { label: '192', value: 2 },
          { label: '256', value: 3 },
          { label: '320', value: 4 },
        ],
      }),
      p('velocityDissipation', 'Velocity damping', 0.9, 1, 0.001, 0.99, 'Simulation'),
      p('dyeDissipation', 'Ink damping', 0.9, 1, 0.001, 0.987, 'Simulation'),
      p('vorticity', 'Vorticity', 0, 50, 1, 22, 'Simulation', { audio: 'treble' }),
      p('pressure', 'Pressure iterations', 4, 40, 1, 20, 'Simulation'),
      p('splatForce', 'Splat force', 100, 4000, 50, 1200, 'Interaction', { audio: 'bass' }),
      p('splatRadius', 'Splat radius', 0.01, 0.3, 0.005, 0.09, 'Interaction'),
      p('auto', 'Ambient emitters', 0, 5, 0.5, 1.5, 'Interaction', { audio: 'bass' }),
      p('exposure', 'Ink exposure', 0.5, 3, 0.05, 1.15, 'Look', { audio: 'treble' }),
      ...motionParams('Flow speed'),
      ...colourParams(),
    ],
  },
  {
    id: 'fractals',
    name: 'Fractals',
    shortName: 'Fractals',
    tagline: 'Escape-time shader',
    description: 'Infinite detail rendered on the GPU. Mandelbrot, Julia, Burning Ship and Tricorn.',
    accent: '#c4a5ff',
    loopSafe: true,
    nativeExport: true,
    params: [
      p('mode', 'Fractal', 0, 4, 1, 0, 'Fractal', {
        options: [
          { label: 'Mandelbrot', value: 0 },
          { label: 'Julia', value: 1 },
          { label: 'Burning Ship', value: 2 },
          { label: 'Tricorn', value: 3 },
          { label: 'Celtic', value: 4 },
        ],
      }),
      p('detail', 'Iteration depth', 32, 512, 8, 160, 'Fractal'),
      p('zoom', 'Zoom', 0.1, 8, 0.01, 1, 'Fractal', { audio: 'bass' }),
      p('juliaRe', 'Julia real', -1.5, 1.5, 0.001, -0.8, 'Fractal'),
      p('juliaIm', 'Julia imaginary', -1.5, 1.5, 0.001, 0.156, 'Fractal'),
      p('warp', 'Orbit warp', 0, 2, 0.05, 0.15, 'Fractal', { audio: 'mid' }),
      p('colorCycles', 'Color cycles', 0.2, 6, 0.1, 1.4, 'Look', { audio: 'treble' }),
      ...motionParams('Animation speed'),
      ...colourParams(),
    ],
  },
  {
    id: 'noise',
    name: 'Noise & Waves',
    shortName: 'Noise',
    tagline: 'Domain-warped shader',
    description: 'fBm clouds, interference, marble and topographic contour fields with perfect loops.',
    accent: '#f0c674',
    loopSafe: true,
    nativeExport: true,
    params: [
      p('mode', 'Field', 0, 5, 1, 1, 'Field', {
        options: [
          { label: 'fBm clouds', value: 0 },
          { label: 'Domain warp', value: 1 },
          { label: 'Interference', value: 2 },
          { label: 'Topographic', value: 3 },
          { label: 'Marble', value: 4 },
          { label: 'Cymatic', value: 5 },
        ],
      }),
      p('frequency', 'Frequency', 0.4, 8, 0.05, 2, 'Field', { audio: 'mid' }),
      p('detail', 'Octaves', 1, 8, 1, 5, 'Field'),
      p('warp', 'Warp amount', 0, 3, 0.05, 1.1, 'Field', { audio: 'bass' }),
      p('contrast', 'Contrast', 0.5, 3, 0.05, 1, 'Look', { audio: 'level' }),
      p('colorCycles', 'Color cycles', 0.2, 6, 0.1, 1.2, 'Look', { audio: 'treble' }),
      ...motionParams('Animation speed'),
      ...colourParams(),
    ],
  },
  {
    id: 'cells',
    name: 'Cellular Automata',
    shortName: 'Cells',
    tagline: 'Cyclic & life rules',
    description: 'Local rules, global order. Cyclic wave automata, Conway life and Brian’s Brain.',
    accent: '#8ee6a8',
    loopSafe: false,
    nativeExport: false,
    params: [
      p('rule', 'Rule set', 0, 3, 1, 0, 'Rule', {
        options: [
          { label: 'Cyclic waves', value: 0 },
          { label: 'Conway life', value: 1 },
          { label: "Brian's brain", value: 2 },
          { label: 'Seeds', value: 3 },
        ],
      }),
      p('states', 'Cyclic states', 3, 24, 1, 12, 'Rule'),
      p('neighbors', 'Neighborhood', 0, 1, 1, 1, 'Rule', {
        options: [
          { label: '4 · von Neumann', value: 0 },
          { label: '8 · Moore', value: 1 },
        ],
      }),
      p('threshold', 'Activation threshold', 1, 8, 1, 1, 'Rule'),
      p('cellSize', 'Cell size', 2, 24, 1, 6, 'Look', { unit: 'px' }),
      p('stepsSec', 'Steps / second', 1, 60, 1, 18, 'Simulation', { audio: 'level' }),
      p('decay', 'Trail decay', 0, 0.99, 0.01, 0.35, 'Look', { audio: 'treble' }),
      p('brush', 'Brush radius', 2, 60, 1, 20, 'Interaction', { unit: 'cells' }),
      ...motionParams('Evolution speed'),
      ...colourParams(),
    ],
  },
]

export const ENGINE_MAP: Record<EngineId, EngineMeta> = Object.fromEntries(
  ENGINES.map((e) => [e.id, e]),
) as Record<EngineId, EngineMeta>

export function defaultParams(engineId: EngineId): ParamMap {
  const out: ParamMap = {}
  for (const def of ENGINE_MAP[engineId].params) out[def.key] = def.default
  return out
}

export function mergeParams(engineId: EngineId, values: Partial<ParamMap> | undefined, preserve?: ParamMap): ParamMap {
  const base = defaultParams(engineId)
  if (preserve) {
    for (const key of ['speed', 'interact', 'paletteShift', 'saturation']) {
      if (key in base && key in preserve) base[key] = preserve[key]
    }
  }
  if (values) {
    for (const [key, value] of Object.entries(values)) {
      if (key in base && typeof value === 'number' && Number.isFinite(value)) base[key] = value
    }
  }
  return base
}

export const ANIMATABLE_KEYS = (engineId: EngineId): ParamDef[] =>
  ENGINE_MAP[engineId].params.filter((d) => !d.noKeyframe && !d.options)

export const PRESETS: Preset[] = [
  {
    id: 'rd-coral',
    name: 'Coral reef',
    engineId: 'reaction',
    paletteId: 'reef',
    seed: 4231,
    params: { feed: 0.0545, kill: 0.062, steps: 10, resolution: 3, brush: 34, speed: 0.9 },
  },
  {
    id: 'rd-mitosis',
    name: 'Mitosis',
    engineId: 'reaction',
    paletteId: 'aurora',
    seed: 9182,
    params: { feed: 0.026, kill: 0.051, steps: 9, resolution: 3, brush: 26, speed: 0.8 },
  },
  {
    id: 'rd-worms',
    name: 'Worms',
    engineId: 'reaction',
    paletteId: 'ultraviolet',
    seed: 1771,
    params: { feed: 0.054, kill: 0.063, steps: 8, resolution: 3, brush: 22, speed: 1 },
  },
  {
    id: 'rd-maze',
    name: 'Maze',
    engineId: 'reaction',
    paletteId: 'ocean',
    seed: 3307,
    params: { feed: 0.029, kill: 0.057, steps: 10, resolution: 3, brush: 30, speed: 0.75 },
  },
  {
    id: 'rd-fingerprint',
    name: 'Fingerprint',
    engineId: 'reaction',
    paletteId: 'ember',
    seed: 7019,
    params: { feed: 0.037, kill: 0.06, steps: 8, resolution: 3, brush: 24, speed: 0.9 },
  },
  {
    id: 'rd-bubbles',
    name: 'Bubbles',
    engineId: 'reaction',
    paletteId: 'ice',
    seed: 5510,
    params: { feed: 0.018, kill: 0.051, steps: 12, resolution: 3, brush: 40, speed: 1.1 },
  },
  {
    id: 'pf-galaxy',
    name: 'Galaxy',
    engineId: 'particles',
    paletteId: 'vapor',
    seed: 8831,
    params: { field: 0, count: 48000, flowScale: 2.8, flowStrength: 1.3, swirl: 0.9, trails: 0.035, lineWidth: 0.7 },
  },
  {
    id: 'pf-smoke',
    name: 'Smoke signal',
    engineId: 'particles',
    paletteId: 'monochrome',
    seed: 2201,
    params: { field: 1, count: 32000, flowScale: 1.6, flowStrength: 0.8, swirl: 0.2, trails: 0.08, lineWidth: 1.2 },
  },
  {
    id: 'pf-electric',
    name: 'Electric storm',
    engineId: 'particles',
    paletteId: 'neon',
    seed: 6644,
    params: { field: 0, count: 60000, flowScale: 4.2, flowStrength: 2.2, swirl: 1.4, trails: 0.025, lineWidth: 0.6, speed: 1.3 },
  },
  {
    id: 'pf-vortex',
    name: 'Vortex',
    engineId: 'particles',
    paletteId: 'solar',
    seed: 9991,
    params: { field: 2, count: 42000, flowScale: 2.2, flowStrength: 1.6, swirl: 1.6, trails: 0.04, lineWidth: 0.9 },
  },
  {
    id: 'pf-kaleido',
    name: 'Kaleidoscope',
    engineId: 'particles',
    paletteId: 'candy',
    seed: 4120,
    params: { field: 4, count: 56000, flowScale: 3.4, flowStrength: 1.2, swirl: 1.2, trails: 0.045, lineWidth: 0.8 },
  },
  {
    id: 'pf-silk',
    name: 'Silk',
    engineId: 'particles',
    paletteId: 'copper',
    seed: 3077,
    params: { field: 1, count: 24000, flowScale: 1.1, flowStrength: 0.55, swirl: 0.1, trails: 0.12, lineWidth: 1.4 },
  },
  {
    id: 'fl-ink',
    name: 'Ink bloom',
    engineId: 'fluid',
    paletteId: 'vapor',
    seed: 5511,
    params: { resolution: 2, vorticity: 18, splatRadius: 0.09, splatForce: 1100, auto: 1.5, exposure: 1.05 },
  },
  {
    id: 'fl-toxic',
    name: 'Toxic smoke',
    engineId: 'fluid',
    paletteId: 'botanical',
    seed: 7272,
    params: { resolution: 2, vorticity: 34, velocityDissipation: 0.99, dyeDissipation: 0.989, splatRadius: 0.065, auto: 2, exposure: 1.1 },
  },
  {
    id: 'fl-lava',
    name: 'Lava lamp',
    engineId: 'fluid',
    paletteId: 'ember',
    seed: 1919,
    params: { resolution: 2, vorticity: 12, velocityDissipation: 0.98, dyeDissipation: 0.99, splatRadius: 0.14, auto: 2.5, exposure: 1.15 },
  },
  {
    id: 'fl-nebula',
    name: 'Nebula',
    engineId: 'fluid',
    paletteId: 'ultraviolet',
    seed: 8888,
    params: { resolution: 3, vorticity: 40, dyeDissipation: 0.989, splatRadius: 0.08, splatForce: 1600, auto: 2, exposure: 1.15 },
  },
  {
    id: 'fl-milk',
    name: 'Milk',
    engineId: 'fluid',
    paletteId: 'ice',
    seed: 3401,
    params: { resolution: 2, vorticity: 8, velocityDissipation: 0.992, dyeDissipation: 0.991, splatRadius: 0.18, auto: 1.5, exposure: 1.1 },
  },
  {
    id: 'fr-deep',
    name: 'Deep Mandelbrot',
    engineId: 'fractals',
    paletteId: 'neon',
    seed: 1,
    params: { mode: 0, detail: 220, zoom: 1.35, colorCycles: 2.1, warp: 0.12, speed: 0.5 },
  },
  {
    id: 'fr-julia',
    name: 'Julia bloom',
    engineId: 'fractals',
    paletteId: 'candy',
    seed: 2,
    params: { mode: 1, detail: 200, zoom: 1.05, colorCycles: 1.8, juliaRe: -0.79, juliaIm: 0.15, speed: 0.8 },
  },
  {
    id: 'fr-ship',
    name: 'Burning coast',
    engineId: 'fractals',
    paletteId: 'ember',
    seed: 3,
    params: { mode: 2, detail: 180, zoom: 1.8, colorCycles: 2.4, warp: 0.3, speed: 0.45 },
  },
  {
    id: 'fr-tricorn',
    name: 'Tricorn',
    engineId: 'fractals',
    paletteId: 'aurora',
    seed: 4,
    params: { mode: 3, detail: 190, zoom: 1.2, colorCycles: 1.6, speed: 0.6 },
  },
  {
    id: 'fr-celtic',
    name: 'Celtic frost',
    engineId: 'fractals',
    paletteId: 'ice',
    seed: 5,
    params: { mode: 4, detail: 210, zoom: 1.5, colorCycles: 2.8, warp: 0.4, speed: 0.5 },
  },
  {
    id: 'nw-topo',
    name: 'Topographic',
    engineId: 'noise',
    paletteId: 'earth',
    seed: 611,
    params: { mode: 3, frequency: 2.4, detail: 6, warp: 0.8, contrast: 1.25, colorCycles: 1.1, speed: 0.35 },
  },
  {
    id: 'nw-marble',
    name: 'Marble',
    engineId: 'noise',
    paletteId: 'monochrome',
    seed: 612,
    params: { mode: 4, frequency: 3.2, detail: 6, warp: 1.6, contrast: 1.1, colorCycles: 1.5, speed: 0.3 },
  },
  {
    id: 'nw-aurora',
    name: 'Aurora veil',
    engineId: 'noise',
    paletteId: 'aurora',
    seed: 613,
    params: { mode: 1, frequency: 1.8, detail: 5, warp: 2.1, contrast: 1.2, colorCycles: 1.9, speed: 0.5 },
  },
  {
    id: 'nw-cymatic',
    name: 'Cymatic',
    engineId: 'noise',
    paletteId: 'ice',
    seed: 614,
    params: { mode: 5, frequency: 5.2, detail: 4, warp: 0.5, contrast: 1.4, colorCycles: 2.2, speed: 0.6 },
  },
  {
    id: 'nw-cloud',
    name: 'Cloud chamber',
    engineId: 'noise',
    paletteId: 'neon',
    seed: 615,
    params: { mode: 0, frequency: 2.6, detail: 7, warp: 0.4, contrast: 1.15, colorCycles: 1.3, speed: 0.4 },
  },
  {
    id: 'ca-coral',
    name: 'Coral waves',
    engineId: 'cells',
    paletteId: 'reef',
    seed: 311,
    params: { rule: 0, states: 14, neighbors: 1, threshold: 1, cellSize: 5, stepsSec: 24, decay: 0.15, speed: 1 },
  },
  {
    id: 'ca-life',
    name: 'Neon life',
    engineId: 'cells',
    paletteId: 'neon',
    seed: 312,
    params: { rule: 1, neighbors: 1, cellSize: 4, stepsSec: 14, decay: 0.2, speed: 0.8 },
  },
  {
    id: 'ca-brain',
    name: 'Brainstorm',
    engineId: 'cells',
    paletteId: 'ultraviolet',
    seed: 313,
    params: { rule: 2, neighbors: 1, cellSize: 4, stepsSec: 20, decay: 0.1, speed: 1 },
  },
  {
    id: 'ca-seeds',
    name: 'Seeds of chaos',
    engineId: 'cells',
    paletteId: 'solar',
    seed: 314,
    params: { rule: 3, neighbors: 1, cellSize: 5, stepsSec: 10, decay: 0.3, speed: 1 },
  },
]

export function presetsFor(engineId: EngineId): Preset[] {
  return PRESETS.filter((preset) => preset.engineId === engineId)
}
