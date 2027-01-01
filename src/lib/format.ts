export function fmt(x: number | undefined | null, digits = 4): string {
  if (x === undefined || x === null || Number.isNaN(x)) return '—'
  if (!isFinite(x)) return x > 0 ? '∞' : '−∞'
  const ax = Math.abs(x)
  if (ax < 1e-99) return '0' // хвост плотности за пределом точности, а не значение
  if (ax !== 0 && (ax >= 1e6 || ax < Math.pow(10, -Math.max(digits, 1)))) return x.toExponential(Math.max(1, digits - 2)).replace('-', '−')
  const s = Number(x.toFixed(digits)).toString()
  return s.replace('-', '−')
}
export const pct = (x: number, d = 2) => (Number.isFinite(x) ? (x * 100).toFixed(d) + '%' : '—')
export const int = (x: number) => Math.round(x).toLocaleString('ru-RU')
