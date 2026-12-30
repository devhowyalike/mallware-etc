// Limit device density and, optionally, total drawing-buffer pixels.
export function drawingRatio(
  maxRatio: number,
  width: number,
  height: number,
  density: number,
  pixels = Infinity
) {
  return Math.min(maxRatio, density, Math.sqrt(pixels / (width * height)))
}

// Keep texture and shadow allocations stable during movement. Only the drawing
// buffer and live mirrors follow sustained changes in frame time.
export class AdaptiveQuality<Level extends string> {
  level: Level
  private wasMoving = false
  private elapsed = 0
  private frames = 0
  private streak = 0
  private upgrades = 0

  constructor(
    private levels: readonly Level[],
    public choice: NoInfer<Level> | 'auto',
    private initial: NoInfer<Level>
  ) {
    this.level = this.assets
  }

  get assets() {
    return this.choice === 'auto' ? this.initial : this.choice
  }

  select(choice: Level | 'auto') {
    this.choice = choice
    this.level = this.assets
    this.upgrades = 0
    this.resetSamples()
  }

  private resetSamples() {
    this.elapsed = this.frames = this.streak = 0
  }

  sample(milliseconds: number, moving: boolean) {
    // The first frame after a pause includes idle time. Only measure intervals
    // between consecutive frames of uninterrupted movement.
    const continuous = moving && this.wasMoving
    this.wasMoving = moving
    if (!continuous || this.choice !== 'auto' || milliseconds <= 0 || milliseconds > 250) {
      this.resetSamples()
      return false
    }
    this.elapsed += milliseconds
    this.frames++
    if (this.elapsed < 1000) return false
    const fps = (1000 * this.frames) / this.elapsed
    this.elapsed = this.frames = 0
    const { levels } = this
    const index = levels.indexOf(this.level)
    if (fps < 34 && index > 0) this.streak = Math.min(0, this.streak) - 1
    else if (fps > 55 && index < levels.length - 1) this.streak = Math.max(0, this.streak) + 1
    else this.streak = 0

    // Require more headroom after each promotion to avoid bouncing between levels.
    if (this.streak > -2 && this.streak < 5 + this.upgrades * 5) return false
    if (this.streak > 0) this.upgrades++
    this.level = levels[index + Math.sign(this.streak)]
    this.resetSamples()
    return true
  }
}

// Keep the original chain for upgrades. Only release when the actual level changes.
export function compressedTextureQuality(map: import('three').CompressedTexture) {
  const levels = map.mipmaps
  if (!levels.length) throw new RangeError('Expected at least one mip level')
  return ({ maxWidth, anisotropy }: { maxWidth: number; anisotropy: number }) => {
    let index = 0
    while (index + 1 < levels.length && levels[index].width > maxWidth) index++
    const { width, height } = levels[index]
    const resize = map.image.width !== width
    if (resize) {
      map.dispose()
      map.mipmaps = index ? levels.slice(index) : levels
      map.image = { width, height }
    }
    if (resize || map.anisotropy !== anisotropy) {
      map.anisotropy = anisotropy
      map.needsUpdate = true
    }
  }
}
