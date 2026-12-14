import type { EngineFactory, EngineId } from '../studio/types'
import { createReactionEngine } from './reaction'
import { createParticleEngine } from './particles'
import { createFluidEngine } from './fluid'
import { createFractalEngine } from './fractals'
import { createNoiseEngine } from './noise'
import { createCellsEngine } from './cells'

export const ENGINE_FACTORIES: Record<EngineId, EngineFactory> = {
  reaction: createReactionEngine,
  particles: createParticleEngine,
  fluid: createFluidEngine,
  fractals: createFractalEngine,
  noise: createNoiseEngine,
  cells: createCellsEngine,
}

export function createEngine(engineId: EngineId, seed: number, params: Record<string, number>) {
  return ENGINE_FACTORIES[engineId](seed, params)
}
