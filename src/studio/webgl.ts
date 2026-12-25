import type { EngineId } from './types'

export type GLSupport = {
  /** WebGL2 plus float render targets are both available. */
  supported: boolean
  /** EXT_color_buffer_float or EXT_color_buffer_half_float is exposed. */
  floatRender: boolean
  renderer: string
  /** Human-readable explanation when `supported` is false, else ''. */
  reason: string
}

/** Engines that render through WebGL2 (ShaderEngine / setupGL). */
const WEBGL_ENGINES: ReadonlySet<EngineId> = new Set<EngineId>(['reaction', 'fluid', 'fractals', 'noise'])

/**
 * Probe WebGL2 capability with the same context options and float-color-buffer
 * requirement as `setupGL` in src/engines/gl.ts. Uses a throwaway canvas and
 * releases its context immediately.
 */
export function detectWebGLSupport(): GLSupport {
  const unsupported = (reason: string): GLSupport => ({
    supported: false,
    floatRender: false,
    renderer: '',
    reason,
  })

  if (typeof document === 'undefined') return unsupported('WebGL2 is not available in this browser.')

  let canvas: HTMLCanvasElement | null = null
  let gl: WebGL2RenderingContext | null = null
  try {
    canvas = document.createElement('canvas')
    canvas.width = 2
    canvas.height = 2
    gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
    }) as WebGL2RenderingContext | null
  } catch {
    gl = null
  }

  if (!gl) return unsupported('WebGL2 is not available in this browser.')

  let floatRender = false
  let renderer = ''
  try {
    floatRender = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float')
    try {
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info')
      renderer = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) ?? '')
        : String(gl.getParameter(gl.RENDERER) ?? '')
    } catch {
      renderer = ''
    }
  } catch {
    floatRender = false
  } finally {
    try {
      const lose = gl.getExtension('WEBGL_lose_context')
      if (lose) lose.loseContext()
    } catch {
      // ignore context cleanup failures
    }
  }

  if (!floatRender) {
    return { supported: false, floatRender: false, renderer, reason: 'WebGL2 float render targets are not supported.' }
  }
  return { supported: true, floatRender: true, renderer, reason: '' }
}

/** True for engines that require a WebGL2-capable GPU path. */
export function engineNeedsWebGL(engineId: EngineId): boolean {
  return WEBGL_ENGINES.has(engineId)
}

/** CPU-only fallback engine used when WebGL2 is unavailable. */
export function fallbackEngineFor(engineId: EngineId): EngineId {
  return engineNeedsWebGL(engineId) ? 'particles' : engineId
}
