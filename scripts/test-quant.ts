// Проверка математики прогноза.  Запуск: npm test
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fitGarch, logReturns, race, simulate, summarize, touch, cells, raster, terminal } from '../src/quant/engine.ts'
import { blockCi, money, ncdf, holm } from '../src/quant/score.ts'
import { makeRng } from '../src/lib/rng.ts'
import { gaps, parse } from '../src/quant/journal.ts'
const g0 = makeRng(1), noise = (n: number, s: number) => Float64Array.from({ length: n }, () => s * g0.normal())

test('случайное блуждание совпадает с точной формулой', () => {
  const r = noise(96, 0.001), p = simulate({ model: 'rw', r, H: 24, N: 40000, seed: 3, volWin: 12 }), s = summarize(p, 24)
  let v = 0; for (let i = 84; i < 96; i++) v += r[i] ** 2 / 12
  const sd = Math.sqrt(v * 24)
  assert.ok(Math.abs(s.pUp - 0.5) < 0.01); assert.ok(Math.abs(s.q[6] / (1.95996 * sd) - 1) < 0.03); assert.ok(Math.abs(s.q[4] / (0.67449 * sd) - 1) < 0.03)
  // касание уровня: принцип отражения даёт верхнюю границу, дискретный шаг её недобирает
  const exact = 2 * (1 - ncdf(1)), got = touch(p, 24, sd) / 40000
  assert.ok(got < exact && got > exact * 0.75, `${got} ${exact}`)
  // с поправкой на касания внутри шага ответ совпадает с непрерывной формулой
  const br = touch(p, 24, sd, new Array(24).fill(Math.sqrt(v))) / 40000
  assert.ok(Math.abs(br - exact) < 0.01, `${br} ${exact}`)
})
test('вероятности складываются в 1', () => {
  const r = noise(1000, 0.002), g = fitGarch(r)
  for (const model of ['rw', 'garch', 'boot'] as const) {
    const p = simulate({ model, r, H: 24, N: 4000, seed: 2, volWin: 12, garch: g }), x = race(p, 24, 1, 0.005, 0.008, 0.001), s = summarize(p, 24)
    assert.ok(Math.abs(x.stop + x.take + x.none - 1) < 1e-9); assert.ok(s.up + terminal(p, 24).filter((v) => v <= 0).length === 4000)
    const c = cells(p, 24, 24, 20, -1, 1); for (let k = 0; k < 24; k++) { let q = 0; for (let y = 0; y < 20; y++) q += c[y * 24 + k]; assert.ok(Math.abs(q - 1) < 1e-4) }
    const d = raster(p, 24, 50, 40, -1, 1); let q = 0; for (let y = 0; y < 40; y++) q += d[y * 50 + 49]; assert.ok(Math.abs(q - 4000) < 1)
  }
})
test('GARCH восстанавливает заданные параметры', () => {
  const g = { mu: 0, omega: 1e-6 * 0.05, alpha: 0.1, beta: 0.85, nu: 6, n: 0 }, r = new Float64Array(20000), p = simulate({ model: 'garch', r: new Float64Array(10).fill(0.001), H: 20000, N: 1, seed: 9, volWin: 12, garch: g })
  for (let i = 0; i < 20000; i++) r[i] = p[i] - (i ? p[i - 1] : 0)
  const f = fitGarch(r)
  assert.ok(Math.abs(f.alpha - 0.1) < 0.025 && Math.abs(f.beta - 0.85) < 0.04 && Math.abs(f.nu - 6) < 1.2, JSON.stringify(f))
})
test('на чистом шуме преимущества нет', () => {
  const r = noise(4000, 0.01), side = Array.from(r, (_, i) => (i && r[i - 1] > 0 ? 1 : -1)), m = Array.from(r, (x, i) => side[i] * x)
  const c = blockCi(m); assert.ok(c.lo < 0 && c.hi > 0, JSON.stringify(c)); assert.ok(money(side, r, 0.001).sum < money(side, r, 0).sum)
})
test('один seed даёт один результат', () => { const r = noise(200, 0.01), a = { model: 'boot' as const, r, H: 5, N: 100, seed: 4, volWin: 20 }; assert.deepEqual(simulate(a), simulate(a)) })
test('поправка Холма не уменьшает p', () => { const p = [0.01, 0.04, 0.03]; holm(p).forEach((v, i) => assert.ok(v >= p[i])); assert.equal(holm(p)[0], 0.03) })
test('лог-доходности', () => assert.ok(Math.abs(logReturns([100, 110])[0] - Math.log(1.1)) < 1e-12))
test('журнал: пропущенные сроки видны, опоздание до получаса не пропуск', () => {
  const f = (t0: number) => JSON.stringify({ k: 'f', id: 'btc-24-' + t0 + '-garch-1', a: 'btc', H: 24, m: 'garch-1', at: '', t0, s0: 1, p: 0.5, q: [], src: 'Binance' })
  const b = parse([f(0), f(7500), f(7500 + 4 * 7200), JSON.stringify({ k: 'x', a: 'btc', H: 24, at: '', why: 'нет ответа' })].join('\n'))
  assert.deepEqual(gaps(b, 'btc', 24, 300), { miss: 3, last: 36300, errors: 1 })
})
