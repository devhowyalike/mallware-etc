type Position = Pick<PointerEvent, 'pointerId' | 'clientX' | 'clientY'>

// Track a single drag in CSS pixels, including the return leg if the
// pointer reverses direction. A second finger can still use the joystick.
export function pointerDrag(threshold = 4) {
  let id: number | undefined
  let x = 0,
    y = 0,
    distance = 0
  const delta = { x: 0, y: 0, dragging: false }
  function start(event: Position) {
    if (id !== undefined) return false
    id = event.pointerId
    x = event.clientX
    y = event.clientY
    distance = 0
    return true
  }
  function move(event: Position) {
    if (id !== event.pointerId) return
    delta.x = event.clientX - x
    delta.y = event.clientY - y
    distance += Math.abs(delta.x) + Math.abs(delta.y)
    x = event.clientX
    y = event.clientY
    delta.dragging = distance > threshold
    return delta
  }
  function reset(pointerId = id) {
    if (id === pointerId) id = undefined
  }
  function tap(event: Position) {
    if (id !== event.pointerId) return false
    reset()
    return distance < threshold
  }
  return {
    get active() {
      return id !== undefined
    },
    start,
    move,
    tap,
    reset,
  }
}
