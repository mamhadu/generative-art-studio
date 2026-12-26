import { describe, it, expect } from 'vitest'
import { detectWebGLSupport, engineNeedsWebGL, fallbackEngineFor } from '../webgl'

describe('WebGL detection', () => {
  it('detectWebGLSupport returns a GLSupport object (mocked)', () => {
    const result = detectWebGLSupport()
    expect(typeof result.supported).toBe('boolean')
    expect(typeof result.floatRender).toBe('boolean')
    expect(typeof result.reason).toBe('string')
  })

  it('engineNeedsWebGL returns true for reaction/fluid/fractals/noise', () => {
    expect(engineNeedsWebGL('reaction')).toBe(true)
    expect(engineNeedsWebGL('fluid')).toBe(true)
    expect(engineNeedsWebGL('fractals')).toBe(true)
    expect(engineNeedsWebGL('noise')).toBe(true)
    const needsParticles = engineNeedsWebGL('particles')
    expect(needsParticles).toBe(false) // CPU engine doesn't need WebGL
  })

  it('fallbackEngineFor maps GL engines to particles', () => {
    expect(fallbackEngineFor('reaction')).toBe('particles')
    expect(fallbackEngineFor('fluid')).toBe('particles')
    expect(fallbackEngineFor('noise')).toBe('particles')
    // cells is CPU-only, so it falls back to itself
    expect(fallbackEngineFor('cells')).toBe('cells')
  })
})
