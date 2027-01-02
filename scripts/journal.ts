// Открытый журнал: прогноз записывается до исхода, строки только добавляются, задним числом ничего не пишется.
// Запуск: node scripts/journal.ts <папка>   (GitHub Actions каждые 30 минут, docs/workflows/journal.yml)
// По монетам новый прогноз появляется, когда закончился прошлый: примерно раз в 2 часа. Частый запуск нужен, потому что расписание GitHub опаздывает.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fix, stretch, type Net } from '../src/quant/corrector.ts'
import { CRYPTO, DAILY, fitGarch, logReturns, simulate, summarize } from '../src/quant/engine.ts'

const DIR = process.argv[2] ?? 'research/out/journal', ASSETS = JSON.parse(readFileSync('src/lib/assets.config.json', 'utf8')).assets as { id: string; yf: string | null; group: string; binance?: string }[]
const SUM = JSON.parse(readFileSync('public/data/quant/summary.json', 'utf8')).assets, NETS = JSON.parse(readFileSync('public/data/quant/ai.json', 'utf8')).nets as Record<string, Net[]>, VER = 'garch-1', VERAI = 'ai-1', N = 10000, H_DAY = 1
mkdirSync(DIR, { recursive: true })
type Bars = { t: number[]; c: number[]; src: string; ses?: [number, number] } // t: время закрытия, секунды
const get = async (u: string) => { const r = await fetch(u, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0' } }); if (!r.ok) throw new Error(`${new URL(u).hostname} ${r.status}`); return r.json() as Promise<any> }
const KR: Record<string, string> = { btc: 'XBTUSD', eth: 'ETHUSD', sol: 'SOLUSD', xrp: 'XRPUSD', ton: 'TONUSD' }, now = Date.now() / 1000
/** Только закрытые 5-минутки, пропуски без сделок заполняются прошлой ценой (не длиннее 30 минут). */
const clean = (x: [number, number][], src: string): Bars => { x = x.filter((b) => b[0] + 300 <= now).sort((a, b) => a[0] - b[0]); const t: number[] = [], c: number[] = []; for (const [o, p] of x) { while (t.length && o + 300 - t[t.length - 1] > 300) { if (o + 300 - t[t.length - 1] > 2100) { t.length = 0; c.length = 0; break } t.push(t[t.length - 1] + 300); c.push(c[c.length - 1]) } t.push(o + 300); c.push(p) } if (t.length < 110) throw new Error(src + ': мало свечей'); if (now - t[t.length - 1] > 1200) throw new Error(src + ': данные устарели'); return { t, c, src } }
async function crypto(id: string, sym?: string): Promise<Bars> {
  const tries: (() => Promise<Bars>)[] = []
  if (sym && id !== 'ton') for (const h of ['data-api.binance.vision', 'api.binance.com']) tries.push(async () => clean((await get(`https://${h}/api/v3/klines?symbol=${sym}&interval=5m&limit=1000`)).map((k: any[]) => [k[0] / 1000, +k[4]]), 'Binance'))
  tries.push(async () => clean((await get(`https://api.exchange.coinbase.com/products/${id.toUpperCase()}-USD/candles?granularity=300`)).map((k: number[]) => [k[0], k[4]]), 'Coinbase'), async () => { const r = (await get(`https://api.kraken.com/0/public/OHLC?pair=${KR[id]}&interval=5`)).result, k = Object.keys(r).find((x) => x !== 'last')!; return clean(r[k].map((b: any[]) => [b[0], +b[4]]), 'Kraken') })
  let err: unknown; for (const f of tries) try { return await f() } catch (e) { err = e; console.log(id, (e as Error).message) } throw err
}
async function daily(yf: string): Promise<Bars> {
  const r = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yf)}?range=5y&interval=1d&events=div%2Csplits`)).chart.result[0], a = r.indicators.adjclose?.[0].adjclose ?? r.indicators.quote[0].close, end = r.meta.currentTradingPeriod.regular.end, t: number[] = [], c: number[] = []
  // день закрыт, если с конца его торгов прошло 30 минут
  const today = new Date(r.meta.currentTradingPeriod.regular.start * 1000).toISOString().slice(0, 10)
  r.timestamp.forEach((s: number, i: number) => { const d = new Date(s * 1000).toISOString().slice(0, 10); if (!(a[i] > 0) || (d >= today && now < end + 1800)) return; const u = Date.parse(d) / 1000; if (t[t.length - 1] === u) c[c.length - 1] = a[i]; else { t.push(u); c.push(a[i]) } })
  return { t, c, src: 'Yahoo Finance', ses: [r.meta.currentTradingPeriod.regular.start, end] }
}
// всё, что уже записано
const files = readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort(), F = new Map<string, any>(), R = new Set<string>(), busy = new Map<string, number>() // busy: когда кончается последний прогноз актива
for (const f of files) for (const l of readFileSync(`${DIR}/${f}`, 'utf8').split('\n')) if (l.trim()) { const x = JSON.parse(l); if (x.k === 'f') { F.set(x.id, x); busy.set(x.a, Math.max(busy.get(x.a) ?? 0, x.t0 + x.H * 300)) } else if (x.k === 'r') R.add(x.id) }
const out: any[] = [], at = new Date().toISOString(), rd = (x: number, d = 6) => +x.toFixed(d), hash = (s: string) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7)
for (const a of ASSETS) {
  const cr = a.group === 'crypto', mode = cr ? CRYPTO : DAILY, H = cr ? CRYPTO.def : H_DAY; if (!cr && !a.yf) continue
  let b: Bars; try { b = cr ? await crypto(a.id, a.binance) : await daily(a.yf!) } catch (e) {
    const why = (e as Error).message; console.log(a.id, 'нет данных:', why)
    // источник не ответил, а прогноз был нужен: остаётся запись о пропуске, задним числом её никто не заполнит
    if (cr && now >= (busy.get(a.id) ?? 0)) out.push({ k: 'x', a: a.id, H, at, why: 'источник не ответил: ' + why })
    else if (!cr) out.push({ k: 'x', a: a.id, H, at, why: 'источник не ответил: ' + why })
    continue
  }
  // исходы: обе цены берём из одного ряда, поэтому дивиденды и смена источника не искажают результат
  for (const f of F.values()) if (f.a === a.id && !R.has(f.id)) {
    const i = b.t.indexOf(f.t0), j = i < 0 ? -1 : i + f.H
    if (i >= 0 && j < b.t.length) out.push({ k: 'r', id: f.id, t1: b.t[j], r: rd(Math.log(b.c[j] / b.c[i])), at, src: b.src })
    else if (i < 0 && b.t[0] > f.t0) out.push({ k: 'r', id: f.id, t1: 0, skip: 'цена конца срока недоступна', at, src: b.src })
  }
  if (b.c.length < mode.ctx + 1) { console.log(a.id, 'мало истории', b.c.length); continue }
  const n = b.c.length, t0 = b.t[n - 1], id = `${a.id}-${H}-${t0}-${VER}`; if (F.has(id)) continue
  if (cr && t0 < (busy.get(a.id) ?? 0)) continue // прошлый прогноз ещё не закончился: сроки не пересекаются
  if (!cr && now - t0 > 5 * 86400) continue // старый день: исход мог быть уже известен
  const r = logReturns(b.c).slice(-1000), g = cr && SUM[a.id]?.garch ? SUM[a.id].garch : fitGarch(r, !cr), p = simulate({ model: 'garch', r, H, N, seed: hash(id), volWin: mode.vol, garch: g, mu: g.mu }), s = summarize(p, H)
  // по дневным активам пишем, только пока следующая сессия не открылась. У фьючерсов перерыва почти нет: им даём 12 часов после полуночи UTC
  if (!cr) { const [s0, s1] = b.ses!, wd = new Date(now * 1000).getUTCDay(), late = s1 - s0 > 43200 ? now - t0 - 86400 > 43200 && wd !== 0 && wd !== 6 : now > s0 && now < s1 + 1800 && t0 < Math.floor(s0 / 86400) * 86400; if (late) { console.log(a.id, 'сессия уже идёт, прогноз не пишем'); continue } }
  out.push({ k: 'f', id, a: a.id, H, m: VER, at, t0, s0: +b.c[n - 1].toPrecision(8), p: rd(s.pUp, 4), q: s.q.map((x) => rd(x)), src: b.src })
  // рядом тот же прогноз с поправкой ИИ; если истории для поправки мало, строки нет
  const x = fix(NETS[H], r, t0 * 1000, g, H, mode.kind, a.group); if (x.seen) { const z = summarize(stretch(p, H, x.k, g.mu), H); out.push({ k: 'f', id: `${a.id}-${H}-${t0}-${VERAI}`, a: a.id, H, m: VERAI, at, t0, s0: +b.c[n - 1].toPrecision(8), p: rd(z.pUp, 4), q: z.q.map((v) => rd(v)), fix: rd(x.k, 3), src: b.src }) }
}
if (out.length) appendFileSync(`${DIR}/${at.slice(0, 7)}.jsonl`, out.map((x) => JSON.stringify(x)).join('\n') + '\n')
if (out.length || !existsSync(`${DIR}/index.json`)) writeFileSync(`${DIR}/index.json`, JSON.stringify({ files: readdirSync(DIR).filter((f) => f.endsWith('.jsonl')).sort(), updated: at }))
console.log('прогнозов', out.filter((x) => x.k === 'f').length, 'исходов', out.filter((x) => x.k === 'r').length, 'пропусков', out.filter((x) => x.k === 'x').length)
