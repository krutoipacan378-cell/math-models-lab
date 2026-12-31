import { useSyncExternalStore } from 'react'

/** Новостной сканер: при открытии сайта ~минуту обходит источники и собирает свежие новости по активам. */
export type NewsItem = { asset: string; title: string; url: string; source: string; time: number; summary?: string; via?: 'yahoo' | 'live' }
export const NEWS_TARGETS: { asset: string; label: string; q: string; kw?: RegExp }[] = [
  { asset: 'nvda', label: 'NVIDIA', q: 'Nvidia', kw: /nvidia|nvda/i },
  { asset: 'btc', label: 'Bitcoin', q: 'Bitcoin', kw: /bitcoin|btc|crypto/i },
  { asset: 'tsla', label: 'Tesla', q: 'Tesla', kw: /tesla|tsla|musk/i },
  { asset: 'gold', label: 'Золото', q: 'gold price', kw: /gold/i },
  { asset: 'eth', label: 'Ethereum', q: 'Ethereum', kw: /ether|eth|crypto/i },
  { asset: 'aapl', label: 'Apple', q: 'Apple stock', kw: /apple|aapl|iphone/i },
  { asset: 'pltr', label: 'Palantir', q: 'Palantir', kw: /palantir|pltr/i },
  { asset: 'sol', label: 'Solana', q: 'Solana crypto', kw: /solana|sol/i },
  { asset: 'msft', label: 'Microsoft', q: 'Microsoft', kw: /microsoft|msft|azure/i },
  { asset: 'ton', label: 'Toncoin', q: 'Toncoin', kw: /ton|toncoin|telegram/i },
  { asset: 'silver', label: 'Серебро', q: 'silver price', kw: /silver/i },
  { asset: 'spcx', label: 'SpaceX', q: 'SpaceX', kw: /spacex|starship|starlink/i },
  { asset: 'macro', label: 'ФРС', q: 'Federal Reserve rates', kw: /fed|federal reserve|rate|powell|fomc/i },
]

type State = { items: NewsItem[]; done: number; total: number; current: string; running: boolean; errors: number }
let state: State = { items: [], done: 0, total: NEWS_TARGETS.length, current: '', running: false, errors: 0 }
const subs = new Set<() => void>()
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; subs.forEach((f) => f()) }
export const useNews = () => useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb) }, () => state)
if (import.meta.env.DEV && typeof window !== 'undefined') {
  // только для автотестов: добавить новости в ленту (проверка оценки и «проверки на реальности»)
  (window as unknown as Record<string, unknown>).__mmlNewsInject = (items: NewsItem[]) => set({ items: [...items, ...state.items] })
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' } }

async function gdelt(t: (typeof NEWS_TARGETS)[number]): Promise<NewsItem[]> {
  const url = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(`"${t.q}" sourcelang:english`)}&mode=ArtList&format=json&maxrecords=20&sort=DateDesc&timespan=3d`
  const r = await fetch(url, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error('gdelt ' + r.status)
  const j = await r.json() as { articles?: { title: string; url: string; domain: string; seendate: string }[] }
  return (j.articles ?? []).map((a) => {
    const d = a.seendate // 20250101T120000Z
    const time = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(9, 11), +d.slice(11, 13))
    return { asset: t.asset, title: a.title, url: a.url, source: a.domain, time }
  })
}
async function hn(t: (typeof NEWS_TARGETS)[number]): Promise<NewsItem[]> {
  const r = await fetch(`https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(t.q)}&tags=story&hitsPerPage=8`, { signal: AbortSignal.timeout(5000) })
  if (!r.ok) throw new Error('hn ' + r.status)
  const j = await r.json() as { hits: { title: string; url?: string; objectID: string; created_at_i: number }[] }
  return j.hits.filter((h) => h.title).map((h) => ({ asset: t.asset, title: h.title, url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`, source: h.url ? host(h.url) : 'news.ycombinator.com', time: h.created_at_i * 1000 }))
}
async function fetchOne(t: (typeof NEWS_TARGETS)[number]) {
  const rel = (a: NewsItem[]) => (t.kw ? a.filter((n) => t.kw!.test(n.title)) : a)
  try { const a = rel(await gdelt(t)); if (a.length) return a.slice(0, 6) } catch { /* лимит GDELT — пробуем запасной источник */ }
  return rel(await hn(t)).slice(0, 6)
}

/** Запускается один раз при открытии: по одному запросу каждые ~4.5 с (лимиты бесплатных API), всего ≈ минута. */
/** Новости Yahoo Finance по всем активам реестра: файл public/data/news.json (обновляет GitHub Actions вместе с ценами). */
export let yahooNewsUpdated = ''
async function loadYahooNews(seen: Set<string>) {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}data/news.json`, { signal: AbortSignal.timeout(10000) })
    if (!r.ok) return
    const j = await r.json() as { updated: string; items: Record<string, { title: string; url: string; source: string; time: string; summary?: string }[]> }
    yahooNewsUpdated = j.updated
    const got: NewsItem[] = []
    for (const [asset, arr] of Object.entries(j.items)) for (const n of arr) {
      const time = Date.parse(n.time); if (!Number.isFinite(time) || seen.has(asset + n.title)) continue
      seen.add(asset + n.title); got.push({ asset, title: n.title, url: n.url, source: n.source, time, summary: n.summary || undefined, via: 'yahoo' })
    }
    set({ items: [...state.items, ...got].sort((a, b) => b.time - a.time) })
  } catch { /* файла нет — только живые источники */ }
}

/** Кнопка «Актуализировать»: перечитать файл новостей и заново спросить живые источники по активу. */
export async function refreshNews(asset?: string, q?: string) {
  const have = new Set(state.items.map((n) => n.asset + n.title))
  await loadYahooNews(have)
  if (!asset || !q) return
  try {
    const got = (await fetchOne(NEWS_TARGETS.find((t) => t.asset === asset) ?? { asset, label: q, q })).filter((n) => !have.has(n.asset + n.title)).map((n) => ({ ...n, via: 'live' as const }))
    if (got.length) set({ items: [...state.items, ...got].sort((a, b) => b.time - a.time) })
  } catch { set({ errors: state.errors + 1 }) }
}

export function startNewsScan() {
  if (state.running || state.done) return
  set({ running: true })
  const seen = new Set<string>()
  loadYahooNews(seen)
  let i = 0
  const next = async () => {
    if (i >= NEWS_TARGETS.length) { set({ running: false, current: '' }); return }
    const t = NEWS_TARGETS[i++], t0 = Date.now()
    set({ current: t.label })
    try {
      const got = (await fetchOne(t)).filter((n) => !seen.has(n.asset + n.title) && seen.add(n.asset + n.title)).map((n) => ({ ...n, via: 'live' as const }))
      set({ items: [...state.items, ...got].sort((a, b) => b.time - a.time) })
    } catch { set({ errors: state.errors + 1 }) }
    set({ done: state.done + 1 })
    setTimeout(next, Math.max(300, 4600 - (Date.now() - t0)))
  }
  next()
}

export const timeAgo = (t: number) => {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000))
  return m < 60 ? `${m} мин` : m < 1440 ? `${Math.round(m / 60)} ч` : `${Math.round(m / 1440)} д`
}

/** Догружает новости по активу, которого нет в стартовом сканере (или если по нему ничего не нашлось). */
const requested = new Set<string>()
export async function ensureAssetNews(asset: string, q: string) {
  if (requested.has(asset) || state.running || state.items.some((n) => n.asset === asset && n.via === 'live')) return
  requested.add(asset)
  try {
    const got = await fetchOne({ asset, label: q, q })
    const have = new Set(state.items.map((n) => n.title))
    set({ items: [...state.items, ...got.filter((n) => !have.has(n.title)).map((n) => ({ ...n, via: 'live' as const }))].sort((a, b) => b.time - a.time) })
  } catch { set({ errors: state.errors + 1 }) }
}
