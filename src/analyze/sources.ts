/** Живые данные для экрана «Анализ»: всё запрашивается в момент нажатия кнопки. Ничего не подставляется: нет ответа → ошибка. */
import { REGISTRY, type RegistryAsset } from '../lib/assets'
import { NEWS_TARGETS, type NewsItem } from '../lib/news'
import { isRelevant, sourceWeight } from '../lib/newsScore'
import type { Series } from '../lib/marketData'
import type { Bars } from './signal'

const FAPI = 'https://fapi.binance.com'
/** Бессрочные контракты Binance для активов реестра, у которых тикер отличается от «тикер+USDT». null — контракта нет. */
const PERP: Record<string, string | null> = { gold: 'XAUUSDT', silver: 'XAGUSDT', brk: 'BRKBUSDT', spcx: 'SPCXUSDT', ton: 'GRAMUSDT', ust: null, ig: null }
const NEWS_Q: Record<string, string> = { ton: 'Toncoin OR "Gram token" Telegram', brk: 'Berkshire Hathaway', spy: 'S&P 500', ust: 'Treasury yields', ig: 'corporate bonds' }
const RU: Record<string, string> = { gold: 'золото', silver: 'серебро', btc: 'биткоин биткойн', eth: 'эфир эфириум', sol: 'солана', ton: 'тон gram', xrp: 'рипл', tsla: 'тесла', aapl: 'эпл', nvda: 'нвидиа' }

export type Target = { id: string; name: string; ticker: string; perp: string | null; crypto: boolean; reg?: RegistryAsset; alias: string }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const BASE_TARGETS: Target[] = REGISTRY.map((a) => {
  const perp = a.id in PERP ? PERP[a.id] : (a.binance ?? a.ticker.replace(/[^A-Z0-9]/g, '') + 'USDT')
  return { id: a.id, name: a.name, ticker: perp?.replace(/USDT$/, '') ?? a.ticker, perp, crypto: a.group === 'crypto', reg: a, alias: `${a.name} ${a.ticker} ${a.q} ${RU[a.id] ?? ''}`.toLowerCase() }
})

export async function getJson<T>(url: string, ms = 15000): Promise<T> {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), cache: 'no-store' })
  if (!r.ok) throw new Error(`${new URL(url, location.href).hostname}: код ${r.status}`)
  return (await r.json()) as T
}

/** Все торгуемые сейчас контракты Binance к USDT: монеты и акции. */
let listP: Promise<Target[]> | null = null
export const loadTargets = () => (listP ??= getJson<{ symbols: { symbol: string; status: string; quoteAsset: string; baseAsset: string; contractType: string }[] }>(`${FAPI}/fapi/v1/exchangeInfo`)
  .then((d) => {
    const have = new Set(BASE_TARGETS.map((t) => t.perp))
    return d.symbols.filter((s) => s.status === 'TRADING' && s.quoteAsset === 'USDT' && /PERPETUAL/.test(s.contractType) && !have.has(s.symbol))
      .map((s): Target => ({ id: s.symbol, name: s.baseAsset, ticker: s.baseAsset, perp: s.symbol, crypto: !s.contractType.startsWith('TRADIFI'), alias: s.baseAsset.toLowerCase() }))
  }).catch((e) => { listP = null; throw e }))

export type Tf = '4h' | '1d'
export type Prices = { bars: Bars; source: string; live: boolean; price: number; time: number }
const toBars = (r: unknown[][]): Bars => { const n = (i: number) => r.map((x) => Number(x[i])); return { t: n(0), o: n(1), h: n(2), l: n(3), c: n(4), v: n(7) } }

/** Полное имя монеты по тикеру (для поиска новостей). */
export async function coinName(ticker: string) {
  const s = ticker.replace(/^1(0+|M)(?=[A-Z])/, '')
  try {
    const d = await getJson<{ coins: { name: string; symbol: string; market_cap_rank: number | null }[] }>(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(s)}`, 8000)
    return d.coins.filter((c) => c.symbol.toUpperCase() === s).sort((a, b) => (a.market_cap_rank ?? 1e9) - (b.market_cap_rank ?? 1e9))[0]?.name ?? s
  } catch { return s }
}

async function fileBars(t: Target): Promise<{ bars: Bars; source: string } | null> {
  if (!t.reg) return null
  try {
    const s = await getJson<Series>(`${import.meta.env.BASE_URL}data/prices/${t.reg.id}.json`)
    if (s.closeOnly) return null
    return { bars: { t: s.t.map((d) => Date.parse(d + 'T00:00:00Z')), o: s.o, h: s.h, l: s.l, c: s.c, v: s.v }, source: s.source }
  } catch { return null }
}

/** Свечи + текущая цена. Живой источник — Binance; дневная история акций при нехватке берётся из файла Yahoo с сайта. */
export async function loadPrices(t: Target, tf: Tf, pages = 1): Promise<Prices> {
  let live: Bars | null = null, src = '', err = ''
  const tries: [string, string][] = t.perp ? [[`${FAPI}/fapi/v1/klines?symbol=${t.perp}`, 'Binance Futures']] : []
  if (t.reg?.binance) tries.push([`https://api.binance.com/api/v3/klines?symbol=${t.reg.binance}`, 'Binance (спот)'])
  for (const [u, s] of tries) {
    try {
      const lim = s === 'Binance Futures' ? 1500 : 1000, url = `${u}&interval=${tf}&limit=${lim}`
      const rows = await getJson<unknown[][]>(url)
      if (pages > 1 && rows.length === lim) {
        // более старая история — страницами назад; сбой старой страницы не мешает: берём непрерывный хвост
        const first = Number(rows[0][0]), step = (tf === '4h' ? 4 : 24) * 3600000
        const old = await Promise.all(Array.from({ length: pages - 1 }, (_, k) => getJson<unknown[][]>(`${url}&startTime=${first - (k + 1) * lim * step}&endTime=${first - k * lim * step - 1}`).catch(() => [] as unknown[][])))
        for (const o of old) { if (!o.length) break; rows.unshift(...o); if (o.length < lim) break }
      }
      const b = toBars(rows)
      const n = b.t.length
      if (n < 2 || Date.now() - b.t[n - 1] > 3 * 86400000 || b.v[n - 1] + b.v[n - 2] === 0) throw new Error(s + ': торгов сейчас нет')
      live = b; src = `${s} · ${t.perp ?? t.reg?.binance}`; break
    } catch (e) { err = (e as Error).message }
  }
  const ready = (): Prices | null => (live && live.c.length >= 260 ? { bars: live, source: src, live: true, price: live.c[live.c.length - 1], time: Date.now() } : null)
  // (кроме сырья: в файле фьючерс COMEX, его цена отличается от спотового контракта)
  // для дневного срока по акциям файл Yahoo длиннее (≈10 лет), чем история контракта на бирже
  if (tf === '1d' && !((t.crypto || t.reg?.group === 'commodity') && ready())) {
    const f = await fileBars(t)
    if (f && f.bars.c.length >= 260) {
      const b = f.bars, n = b.t.length
      if (!live) return { bars: b, source: f.source + ' (последнее закрытие)', live: false, price: b.c[n - 1], time: b.t[n - 1] }
      // к истории добавляем сегодняшнюю живую свечу биржи
      const j = live.c.length - 1
      if (Math.abs(live.c[j] / b.c[n - 1] - 1) < 0.2) {
        const at = b.t[n - 1] >= live.t[j] ? n - 1 : n
        for (const k of ['t', 'o', 'h', 'l', 'c', 'v'] as const) b[k] = [...b[k].slice(0, at), k === 'v' ? (b.v[at] ?? 0) : live[k][j]]
        return { bars: b, source: `${src} + история ${f.source}`, live: true, price: live.c[j], time: Date.now() }
      }
    }
  }
  const r = ready()
  if (r) return r
  if (live) throw new Error(`Мало истории: ${live.c.length} свечей, для расчёта нужно 260.${tf === '1d' ? ' Можно включить «Прежнее» правило, срок «Дни».' : ''}`)
  throw new Error(err ? `Источник цен недоступен (${err})` : 'Живой цены для этого актива нет — выбери срок «Недели».')
}
export async function livePrice(t: Target) {
  const d = await getJson<{ price: string; time: number }>(`${FAPI}/fapi/v1/ticker/price?symbol=${t.perp}`, 8000)
  return { price: Number(d.price), time: d.time }
}
export async function loadFunding(t: Target) {
  const d = await getJson<{ lastFundingRate: string }>(`${FAPI}/fapi/v1/premiumIndex?symbol=${t.perp}`, 8000)
  return Number(d.lastFundingRate)
}

/* ---------- новости ---------- */
type Rss = { status: string; message?: string; items?: { title: string; pubDate: string; link: string }[] }
export const newsQuery = (t: Target, name: string) => {
  const q = t.reg ? NEWS_Q[t.reg.id] ?? t.reg.q : /\s/.test(name) ? `"${name}"` : name
  return /stock|price|crypto|yields|bonds|500|Nasdaq|Telegram/i.test(q) ? q : `${q} ${t.crypto ? 'crypto' : 'stock'}`
}
export const newsKw = (t: Target, name: string) => {
  const base = t.reg && NEWS_TARGETS.find((x) => x.asset === t.reg!.id)?.kw
  if (base) return base
  const w = [t.ticker.replace(/^1(0+|M)(?=[A-Z])/, ''), name, ...(t.reg ? [t.reg.q.split(' ')[0], t.reg.name.split(/[ (]/)[0]] : [])].filter((x) => x.length > 1)
  return new RegExp(`\\b(${[...new Set(w)].map(esc).join('|')})\\b`, 'i')
}
const item = (title: string, source: string, url: string, time: number): NewsItem => {
  const tail = ` - ${source}`
  return { asset: '', title: source && title.endsWith(tail) ? title.slice(0, -tail.length) : title, source: source || 'Google News', url, time, via: 'live' }
}
/**
 * Поиск Google Новостей. Напрямую браузеру Google не отвечает (нет CORS), поэтому ленту передаёт посредник:
 * Jina Reader (до 100 новостей), а если он молчит — rss2json (10 новостей, жёсткий лимит на новые запросы).
 */
async function google(q: string): Promise<NewsItem[]> {
  const rss = `https://news.google.com/rss/search?q=${encodeURIComponent(q + ' when:4d')}&hl=en-US&gl=US&ceid=US:en`
  const clean = (a: NewsItem[]) => a.filter((x) => x.title && Number.isFinite(x.time) && /^https?:/.test(x.url))
  try {
    const x = await fetch('https://r.jina.ai/' + rss, { headers: { 'X-Return-Format': 'html' }, signal: AbortSignal.timeout(15000) })
    if (!x.ok) throw new Error('код ' + x.status)
    const doc = new DOMParser().parseFromString(await x.text(), 'text/xml'), g = (e: Element, k: string) => e.getElementsByTagName(k)[0]?.textContent?.trim() ?? ''
    if (doc.querySelector('parsererror') || !doc.querySelector('channel')) throw new Error('неожиданный ответ')
    return clean([...doc.getElementsByTagName('item')].map((e) => item(g(e, 'title'), g(e, 'source'), g(e, 'link'), Date.parse(g(e, 'pubDate')))))
  } catch (e) { console.warn('[analyze] Jina Reader:', (e as Error).message, '→ rss2json') }
  const d = await getJson<Rss>('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(rss))
  if (d.status !== 'ok') throw new Error('rss2json: ' + (d.message ?? 'отказ'))
  return clean((d.items ?? []).map((x) => item(x.title, x.title.match(/ - ([^-]+(?:-[^-\s]+)*)$/)?.[1] ?? '', x.link, Date.parse(x.pubDate.replace(' ', 'T') + 'Z'))))
}
export type NewsLoad = { items: NewsItem[]; google: boolean; error: string }
export async function loadNews(t: Target, name: string): Promise<NewsLoad> {
  const q = newsQuery(t, name), kw = newsKw(t, name), got: NewsItem[] = []
  let ok = false, error = ''
  try { got.push(...(await google(q))); ok = true } catch (e) { error = (e as Error).message }
  if (t.reg) {
    try {
      const j = await getJson<{ items: Record<string, { title: string; url: string; source: string; time: string }[]> }>(`${import.meta.env.BASE_URL}data/news.json`)
      for (const n of j.items[t.reg.id] ?? []) got.push({ asset: '', title: n.title, url: n.url, source: n.source, time: Date.parse(n.time), via: 'yahoo' })
    } catch { /* файла нет — остаётся Google */ }
  }
  const seen = new Set<string>(), from = Date.now() - 4 * 86400000
  const items = got.filter((n) => { const k = n.title.toLowerCase().replace(/\W+/g, '').slice(0, 60); return n.time > from && n.time < Date.now() + 3600000 && kw.test(n.title) && isRelevant(n.title, n.source) && !seen.has(k) && !!seen.add(k) })
    // из 40 самых свежих берём 16 от более весомых изданий и показываем по времени
    .sort((a, b) => b.time - a.time).slice(0, 40).sort((a, b) => sourceWeight(b.source) - sourceWeight(a.source)).slice(0, 16).sort((a, b) => b.time - a.time)
  return { items, google: ok, error }
}
