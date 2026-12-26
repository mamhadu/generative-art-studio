export type Palette = {
  id: string
  name: string
  colors: [string, string, string, string, string]
}

export const PALETTES: Palette[] = [
  { id: 'neon', name: 'Neon', colors: ['#07111f', '#00e5ff', '#3d7bff', '#b16cff', '#f8ff9b'] },
  { id: 'solar', name: 'Solar', colors: ['#1a0b02', '#ff5f1f', '#ffb02e', '#ffe66d', '#fff8d6'] },
  { id: 'ultraviolet', name: 'Ultraviolet', colors: ['#0a0618', '#3a0ca3', '#7209b7', '#b5179e', '#ff8fab'] },
  { id: 'ocean', name: 'Ocean', colors: ['#030b16', '#023e8a', '#0077b6', '#48cae4', '#ade8f4'] },
  { id: 'botanical', name: 'Botanical', colors: ['#04120a', '#14532d', '#2d6a4f', '#74c69d', '#d8f3dc'] },
  { id: 'monochrome', name: 'Monochrome', colors: ['#050505', '#3a3a3a', '#8a8a8a', '#d6d6d6', '#ffffff'] },
  { id: 'ember', name: 'Ember', colors: ['#120303', '#5a0d0d', '#b91c1c', '#f97316', '#fde68a'] },
  { id: 'ice', name: 'Ice', colors: ['#020a12', '#0e4c6b', '#3aa8c1', '#9be7f0', '#f0feff'] },
  { id: 'candy', name: 'Candy', colors: ['#1a0714', '#c2185b', '#ff4fa3', '#ffa6c9', '#fff0f6'] },
  { id: 'earth', name: 'Earth', colors: ['#120d08', '#3b2a1a', '#7f5539', '#c39b6b', '#f1e3d3'] },
  { id: 'vapor', name: 'Vaporwave', colors: ['#0d0221', '#5b0ea6', '#ff2a6d', '#05d9e8', '#d1f7ff'] },
  { id: 'copper', name: 'Copper', colors: ['#0a0705', '#4a2413', '#a8572a', '#dd9a5b', '#ffe1b8'] },
  { id: 'aurora', name: 'Aurora', colors: ['#020817', '#0b3d4f', '#1d9a8a', '#6ee7b7', '#eafff7'] },
  { id: 'reef', name: 'Reef', colors: ['#020f14', '#064e5c', '#0e9aa7', '#7be0d2', '#fff4d6'] },
]

export type RGB = [number, number, number]

const hexCache = new Map<string, RGB>()

export function hexToRgb(hex: string): RGB {
  const cached = hexCache.get(hex)
  if (cached) return cached
  const value = hex.replace('#', '')
  const n = parseInt(value, 16)
  const rgb: RGB = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  hexCache.set(hex, rgb)
  // LRU cache: keep max 20 entries
  if (hexCache.size > 20) {
    // Remove oldest entry (first inserted)
    const firstKey = hexCache.keys().next().value
    if (firstKey !== undefined) {
      hexCache.delete(firstKey)
    }
  }
  return rgb
}

export function getPalette(id: string): Palette {
  return PALETTES.find((p) => p.id === id) ?? PALETTES[0]
}

export function paletteRgb(id: string): RGB[] {
  return getPalette(id).colors.map(hexToRgb)
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t)
}

export function samplePalette(
  id: string,
  t: number,
  saturation = 100,
  cyclic = true,
  shift = 0,
): RGB {
  const colors = paletteRgb(id)
  const sat = saturation / 100
  let x: number
  if (cyclic) {
    let u = (t + shift) % 1
    if (u < 0) u += 1
    x = u * colors.length
  } else {
    x = Math.min(0.99999, Math.max(0, t + shift)) * (colors.length - 1)
  }
  const i = Math.floor(x)
  const f = smooth(x - i)
  const a = colors[i % colors.length]
  const b = colors[(i + 1) % colors.length]
  const mixed: RGB = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]
  const gray = mixed[0] * 0.299 + mixed[1] * 0.587 + mixed[2] * 0.114
  return [
    Math.min(1, Math.max(0, gray + (mixed[0] - gray) * sat)),
    Math.min(1, Math.max(0, gray + (mixed[1] - gray) * sat)),
    Math.min(1, Math.max(0, gray + (mixed[2] - gray) * sat)),
  ]
}

export function paletteCss(id: string, t: number, saturation = 100, cyclic = true, shift = 0, alpha = 1): string {
  const [r, g, b] = samplePalette(id, t, saturation, cyclic, shift)
  return `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${alpha})`
}

export function paletteGradient(id: string, type = 'linear', angle = 135): string {
  const colors = getPalette(id).colors
  if (type === 'conic') return `conic-gradient(${colors.join(',')},${colors[0]})`
  return `linear-gradient(${angle}deg,${colors.join(',')})`
}
