/** Котировки для ленты и списка активов: одна лёгкая сводка по дневным активам и один запрос к Binance по монетам. */
import { useSyncExternalStore } from 'react'
import { REGISTRY } from '../lib/assets'

export type Quote = { price: number; ch: number; live: boolean }
let q: Record<string, Quote> = {}, timer = 0, daily = false
const subs = new Set<() => void>(), EVERY = 30000
const put = (x: Record<string, Quote>) => { q = { ...q, ...x }; subs.forEach((f) => f()) }
const get = async <T,>(u: string): Promise<T> => { const r = await fetch(u, { signal: AbortSignal.timeout(9000), cache: 'no-cache' }); if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<T> }
type T24 = { symbol: string; lastPrice: string; priceChangePercent: string }
const row = (t: T24): Quote => ({ price: +t.lastPrice, ch: +t.priceChangePercent / 100, live: true })

async function coins() {
  const list = REGISTRY.filter((a) => a.group === 'crypto' && a.binance && a.id !== 'ton'), u = 'ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(list.map((a) => a.binance)))
  const spot = async () => { for (const h of ['https://data-api.binance.vision/api/v3/', 'https://api.binance.com/api/v3/']) try { const r = await get<T24[]>(h + u), by = new Map(r.map((t) => [t.symbol, t])); put(Object.fromEntries(list.flatMap((a) => { const t = by.get(a.binance!); return t ? [[a.id, row(t)]] : [] }))); return } catch { /* следующий адрес */ } }
  // спот Toncoin на Binance закрыт: цена из бессрочного контракта, как во всём сайте
  await Promise.all([spot(), get<T24>('https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=GRAMUSDT').then((t) => put({ ton: row(t) }), () => {})])
}
async function closes() {
  try { const r = await get<{ q: Record<string, [number, number, string]> }>(import.meta.env.BASE_URL + 'data/quotes.json'); daily = true
    put(Object.fromEntries(REGISTRY.flatMap((a) => { const x = r.q[a.id]; return x && a.group !== 'crypto' ? [[a.id, { price: x[0], ch: x[0] / x[1] - 1, live: false }]] : [] }))) } catch { /* строка останется без цены */ }
}
function tick() { if (document.visibilityState === 'visible') { void coins(); if (!daily) void closes() } timer = window.setTimeout(tick, EVERY) }
/** Котировки всех активов. Опрос идёт, только пока их кто-то показывает и вкладка видна. */
export const useQuotes = () => useSyncExternalStore((f) => { subs.add(f); if (subs.size === 1) tick(); return () => { subs.delete(f); if (!subs.size) clearTimeout(timer) } }, () => q)
