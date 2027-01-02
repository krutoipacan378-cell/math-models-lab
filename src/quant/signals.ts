/**
 * Десять сигналов. Правила записаны до прогона и больше не менялись.
 * Сигнал виден на ЗАКРЫТОЙ свече i, вход по открытию i+1, выход по закрытию через hold свечей.
 * Каждая функция возвращает для каждой свечи −1, 0 или 1, глядя только на свечи до i включительно.
 */
export type Bars = { o: ArrayLike<number>; h: ArrayLike<number>; l: ArrayLike<number>; c: ArrayLike<number>; v: ArrayLike<number>; n: number }
export type Params = Record<string, number>
export type Signal = { id: string; name: string; rule: string; grid: Record<string, number[]>; vol?: boolean; f: (b: Bars, p: Params) => Int8Array }

const sma = (x: ArrayLike<number>, n: number, N: number) => { const o = new Float64Array(N).fill(NaN); let s = 0; for (let i = 0; i < N; i++) { s += x[i]; if (i >= n) s -= x[i - n]; if (i >= n - 1) o[i] = s / n } return o }
const ema = (x: ArrayLike<number>, n: number, N: number) => { const o = new Float64Array(N), k = 2 / (n + 1); let e = x[0]; for (let i = 0; i < N; i++) { e += k * (x[i] - e); o[i] = e } return o }
const sd = (x: ArrayLike<number>, n: number, N: number) => { const o = new Float64Array(N).fill(NaN); let s = 0, q = 0; const b = x[0]; for (let i = 0; i < N; i++) { const a = x[i] - b; s += a; q += a * a; if (i >= n) { const d = x[i - n] - b; s -= d; q -= d * d } if (i >= n - 1) o[i] = Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) } return o }
/** Крайние значения n предыдущих свечей, без текущей. */
function prior(x: ArrayLike<number>, n: number, N: number, sign: 1 | -1) { const o = new Float64Array(N).fill(NaN), q: number[] = []; let a = 0; for (let i = 0; i < N; i++) { if (i >= n) { while (a < q.length && q[a] < i - n) a++; o[i] = x[q[a]] } while (q.length > a && sign * x[q[q.length - 1]] <= sign * x[i]) q.pop(); q.push(i); if (a > 5000) { q.splice(0, a); a = 0 } } return o }
/** Подтверждённые развороты: вершина j видна только через w свечей после неё. */
function pivots(b: Bars, w: number) { const hi = new Uint8Array(b.n), lo = new Uint8Array(b.n); for (let j = w; j < b.n - w; j++) { let H = 1, L = 1; for (let k = j - w; k <= j + w; k++) { if (b.h[k] > b.h[j]) H = 0; if (b.l[k] < b.l[j]) L = 0 } hi[j] = H; lo[j] = L } return { hi, lo } }
const trend = (c: ArrayLike<number>, i: number, n = 10) => (i >= n ? Math.sign(c[i] - c[i - n]) : 0)

export const SIGNALS: Signal[] = [
  { id: 'hs', name: 'Голова и плечи', rule: 'Три вершины подряд, средняя выше крайних, крайние различаются не больше допуска. Шорт, когда закрытие уходит ниже впадин между ними. Перевёрнутая фигура: лонг.', grid: { w: [3, 5], tol: [0.01, 0.03] },
    f: (b, { w, tol }) => { const s = new Int8Array(b.n), { hi, lo } = pivots(b, w), H: number[] = [], L: number[] = []; let a = NaN, z = NaN, ta = 0, tz = 0
      for (let i = w; i < b.n; i++) { const j = i - w
        if (hi[j]) { H.push(j); const [x, y, q] = H.slice(-3); if (H.length > 2 && b.h[y] > b.h[x] && b.h[y] > b.h[q] && Math.abs(b.h[x] / b.h[q] - 1) < tol) { let m = Infinity; for (let k = x; k <= q; k++) m = Math.min(m, b.l[k]); a = m; ta = i } }
        if (lo[j]) { L.push(j); const [x, y, q] = L.slice(-3); if (L.length > 2 && b.l[y] < b.l[x] && b.l[y] < b.l[q] && Math.abs(b.l[x] / b.l[q] - 1) < tol) { let m = -Infinity; for (let k = x; k <= q; k++) m = Math.max(m, b.h[k]); z = m; tz = i } }
        if (a === a && i - ta < 20 * w && b.c[i] < a) { s[i] = -1; a = NaN } else if (z === z && i - tz < 20 * w && b.c[i] > z) { s[i] = 1; z = NaN } } return s } },
  { id: 'bb', name: 'Полосы Боллинджера', rule: 'Закрытие ниже нижней полосы: лонг. Выше верхней: шорт.', grid: { n: [20, 50], k: [2, 2.5] }, f: (b, { n, k }) => { const m = sma(b.c, n, b.n), d = sd(b.c, n, b.n); return Int8Array.from({ length: b.n }, (_, i) => (b.c[i] < m[i] - k * d[i] ? 1 : b.c[i] > m[i] + k * d[i] ? -1 : 0)) } },
  { id: 'rsi', name: 'RSI', rule: 'RSI пересекает нижний порог вверх: лонг. Верхний порог вниз: шорт.', grid: { n: [7, 14], lo: [20, 30] },
    f: (b, { n, lo }) => { const s = new Int8Array(b.n); let u = 0, d = 0, p = 50; for (let i = 1; i < b.n; i++) { const x = b.c[i] - b.c[i - 1]; u += (Math.max(x, 0) - u) / n; d += (Math.max(-x, 0) - d) / n; const r = u + d ? (100 * u) / (u + d) : 50; if (i > 5 * n) s[i] = p < lo && r >= lo ? 1 : p > 100 - lo && r <= 100 - lo ? -1 : 0; p = r } return s } },
  { id: 'sma', name: 'Пересечение средних', rule: 'Быстрая средняя пересекает медленную снизу вверх: лонг. Сверху вниз: шорт.', grid: { a: [10, 20], k: [2.5, 5] }, f: (b, { a, k }) => { const x = sma(b.c, a, b.n), y = sma(b.c, a * k, b.n); return Int8Array.from({ length: b.n }, (_, i) => (i && y[i - 1] === y[i - 1] ? (x[i] > y[i] && x[i - 1] <= y[i - 1] ? 1 : x[i] < y[i] && x[i - 1] >= y[i - 1] ? -1 : 0) : 0)) } },
  { id: 'macd', name: 'MACD', rule: 'Линия MACD пересекает сигнальную снизу вверх: лонг. Сверху вниз: шорт.', grid: { a: [8, 12], s: [6, 9] }, f: (b, { a, s: q }) => { const x = ema(b.c, a, b.n), y = ema(b.c, a * 2 + 2, b.n), m = x.map((v, i) => v - y[i]), g = ema(m, q, b.n); return Int8Array.from({ length: b.n }, (_, i) => (i > 60 ? (m[i] > g[i] && m[i - 1] <= g[i - 1] ? 1 : m[i] < g[i] && m[i - 1] >= g[i - 1] ? -1 : 0) : 0)) } },
  { id: 'break', name: 'Пробой уровня', rule: 'Закрытие выше максимума прошлых свечей: лонг. Ниже минимума: шорт.', grid: { n: [20, 50, 100, 200] }, f: (b, { n }) => { const u = prior(b.h, n, b.n, 1), d = prior(b.l, n, b.n, -1); return Int8Array.from({ length: b.n }, (_, i) => (b.c[i] > u[i] ? 1 : b.c[i] < d[i] ? -1 : 0)) } },
  { id: 'engulf', name: 'Поглощение', rule: 'Тело свечи перекрывает тело предыдущей, противоположной, после движения в обратную сторону.', grid: { k: [1, 1.5], t: [5, 10] }, f: (b, { k, t }) => Int8Array.from({ length: b.n }, (_, i) => { if (i < 11) return 0; const x = b.c[i] - b.o[i], y = b.c[i - 1] - b.o[i - 1], d = Math.sign(x); return d && d === -Math.sign(y) && Math.abs(x) > k * Math.abs(y) && d * (b.c[i] - b.o[i - 1]) >= 0 && trend(b.c, i - 1, t) === -d ? d : 0 }) },
  { id: 'hammer', name: 'Молот', rule: 'Длинная нижняя тень после падения: лонг. Длинная верхняя после роста: шорт.', grid: { k: [2, 3], t: [5, 10] }, f: (b, { k, t }) => Int8Array.from({ length: b.n }, (_, i) => { const y = Math.abs(b.c[i] - b.o[i]), hi = b.h[i] - Math.max(b.c[i], b.o[i]), lo = Math.min(b.c[i], b.o[i]) - b.l[i], z = b.h[i] - b.l[i]; if (!(z > 0) || y < 0.05 * z) return 0; return lo > k * y && hi < y && trend(b.c, i, t) < 0 ? 1 : hi > k * y && lo < y && trend(b.c, i, t) > 0 ? -1 : 0 }) },
  { id: 'double', name: 'Двойное дно', rule: 'Два соседних минимума на одном уровне, затем закрытие выше вершины между ними: лонг. Двойная вершина: шорт.', grid: { w: [3, 5], tol: [0.003, 0.01] },
    f: (b, { w, tol }) => { const s = new Int8Array(b.n), { hi, lo } = pivots(b, w); let pl = -1, ph = -1, a = NaN, z = NaN, ta = 0, tz = 0
      for (let i = w; i < b.n; i++) { const j = i - w
        if (lo[j]) { if (pl >= 0 && Math.abs(b.l[j] / b.l[pl] - 1) < tol) { let m = -Infinity; for (let k = pl; k <= j; k++) m = Math.max(m, b.h[k]); a = m; ta = i } pl = j }
        if (hi[j]) { if (ph >= 0 && Math.abs(b.h[j] / b.h[ph] - 1) < tol) { let m = Infinity; for (let k = ph; k <= j; k++) m = Math.min(m, b.l[k]); z = m; tz = i } ph = j }
        if (a === a && i - ta < 20 * w && b.c[i] > a) { s[i] = 1; a = NaN } else if (z === z && i - tz < 20 * w && b.c[i] < z) { s[i] = -1; z = NaN } } return s } },
  { id: 'volume', name: 'Всплеск объёма', rule: 'Объём в несколько раз выше среднего. Сделка в сторону этой свечи.', grid: { n: [20, 50], k: [2, 4] }, vol: true, f: (b, { n, k }) => { const m = sma(b.v, n, b.n); return Int8Array.from({ length: b.n }, (_, i) => (i && m[i - 1] > 0 && b.v[i] > k * m[i - 1] ? Math.sign(b.c[i] - b.o[i]) : 0)) } },
]
/** Сколько свечей держать сделку: монеты (5 минут) и дневные активы. По 6 на сигнал, всего 10 × 4 × 6 = 240 вариантов. */
export const HOLD = { crypto: [3, 6, 12, 24, 48, 96], daily: [1, 2, 5, 10, 15, 20] }
export const combos = (g: Record<string, number[]>): Params[] => Object.entries(g).reduce<Params[]>((a, [k, v]) => a.flatMap((p) => v.map((x) => ({ ...p, [k]: x }))), [{}])
/** Сделки по сигналу: вход на открытии следующей свечи, новые сигналы до выхода пропускаются. */
export function trades(b: Bars, s: Int8Array, hold: number, ok?: (i: number) => boolean) { const at: number[] = [], side: number[] = [], r: number[] = []; for (let i = 0; i + hold < b.n; i++) { if (!s[i] || (ok && !ok(i))) continue; at.push(i); side.push(s[i]); r.push(b.c[i + hold] / b.o[i + 1] - 1); i += hold - 1 } return { at, side, r } }
