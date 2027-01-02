/**
 * Шкалы цвета: значение t ∈ [0, 1] → цвет. Те же 9 ступеней, что --r0…--r8 (плотность: больше = светлее на чёрном,
 * больше = темнее на белом) и --v0…--v8 (от −1 до +1) в src/styles/tokens.css: меняешь там — меняй и здесь.
 * Ключ 'rainbow' — историческое имя в сохранённых настройках; рисует шкалу плотности.
 */
export type CmapName = 'rainbow' | 'diverge'
export const CMAPS: { value: CmapName; label: string }[] = [{ value: 'rainbow', label: 'плотность' }]

type RGB = [number, number, number]
const stops = (s: string): RGB[] => s.split(' ').map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB)
const DARK = { rainbow: stops('0D1C30 152D4A 1E4167 2A5A8D 3A7BBB 569CE2 78BCFF B5DBFF F4FAFF'), diverge: stops('FF7D87 C55361 813946 3E222D 121A26 1A3553 2B5C90 4B93D8 78BCFF') }
const LIGHT = { rainbow: stops('E3EDF9 C4D8F2 A0C0EA 79A6E1 4B88DA 0B63D6 094FAB 07387A 05204A'), diverge: stops('B3263F D5576B E9949F F6CFD4 F1F5FA C9DDF7 8DB6EC 3F83DC 0B54B8') }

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
