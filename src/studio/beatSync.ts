import { AudioLevels } from './types';

/**
 * Returns a sync factor based on beat information.
 * - `beatFactor`: based on beatCount (0-1 range up to 100 beats)
 * - `phaseMod`: sinusoidal modulation based on beat phase
 * Returns a value in [0, 1].
 */
export function getSyncFactor(levels: AudioLevels): number {
  if (!levels.active) return 0;
  // Beat count factor (0-1) based on beatCount up to 100 beats
  const beatFactor = Math.min(1, Math.min(levels.beatCount / 100, 1));
  // Phase modulation (sinusoidal) between -0.5 and 0.5
  const phaseMod = Math.sin(2 * Math.PI * levels.beatPhase);
  // Combine and clamp to [0,1]
  return Math.min(1, Math.max(0, beatFactor + phaseMod * 0.5));
}
