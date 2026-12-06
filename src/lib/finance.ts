import { normCdf, normPdf } from './stats'

export type OptType = 'call' | 'put'
/** Формула Блэка–Шоулза и греки. */
export function blackScholes(S: number, K: number, r: number, sigma: number, T: number, type: OptType) {
  const sq = sigma * Math.sqrt(T)
  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / sq
  const d2 = d1 - sq
  const disc = Math.exp(-r * T)
  const price = type === 'call' ? S * normCdf(d1) - K * disc * normCdf(d2) : K * disc * normCdf(-d2) - S * normCdf(-d1)
  const delta = type === 'call' ? normCdf(d1) : normCdf(d1) - 1
  const gamma = normPdf(d1) / (S * sq)
  const vega = S * normPdf(d1) * Math.sqrt(T) // за 1.00 изменения σ
  const theta = type === 'call'
    ? -(S * normPdf(d1) * sigma) / (2 * Math.sqrt(T)) - r * K * disc * normCdf(d2)
    : -(S * normPdf(d1) * sigma) / (2 * Math.sqrt(T)) + r * K * disc * normCdf(-d2)
  return { price, delta, gamma, vega, theta, d1, d2 }
}
