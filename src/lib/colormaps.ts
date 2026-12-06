/**
 * Цветовые карты «как в матанализе»: значение t ∈ [0, 1] → цвет RGB.
 * rainbow — синий (минимум) → голубой → зелёный → жёлтый → красный (максимум).
 */
export type CmapName = 'rainbow' | 'turbo' | 'viridis' | 'plasma' | 'coolwarm'
// По требованию: во всём приложении используется только Rainbow (остальные палитры оставлены в коде, но не выбираются).
export const CMAPS: { value: CmapName; label: string }[] = [{ value: 'rainbow', label: 'Rainbow' }]
export const ONLY_RAINBOW = true

type RGB = [number, number, number]
const stops = (hex: string[]): RGB[] => hex.map((h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)])
const LUT: Record<Exclude<CmapName, 'turbo'>, RGB[]> = {
  rainbow: stops(['#1e3cff', '#0096ff', '#00d2d2', '#00c850', '#96dc00', '#ffe600', '#ffa000', '#ff5000', '#dc0a0a']),
  viridis: stops(['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725']),
  plasma: stops(['#0d0887', '#46039f', '#7201a8', '#9c179e', '#bd3786', '#d8576b', '#ed7953', '#fb9f3a', '#fdca26', '#f0f921']),
  coolwarm: stops(['#3b4cc0', '#6282ea', '#8db0fe', '#b8d0f9', '#dddddd', '#f5c4ad', '#f4987a', '#e26952', '#b40426']),
}
/** Полиномиальная аппроксимация Turbo (Google AI, 2019). */
function turbo(t: number): RGB {
  const r = 34.61 + t * (1172.33 - t * (10793.56 - t * (33300.12 - t * (38394.49 - t * 14825.05))))
  const g = 23.31 + t * (557.33 + t * (1225.33 - t * (3574.96 - t * (1073.77 + t * 707.56))))
  const b = 27.2 + t * (3211.1 - t * (15327.97 - t * (27814 - t * (22569.18 - t * 6838.66))))
  return [r, g, b].map((v) => Math.max(0, Math.min(255, v))) as RGB
}
export function cmap(name: CmapName, t: number): RGB {
  if (ONLY_RAINBOW) name = 'rainbow'
  t = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0
  if (name === 'turbo') return turbo(t)
  const L = LUT[name] ?? LUT.rainbow, x = t * (L.length - 1), i = Math.min(L.length - 2, Math.floor(x)), f = x - i
  return [0, 1, 2].map((k) => L[i][k] + (L[i + 1][k] - L[i][k]) * f) as RGB
}
export const cmapCss = (name: CmapName, t: number, a = 1) => { const [r, g, b] = cmap(name, t); return a === 1 ? `rgb(${r | 0},${g | 0},${b | 0})` : `rgba(${r | 0},${g | 0},${b | 0},${a})` }
export const cmapGradient = (name: CmapName, dir = '90deg') => `linear-gradient(${dir}, ${Array.from({ length: 11 }, (_, i) => cmapCss(name, i / 10)).join(',')})`
