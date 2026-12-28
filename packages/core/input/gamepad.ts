type Pad = Pick<Gamepad, 'id' | 'index' | 'connected' | 'mapping' | 'axes' | 'buttons'>
type Stick = { x: number; y: number }

// Rescale the remaining travel so slow movement starts smoothly in every direction.
export function readStick(out: Stick, x: number, y: number, deadZone = 0.16) {
  const radius = Math.hypot(x, y)
  if (radius <= deadZone) {
    out.x = out.y = 0
    return
  }
  const scale = (Math.min(radius, 1) - deadZone) / ((1 - deadZone) * radius)
  out.x = x * scale
  out.y = y * scale
}

// Each consumer gets a separate edge history. Reuse the sample between
// polls, so even connected, idle controllers create no per-frame objects.
export function createGamepadReader<Action extends string>(
  buttons: Record<Action, { index: number }>,
  {
    fast,
    codeKeys,
    allowUnmapped = false,
    stick = readStick,
  }: {
    fast?: number
    codeKeys?: Record<number, string>
    allowUnmapped?: boolean
    stick?: (out: Stick, x: number, y: number) => void
  } = {}
) {
  let index = -1,
    previous = 0,
    edges = 0
  const input = {
    id: '',
    codeKey: undefined as string | undefined,
    active: false,
    move: { x: 0, y: 0 },
    look: { x: 0, y: 0 },
    fast: false,
    pressed: (name: Action) => !!(edges & (1 << buttons[name].index)),
  }
  return (pads: readonly (Pad | null)[]) => {
    let pad: Pad | undefined
    for (const candidate of pads) {
      if (candidate?.connected && (candidate.mapping === 'standard' || allowUnmapped)) {
        pad = candidate
        break
      }
    }
    if (!pad) {
      index = -1
      return
    }
    let held = 0
    // Unmapped pads can drive analog axes without guessing their buttons.
    if (pad.mapping === 'standard') {
      for (let i = 0; i < pad.buttons.length && i < 32; i++)
        if (pad.buttons[i].pressed) held |= 1 << i
    }
    edges = held & ~(index === pad.index && input.id === (pad.id ?? '') ? previous : 0)
    index = pad.index
    previous = held
    stick(input.move, pad.axes[0] ?? 0, pad.axes[1] ?? 0)
    stick(input.look, pad.axes[2] ?? 0, pad.axes[3] ?? 0)
    input.id = pad.id ?? ''
    input.codeKey = edges && codeKeys ? (codeKeys[edges] ?? '') : undefined
    input.active = !!(edges || input.move.x || input.move.y || input.look.x || input.look.y)
    input.fast = fast !== undefined && !!(held & (1 << fast))
    return input
  }
}

// Embedded pages may deny access. Stop polling after a permissions error.
export function pollGamepads<T>(
  source: Pick<Navigator, 'getGamepads'>,
  read: (pads: readonly (Gamepad | null)[]) => T
) {
  let available = !!source.getGamepads
  return () => {
    if (!available) return
    let pads: ReturnType<Navigator['getGamepads']>
    try {
      pads = source.getGamepads()
    } catch {
      available = false
      return
    }
    return read(pads)
  }
}
