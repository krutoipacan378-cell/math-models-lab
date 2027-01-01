/**
 * Шкалы цвета: значение t ∈ [0, 1] → цвет. Те же 9 ступеней, что --r0…--r8 (плотность: больше = светлее на чёрном,
 * больше = темнее на белом) и --v0…--v8 (от −1 до +1) в src/styles/tokens.css: меняешь там — меняй и здесь.
 * Ключ 'rainbow' — историческое имя в сохранённых настройках; рисует шкалу плотности.
 */
export type CmapName = 'rainbow' | 'diverge'
export const CMAPS: { value: CmapName; label: string }[] = [{ value: 'rainbow', label: 'плотность' }]

type RGB = [number, number, number]
const stops = (s: string): RGB[] => s.split(' ').map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB)
const DARK = { rainbow: stops('0E1B2A 213246 354C65 4A6784 5B84AA 6BA1D4 7CC0FF B8DDFF F2F8FF'), diverge: stops('7396EA 5274BE 35508A 1C2D50 0F141B 3A3A3B 6E6C69 ABA7A0 F5F2EC') }
const LIGHT = { rainbow: stops('E6EEF6 C2D3E3 9EB8D0 7C9DBC 5082B9 0A64BE 0A4C90 093665 06213D'), diverge: stops('173C70 3F639E 7E9BC8 C3D1E8 F4F6F8 CFCBC5 98938B 5A554E 14110D') }

function at(L: RGB[], t: number): RGB {
  const x = t * (L.length - 1), i = Math.min(L.length - 2, Math.floor(x)), f = x - i
  return [0, 1, 2].map((k) => L[i][k] + (L[i + 1][k] - L[i][k]) * f) as RGB
}
export function cmap(name: CmapName, t: number): RGB {
  return at((document.documentElement.classList.contains('dark') ? DARK : LIGHT)[name], Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0)
}
export const cmapCss = (name: CmapName, t: number, a = 1) => { const [r, g, b] = cmap(name, t); return a === 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})` }
const varOf = { rainbow: 'r', diverge: 'v' }
/** Полоска-легенда на CSS-переменных: сама меняется вместе с темой. */
export const cmapGradient = (name: CmapName, dir = '90deg') => `linear-gradient(${dir}, ${Array.from({ length: 9 }, (_, i) => `var(--${varOf[name]}${i})`).join(', ')})`
const lum = (c: RGB) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
/** Ячейка матрицы корреляций: фон по шкале −1…+1, текст чёрный или белый, что контрастнее (не ниже 4.5). */
export function corrCell(c: number) {
  const t = (Math.min(1, Math.max(-1, c || 0)) + 1) / 2, L = at(LIGHT.diverge, t), D = at(DARK.diverge, t)
  const ink = (x: RGB) => (lum(x) > 0.179 ? '#000' : '#fff'), css = (x: RGB) => `rgb(${x.map(Math.round).join(',')})`
  return { background: `light-dark(${css(L)}, ${css(D)})`, color: `light-dark(${ink(L)}, ${ink(D)})` }
}
