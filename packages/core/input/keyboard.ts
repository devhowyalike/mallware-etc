type Action = 'forward' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight' | 'fast'

const defaults = {
  KeyW: 'forward',
  KeyS: 'back',
  ArrowUp: 'forward',
  ArrowDown: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowLeft: 'turnLeft',
  ArrowRight: 'turnRight',
  ShiftLeft: 'fast',
  ShiftRight: 'fast',
} as const

export function modified(
  event: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey' | 'isComposing'>
) {
  return event.ctrlKey || event.altKey || event.metaKey || event.isComposing
}

// Recompute axes on key edges. A physical key and a touch button can
// hold the same action, so releasing either should leave the other active.
export function movementKeys(overrides: Record<string, Action | undefined> = {}) {
  const bindings: Record<string, Action | undefined> = { ...defaults, ...overrides }
  const sources = new Map<string | number, Action>()
  const held = new Set<Action>()
  const keys = { active: false, forward: 0, right: 0, turn: 0, shift: false, press, release, reset }
  function refresh() {
    held.clear()
    for (const action of sources.values()) held.add(action)
    keys.active = held.size > 0
    keys.forward = Number(held.has('forward')) - Number(held.has('back'))
    keys.right = Number(held.has('right')) - Number(held.has('left'))
    keys.turn = Number(held.has('turnRight')) - Number(held.has('turnLeft'))
    keys.shift = held.has('fast')
  }
  function press(code: string, repeat = false, source: string | number = code) {
    const action = bindings[code]
    if (!action || !Object.hasOwn(bindings, code)) return false
    if (!repeat && !sources.has(source)) {
      sources.set(source, action)
      refresh()
    }
    return true
  }
  function release(source: string | number) {
    if (sources.delete(source)) refresh()
  }
  function reset() {
    sources.clear()
    refresh()
  }
  return keys
}
