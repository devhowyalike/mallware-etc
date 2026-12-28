import type { WebGLRenderer } from 'three'

// Never include a URL's host, query, blob identifier or inlined bytes.
export function assetName(url: string) {
  if (/^(data|blob):/.test(url)) return url.split(':', 1)[0]
  return url.split(/[?#]/, 1)[0].split('/').pop() ?? ''
}

import { programName } from '@/core/diagnostics.js'

type Program = Parameters<typeof programName>[0]
// Watch submissions only during a recording. Do not query GL for completion,
// which can itself introduce a stall.
export function traceRender(
  renderer: WebGLRenderer,
  event: (kind: string, ...details: string[]) => void
) {
  const drawn = new WeakSet<Program>()
  const draw = renderer.renderBufferDirect
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    draw.call(this, camera, scene, geometry, material, object, group)
    const { currentProgram } = renderer.properties.get(material) as { currentProgram?: Program }
    if (!currentProgram || drawn.has(currentProgram)) return
    drawn.add(currentProgram)
    const map = 'map' in material ? (material.map as { image?: { src?: string } } | null) : null
    event(
      'first-draw',
      programName(currentProgram),
      material.name,
      'uniforms' in material && material.uniforms ? Object.keys(material.uniforms).join('+') : '',
      material.transparent ? 'transparent' : '',
      object.name || object.type,
      Object.keys(material.defines ?? {}).join('+'),
      material.alphaTest ? 'alphaTest' : '',
      assetName(map?.image?.src ?? '')
    )
  }

  const state = renderer.state
  const restore: (() => void)[] = []
  for (const method of [
    'texImage2D',
    'texSubImage2D',
    'compressedTexImage2D',
    'compressedTexSubImage2D',
  ] as const) {
    const upload = state[method]
    const offset = method.includes('Sub') ? 4 : 3
    state[method] = (...args: unknown[]) => {
      const begin = performance.now()
      const result = Reflect.apply(upload, state, args)
      const end = performance.now()
      const data = args.at(-1) as { src?: string; width?: number; height?: number } | null
      if (data != null) {
        const width = data.width ?? args[offset]
        const height = data.height ?? args[offset + 1]
        event(
          'upload',
          method,
          `mip${args[1]}`,
          `${width}x${height}`,
          assetName(data.src ?? ''),
          `${(end - begin).toFixed(2)}ms`
        )
      }
      return result
    }
    restore.push(() => {
      Object.assign(state, { [method]: upload })
    })
  }
  return () => {
    renderer.renderBufferDirect = draw
    for (const reset of restore) reset()
  }
}
