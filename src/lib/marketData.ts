/**
 * Реальные рыночные данные (без ключей API).
 *  • Акции, индексы, сырьё, облигации — статические JSON в public/data/ (их ежедневно обновляет
 *    GitHub Actions скриптом scripts/fetch_data.py через Yahoo Finance).
 *  • Крипта — напрямую с Binance (спот, дневные свечи) при открытии страницы; если Binance недоступен,
 *    берётся файл Yahoo Finance из public/data/.
 *  • Ставка финансирования и открытый интерес — Binance Futures; индекс страха и жадности — alternative.me;
 *    капитализация — CoinGecko (запасной вариант — файл public/data/crypto.json).
 * Ни одна функция здесь не подставляет синтетику: нет данных → null / ошибка, интерфейс показывает «нет данных».
 */
import { useEffect, useState } from 'react'
import { assetById, type RegistryAsset } from './assets'

export type Series = {
  id: string; symbol: string; source: string; updated: string; last: string
  t: string[]; o: number[]; h: number[]; l: number[]; c: number[]; v: number[]
  closeOnly?: boolean; adjusted?: boolean; live?: boolean
  /** дивиденды на акцию: [дата экс-дивиденда, сумма] (с поправкой на сплиты) */
  div?: [string, number][]
}
const BASE = import.meta.env.BASE_URL
const cache = new Map<string, Promise<Series | null>>()

async function getJson<T>(url: string, timeout = 15000): Promise<T> {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout)
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: 'no-cache' }) // всегда сверять с сервером: данные обновляются каждый день
    if (!r.ok) throw new Error(`${r.status} ${url.split('?')[0]}`)
    return (await r.json()) as T
  } finally { clearTimeout(tm) }
}
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Дневные свечи Binance за ~10 лет постранично (по 1000). */
async function binanceDaily(pair: string): Promise<Series> {
  const rows: unknown[][] = []
  let start = Date.UTC(new Date().getUTCFullYear() - 10, 0, 1)
  for (let k = 0; k < 6; k++) {
    const part = await getJson<unknown[][]>(`https://api.binance.com/api/v3/klines?symbol=${pair}&interval=1d&limit=1000&startTime=${start}`)
    rows.push(...part)
    if (part.length < 1000) break
    start = Number(part[part.length - 1][0]) + 86400000
  }
  if (rows.length < 30) throw new Error('Binance: мало данных по ' + pair)
  const lastOpen = Number(rows[rows.length - 1][0])
  const fresh = Date.now() - lastOpen < 3 * 86400000
  if (!fresh) throw new Error('Binance: торги ' + pair + ' остановлены')
  const n = (i: number) => rows.map((r) => Number(r[i]))
  return {
    id: '', symbol: pair, source: 'Binance (спот, UTC-свечи)', updated: new Date().toISOString(), last: day(lastOpen), live: true,
    t: rows.map((r) => day(Number(r[0]))), o: n(1), h: n(2), l: n(3), c: n(4), v: n(7), // v — объём в USDT
  }
}

/** Загрузить историю актива. null — данных нет (например, частная компания). */
export function loadSeries(id: string): Promise<Series | null> {
  if (!cache.has(id)) {
    const a = assetById(id)
    const p = (async () => {
      if (!a) return null
      if (a.binance) {
        try { return { ...(await binanceDaily(a.binance)), id } } catch (e) { console.warn('[marketData]', (e as Error).message, '→ файл Yahoo') }
      }
      try { return await getJson<Series>(`${BASE}data/prices/${id}.json`) } catch { return null }
    })()
    cache.set(id, p)
    p.then((s) => { if (!s) cache.delete(id) })
  }
  return cache.get(id)!
}

export type Loaded<T> = { data: T | null; loading: boolean; error: string }
function useAsync<T>(fn: () => Promise<T | null>, deps: unknown[]): Loaded<T> {
  const key = JSON.stringify(deps)
  const [st, setSt] = useState<Loaded<T> & { key: string }>({ data: null, loading: true, error: '', key })
  useEffect(() => {
    let alive = true
    setSt((s) => ({ ...s, loading: true, error: '' }))
    fn().then((data) => alive && setSt({ data, loading: false, error: data ? '' : 'нет данных', key }), (e) => alive && setSt({ data: null, loading: false, error: (e as Error).message, key }))
    return () => { alive = false }
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  // данные от прошлых аргументов (например, старый портфель) не отдаём: пока грузятся новые — «загрузка»
  if (st.key !== key) return { data: null, loading: true, error: '' }
  return st
}
export const useSeries = (id: string | null) => useAsync(() => (id ? loadSeries(id) : Promise.resolve(null)), [id])
/** Несколько серий сразу (сравнение, портфель). */
export const useSeriesMany = (ids: string[]) => useAsync(async () => {
  const all = await Promise.all(ids.map((i) => loadSeries(i)))
  return Object.fromEntries(ids.map((i, k) => [i, all[k]])) as Record<string, Series | null>
}, [ids.join(',')])

/* ---------- фундаментал (акции) ---------- */
export type Fundamentals = {
  shortName?: string; sector?: string; industry?: string; currency?: string; marketCap?: number; currentPrice?: number
  trailingPE?: number; forwardPE?: number; trailingPegRatio?: number; pegRatio?: number; priceToSalesTrailing12Months?: number; priceToBook?: number
  enterpriseToEbitda?: number; revenueGrowth?: number; earningsGrowth?: number; grossMargins?: number; operatingMargins?: number; profitMargins?: number
  freeCashflow?: number; totalRevenue?: number; debtToEquity?: number; returnOnEquity?: number; dividendYieldPct?: number; payoutRatio?: number; beta?: number
  fiftyTwoWeekHigh?: number; fiftyTwoWeekLow?: number; recommendationKey?: string; recommendationMean?: number; numberOfAnalystOpinions?: number
  targetLowPrice?: number; targetMeanPrice?: number; targetMedianPrice?: number; targetHighPrice?: number
  earningsDate?: string; exDividendDate?: string
  recCounts?: { strongBuy: number; buy: number; hold: number; sell: number; strongSell: number }
  actions?: { date: string; firm: string; to: string; from: string; action: string; pt?: number; ptPrev?: number }[]
  shortPercentOfFloat?: number; shortRatio?: number; sharesShort?: number; sharesShortPriorMonth?: number; heldPercentInsiders?: number; heldPercentInstitutions?: number
  trailingEps?: number; forwardEps?: number; currentRatio?: number; quickRatio?: number; returnOnAssets?: number
  quarters?: { date: string[]; revenue: (number | null)[]; netIncome: (number | null)[]; grossProfit: (number | null)[]; operatingIncome: (number | null)[] }
  earningsHist?: { date: string; amc: boolean; est?: number | null; act?: number | null; surprise?: number | null }[]
  epsEst?: Record<string, Estimate>; revEst?: Record<string, Estimate>
  insiders?: { date: string | null; insider: string; pos: string; kind: 'sale' | 'buy' | 'other'; shares?: number | null; value?: number | null; text: string }[]
  source: string; updated: string
}
export type Estimate = { avg?: number | null; low?: number | null; high?: number | null; numberOfAnalysts?: number | null; growth?: number | null; yearAgoEps?: number | null; yearAgoRevenue?: number | null }
let fundP: Promise<Record<string, Fundamentals>> | null = null
export const loadFundamentals = () => (fundP ??= getJson<Record<string, Fundamentals>>(`${BASE}data/fundamentals.json`).catch(() => ({} as Record<string, Fundamentals>)))
export const useFundamentals = () => useAsync(loadFundamentals, [])

export type Meta = { updated: string; source: string; assets: Record<string, { status: string; last?: string; symbol?: string; source?: string; reason?: string; error?: string }> }
let metaP: Promise<Meta | null> | null = null
export const loadMeta = () => (metaP ??= getJson<Meta>(`${BASE}data/meta.json`).catch(() => null))
export const useMeta = () => useAsync(loadMeta, [])

/* ---------- крипто-показатели ---------- */
export type CryptoExtras = {
  funding?: { rate: number; next: number; mark: number; source: string; time: string }
  oi?: { now: number; usd: number; hist: { t: string; usd: number }[]; source: string; time: string }
  fng?: { now: number; label: string; hist: { t: string; v: number }[]; source: string; time: string }
  market?: { mcap: number; vol24: number; rank: number; source: string; time: string }
}
const CG_ID: Record<string, string> = { btc: 'bitcoin', eth: 'ethereum', sol: 'solana', ton: 'the-open-network', xrp: 'ripple' }
type CryptoFile = { updated: string; fng?: { source: string; data: { t: string; v: number; label: string }[] }; markets?: { source: string; data: Record<string, { mcap: number; vol24: number; rank: number }> } }
let cryptoFileP: Promise<CryptoFile | null> | null = null
const cryptoFile = () => (cryptoFileP ??= getJson<CryptoFile>(`${BASE}data/crypto.json`).catch(() => null))

export async function loadCryptoExtras(a: RegistryAsset): Promise<CryptoExtras> {
  const out: CryptoExtras = {}, now = new Date().toISOString()
  const pair = a.binance
  const jobs: Promise<void>[] = []
  if (pair) {
    jobs.push(getJson<{ lastFundingRate: string; nextFundingTime: number; markPrice: string }>(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${pair}`)
      .then((d) => { out.funding = { rate: Number(d.lastFundingRate), next: d.nextFundingTime, mark: Number(d.markPrice), source: 'Binance Futures (USDT-M perpetual)', time: now } }).catch(() => {}))
    jobs.push(Promise.all([
      getJson<{ openInterest: string }>(`https://fapi.binance.com/fapi/v1/openInterest?symbol=${pair}`),
      getJson<{ timestamp: number; sumOpenInterestValue: string }[]>(`https://fapi.binance.com/futures/data/openInterestHist?symbol=${pair}&period=1d&limit=30`),
      getJson<{ markPrice: string }>(`https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${pair}`),
    ]).then(([o, h, m]) => {
      const n = Number(o.openInterest)
      out.oi = { now: n, usd: n * Number(m.markPrice), hist: h.map((x) => ({ t: day(x.timestamp), usd: Number(x.sumOpenInterestValue) })), source: 'Binance Futures', time: now }
    }).catch(() => {}))
  }
  const file = cryptoFile()
  jobs.push(getJson<{ data: { value: string; value_classification: string; timestamp: string }[] }>('https://api.alternative.me/fng/?limit=365')
    .then((d) => ({ source: 'alternative.me', time: now, data: d.data.map((x) => ({ t: day(Number(x.timestamp) * 1000), v: Number(x.value), label: x.value_classification })) }))
    .catch(async () => { const f = await file; return f?.fng ? { source: f.fng.source + ' (файл)', time: f.updated, data: f.fng.data } : null })
    .then((f) => { if (f?.data.length) out.fng = { now: f.data[0].v, label: f.data[0].label, hist: f.data.slice().reverse(), source: f.source, time: f.time } }))
  const cg = CG_ID[a.id]
  if (cg) jobs.push(getJson<{ market_cap: number; total_volume: number; market_cap_rank: number }[]>(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${cg}`)
    .then((d) => ({ mcap: d[0].market_cap, vol24: d[0].total_volume, rank: d[0].market_cap_rank, source: 'CoinGecko', time: now }))
    .catch(async () => { const f = await file, m = f?.markets?.data[cg]; return m ? { ...m, source: 'CoinGecko (файл)', time: f!.updated } : undefined })
    .then((m) => { if (m) out.market = m }))
  await Promise.all(jobs)
  return out
}
export const useCryptoExtras = (a: RegistryAsset | undefined) => useAsync(() => (a && a.group === 'crypto' ? loadCryptoExtras(a) : Promise.resolve(null)), [a?.id])

/* ---------- форматирование источника ---------- */
const DATE_FMT = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }), dateCache = new Map<string, string>()
/** «7 дек. 2026 г.» — форматтер создаётся один раз, результаты кэшируются (вызывается тысячи раз в подписях графиков). */
export const fmtDate = (s: string) => {
  let r = dateCache.get(s)
  if (r === undefined) { const d = new Date(s.length === 10 ? s + 'T12:00:00Z' : s); r = isNaN(+d) ? s : DATE_FMT.format(d); if (dateCache.size < 20000) dateCache.set(s, r) }
  return r
}
export const srcLine = (s: Series) => `${s.source} · ${s.symbol} · данные на ${fmtDate(s.last)}`
