type Box = (
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  tint: number
) => number

// Each letter is five rows of three pixels, from top to bottom.
const letters: Record<string, string> = {
  C: '111100100100111',
  D: '110101101101110',
  E: '111100110100111',
  H: '101101111101101',
  O: '111101101101111',
  R: '110101110101101',
  S: '111100111001111',
}
const white = 0xfff6e3,
  ink = 0x243d42,
  wood = 0xa8683c,
  glow = 0xf6dfa8
const face = 0.15 // The atrium side of the dividing wall.

function sign(box: Box, x: number, text: string) {
  const pixel = 0.075
  const left = x - ((text.length * 4 - 2) / 2) * pixel
  for (const [i, letter] of [...text].entries())
    for (const [j, on] of [...letters[letter]].entries()) {
      if (on === '0') continue
      const column = i * 4 + (j % 3)
      const row = Math.floor(j / 3)
      box(left + column * pixel, 3.23 - row * pixel, face + 0.13, pixel, pixel, 0.04, white)
    }
}

// Build the shared shop front. Return the parts that change color by year.
function front(box: Box, x: number, name: string) {
  box(x, 1.4, face + 0.02, 2.9, 2.3, 0.04, ink)
  box(x, 1.45, face + 0.05, 2.7, 2, 0.04, glow)
  box(x, 0.2, face + 0.12, 2.9, 0.4, 0.24, wood)
  const accents = [box(x, 3.08, face + 0.05, 2.9, 0.62, 0.12, ink)]
  // Alternate the awning stripes and let them slope away from the sign.
  for (let i = 0; i < 9; i++) {
    const stripe = x + (i - 4) * (2.9 / 9)
    for (let step = 0; step < 3; step++) {
      const part = box(
        stripe,
        2.7 - step * 0.09,
        face + 0.14 + step * 0.13,
        2.9 / 9,
        0.1,
        0.16,
        white
      )
      if (i % 2 === 0) accents.push(part)
    }
  }
  sign(box, x, name)
  return accents
}

function records(box: Box, x: number) {
  const sleeves = [0xc8452f, 0x2f7f86, 0xe0a52e, 0x6b4a7d, 0x3f8f5c]
  for (let row = 0; row < 2; row++)
    for (let i = 0; i < 5; i++) {
      const cx = x + (i - 2) * 0.5
      const cy = 2.02 - row * 0.52
      box(cx, cy, face + 0.09, 0.42, 0.42, 0.03, sleeves[(i + row * 2) % sleeves.length])
      box(cx, cy, face + 0.11, 0.2, 0.2, 0.02, ink)
      box(cx, cy, face + 0.125, 0.06, 0.06, 0.02, white)
    }
  // Sleeves stand upright in the bins below the wall display.
  for (const side of [-1, 1]) {
    box(x + side * 0.65, 0.65, face + 0.24, 1.2, 0.5, 0.36, wood)
    for (let i = 0; i < 9; i++)
      box(
        x + side * 0.65 + (i - 4) * 0.12,
        0.95,
        face + 0.24,
        0.08,
        0.28,
        0.28,
        sleeves[i % sleeves.length]
      )
  }
}

function shoes(box: Box, x: number) {
  const colors = [0x8a3b2a, 0x243d42, 0xd9862f, 0x2f7f86]
  for (let shelf = 0; shelf < 3; shelf++) {
    const y = 0.72 + shelf * 0.55
    box(x, y, face + 0.18, 2.6, 0.05, 0.24, wood)
    for (let i = 0; i < 4; i++) {
      const cx = x + (i - 1.5) * 0.62
      const color = colors[(i + shelf) % colors.length]
      box(cx, y + 0.045, face + 0.2, 0.4, 0.04, 0.14, white)
      box(cx + 0.04, y + 0.1, face + 0.2, 0.32, 0.08, 0.12, color)
      box(cx - 0.1, y + 0.17, face + 0.2, 0.18, 0.16, 0.12, color)
    }
  }
}

export function storefronts(box: Box, [left, right]: number[]) {
  const accents = [...front(box, left, 'RECORDS'), ...front(box, right, 'SHOES')]
  records(box, left)
  shoes(box, right)
  return accents
}
