// Форма итога GARCH на разных сроках: [степени свободы, ширина] распределения Стьюдента. Вывод вставлен в scripts/corrector.ts.
import { simulate, terminal, lgamma } from '../src/quant/engine.ts'
import { garchSd } from '../src/quant/corrector.ts'
const NU = [2.3, 2.6, 3, 3.5, 4, 5, 6, 8, 12, 30], out: any = {}
for (const H of [1, 5, 20, 24]) { out[H] = []; for (const nu0 of NU) { const al = H === 24 ? 0.1 : 0.07, be = H === 24 ? 0.88 : 0.91, v = 1e-4, g = { mu: 0, omega: v * (1 - al - be), alpha: al, beta: be, nu: nu0, n: 1000 }, all: number[] = []
  for (const m of [0.6, 1, 1.6]) { const r = Float64Array.from({ length: 400 }, (_, i) => (i % 2 ? 1 : -1) * Math.sqrt(v * m)); let q = v * m; for (let i = 0; i < 400; i++) q = g.omega + al * v * m + be * q; const sd = garchSd(q, g, H); for (const x of terminal(simulate({ model: 'garch', r, H, N: 20000, seed: 9, volWin: 20, garch: g }), H)) all.push(x / sd) }
  let best = [0, 0, -1e9]; const k0 = (nu: number) => lgamma((nu + 1) / 2) - lgamma(nu / 2) - 0.5 * Math.log(Math.PI * (nu - 2)), ev = (nu: number, c: number) => { const k = k0(nu) - Math.log(c); let s = 0; for (const x of all) s += k - ((nu + 1) / 2) * Math.log(1 + (x / c) ** 2 / (nu - 2)); return s / all.length }
  for (let nu = 2.15; nu < 45; nu *= 1.09) for (let c = 0.5; c < 1.6; c += 0.05) { const s = ev(nu, c); if (s > best[2]) best = [nu, c, s] }
  for (let nu = best[0] / 1.08; nu < best[0] * 1.08; nu *= 1.015) for (let c = best[1] - 0.05; c < best[1] + 0.05; c += 0.01) if (nu > 2.05) { const s = ev(nu, c); if (s > best[2]) best = [nu, c, s] }
  out[H].push([+best[0].toFixed(2), +best[1].toFixed(2)]) } console.log(H, JSON.stringify(out[H])) }
