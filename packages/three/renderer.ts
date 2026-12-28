import { WebGLRenderer } from 'three'
import { GraphicsStartupError } from '@/three/graphics-error.js'

// Use the actual renderer as the WebGL 2 check. A separate test context
// would allocate GPU resources and could succeed with different attributes.
export function createRenderer(
  canvas: HTMLCanvasElement,
  powerPreference: WebGLPowerPreference = 'default'
) {
  try {
    return new WebGLRenderer({ canvas, antialias: true, powerPreference })
  } catch (cause) {
    throw new GraphicsStartupError('WebGL 2 initialization failed', { cause })
  }
}
