/**
 * Alt Data → Events → «Рыночные новости»: лента событий, которые двигают рынок (захват танкера, санкции, удары, решения ЦБ…).
 *  • Источники — официальные RSS-ленты WSJ/MarketWatch, CNBC, NYT (все отдают CORS, ключи не нужны) + GDELT DOC 2.0 по запросу.
 *  • Одна и та же новость из разных лент склеивается в «сюжет»; чем больше изданий её дали, тем выше важность.
 *  • Тема, «триггер» (захват, удар, запрет…), регион и важность — правила по ключевым словам из public/alt/impact-map.json.
 *    Это не прогноз и не рекомендация, а сортировка заголовков по понятным правилам.
 *  • Перевод заголовков на русский — модель opus-mt-en-ru в браузере (та же, что в «Анализе актива»).
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Box, ErrorBox, KpiTile, KV, Loading, SidePanel, SourceBar, StaleNote, fmtUTC, useAltData, useNow, type SourceInfo } from '../components'
import { useReloadPromise } from '../../lib/refresh'
import { fetchWithCache } from '../fetchWithCache'
import type { MapPoint } from '../AltMap'
import { autoEnable, enableNewsAI, requestAnalysis, useNewsAI } from '../../lib/newsAI'
import { newsId } from '../../lib/newsScore'

const AltMap = lazy(() => import('../AltMap'))

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR
const REFRESH = 3 * MIN
const KEEP = 48 * HOUR
const RULES_URL = import.meta.env.BASE_URL + 'alt/impact-map.json'

/* ---------- справочник ---------- */
type Asset = { asset: string; why: string; types?: string[] }
type Topic = { id: string; label: string; color: string; weight: number; keywords: string[]; assets: Asset[] }
type Trigger = { label: string; weight: number; keywords: string[] }
type Region = { name: string; bbox: [number, number, number, number]; center?: [number, number]; keywords?: string[]; hot?: boolean; assets: Asset[] }
type Rules = { feeds: { name: string; url: string }[]; levels: { high: number; medium: number }; hotWeight: number; triggers: Trigger[]; topics: Topic[]; regions: Region[] }

const kwRe = new Map<string, RegExp>()
/** Слово/фраза целиком, без учёта регистра (юникод-границы, чтобы «oil» не находилось в «toil»). */
function findWord(text: string, kw: string) {
  let re = kwRe.get(kw)
  if (!re) { re = new RegExp(`(^|[^\\p{L}\\p{N}])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu'); kwRe.set(kw, re) }
  return re.test(text)
}

/* ---------- RSS ---------- */
type Item = { id: string; title: string; link: string; time: number; desc: string; feed: string }
const strip = (s: string) => { const d = new DOMParser().parseFromString(s, 'text/html'); return (d.body.textContent || '').replace(/\s+/g, ' ').trim() }
/** RSS 2.0 / Atom → короткий список (только то, что показываем) — именно он и кладётся в кэш. */
function parseFeed(text: unknown) {
  const doc = new DOMParser().parseFromString(String(text), 'text/xml')
  const nodes = [...doc.querySelectorAll('item'), ...doc.querySelectorAll('entry')]
  const out: { t: string; l: string; d: number; s: string }[] = []
  for (const n of nodes) {
    const g = (sel: string) => n.querySelector(sel)?.textContent?.trim() ?? ''
    const title = strip(g('title'))
    const link = g('link') || n.querySelector('link')?.getAttribute('href') || g('guid')
    const time = Date.parse(g('pubDate') || g('updated') || g('published') || n.getElementsByTagName('dc:date')[0]?.textContent || '')
    if (!title || !link || !Number.isFinite(time)) continue
    out.push({ t: title, l: link, d: time, s: strip(g('description') || g('summary')).slice(0, 320) })
  }
  return out
}
const feedProblem = (t: unknown) => (/<(rss|feed|rdf:RDF)[\s>]/i.test(String(t).slice(0, 2000)) ? null : 'ответ не похож на RSS')

type FeedState = { status: 'loading' | 'ok' | 'error'; items: Item[]; fetchedAt: number | null; stale: boolean; error?: string; newest: number | null }
/** Все RSS-ленты параллельно, через кэш; каждая лента со своим статусом. Автообновление — REFRESH. */
function useFeeds(feeds: { name: string; url: string }[] | undefined) {
  const [st, setSt] = useState<Record<string, FeedState>>({})
  const [tick, setTick] = useState(0), force = useRef(false)
  const reload = useCallback(() => { force.current = true; setTick((x) => x + 1) }, []), done = useReloadPromise(reload)
  const key = feeds?.map((f) => f.url).join('|') ?? ''
  useEffect(() => {
    if (!feeds?.length) { done(true); return }
    let alive = true
    const f0 = force.current; force.current = false
    let okN = 0
    Promise.allSettled(feeds.map((f) => {
      setSt((s) => ({ ...s, [f.url]: s[f.url] ?? { status: 'loading', items: [], fetchedAt: null, stale: false, newest: null } }))
      return fetchWithCache<ReturnType<typeof parseFeed>>(f.url, REFRESH - 15000, { as: 'text', timeoutMs: 20000, validate: feedProblem, shrink: parseFeed, cacheKey: 'rss:' + f.url, force: f0 }).then(
        (r) => {
          if (!r.stale) okN++
          if (!alive) return
          const now = Date.now()
          const items: Item[] = (Array.isArray(r.data) ? r.data : []).filter((x) => now - x.d < KEEP && x.d < now + 10 * MIN).map((x) => ({ id: x.l.split('?')[0], title: x.t, link: x.l, time: x.d, desc: x.s, feed: f.name }))
          setSt((s) => ({ ...s, [f.url]: { status: 'ok', items, fetchedAt: r.fetchedAt, stale: r.stale, error: r.staleReason, newest: items.reduce((m, x) => Math.max(m, x.time), 0) || null } }))
        },
        (e: Error) => alive && setSt((s) => ({ ...s, [f.url]: { status: 'error', items: [], fetchedAt: null, stale: false, error: /failed to fetch|networkerror/i.test(e.message) ? 'браузер не получил ответ (сеть или CORS)' : e.message, newest: null } })),
      )
    })).then(() => done(okN > 0))
    return () => { alive = false }
  }, [key, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setTick((x) => x + 1) }, REFRESH); return () => clearInterval(t) }, [])
  return { st, reload }
}

/* ---------- GDELT (дополнительный, по миру) ---------- */
const DEFAULT_Q = '(tanker OR seized OR sanctions OR pipeline OR refinery OR blockade OR "oil price") sourcelang:english'
const LSQ = 'alt:news:gdelt-q'
const gdeltUrl = (q: string) => `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=ArtList&format=json&timespan=24h&maxrecords=150&sort=DateDesc`
const gdTime = (s: string) => { const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN }
function gdeltProblem(t: unknown) {
  const s = String(t ?? '').trim()
  if (s.startsWith('{')) return null
  if (/limit requests/i.test(s)) return 'GDELT ограничивает частоту (1 запрос в 5 с)'
  return 'GDELT отклонил запрос: ' + (s.slice(0, 140) || 'пустой ответ')
}
function parseGdelt(text: string): Item[] {
  let j: { articles?: { url: string; title: string; seendate: string; domain: string }[] }
  try { j = JSON.parse(text) } catch { j = JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' ')) } // eslint-disable-line no-control-regex
  return (j.articles ?? []).filter((a) => a.url && a.title).map((a) => ({ id: a.url.split('?')[0], title: a.title.replace(/\s+([,.:;!?])/g, '$1').replace(/\s+/g, ' ').trim(), link: a.url, time: gdTime(a.seendate), desc: '', feed: 'GDELT · ' + a.domain })).filter((x) => Number.isFinite(x.time))
}

/* ---------- сюжеты и важность ---------- */
type Level = 'high' | 'medium' | 'low'
type Story = { id: string; items: Item[]; title: string; time: number; topics: Topic[]; triggers: { t: Trigger; kw: string }[]; regions: Region[]; score: number; level: Level; reasons: string[]; feeds: string[] }
const STOP = new Set('the a an and or of to in on for with at by from as is are was were be has have had it its this that after over into amid says said say new more than about up out will would could not no but how what why who us u.s. vs'.split(' '))
const toks = (t: string) => new Set(t.toLowerCase().replace(/[’']/g, '').replace(/(\p{L})-(\p{L})/gu, '$1$2').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w)))
/** похожесть заголовков: доля общих слов; нужно хотя бы 3 общих слова */
const sim = (a: Set<string>, b: Set<string>) => { let i = 0; a.forEach((w) => { if (b.has(w)) i++ }); return i < 3 ? 0 : i / (a.size + b.size - i || 1) }

function buildStories(items: Item[], R: Rules): Story[] {
  // одна статья — один раз (одна ссылка может быть в нескольких лентах одного издания)
  const uniq = new Map<string, Item>(); items.forEach((x) => { const o = uniq.get(x.id); if (!o || x.time < o.time) uniq.set(x.id, x) })
  const sorted = [...uniq.values()].sort((a, b) => b.time - a.time)
  const groups: { tks: Set<string>[]; items: Item[] }[] = []
  for (const it of sorted) {
    const tk = toks(it.title)
    const g = tk.size >= 3 ? groups.find((x) => x.tks.some((o) => sim(o, tk) >= 0.34)) : undefined
    if (g) { g.items.push(it); g.tks.push(tk) } else groups.push({ tks: [tk], items: [it] })
  }
  return groups.map((g) => {
    const main = g.items[0], titles = g.items.map((x) => x.title).join(' \n '), descs = g.items.map((x) => x.desc).join(' \n ')
    const reasons: string[] = []
    let score = 0
    const topics = R.topics.filter((t) => t.keywords.some((k) => findWord(titles, k)))
    topics.forEach((t) => { score += t.weight; reasons.push(`тема «${t.label}» +${t.weight}`) })
    R.topics.filter((t) => !topics.includes(t) && t.keywords.some((k) => findWord(descs, k))).forEach((t) => { score += t.weight / 2; reasons.push(`тема «${t.label}» в описании +${t.weight / 2}`) })
    const triggers = R.triggers.map((t) => ({ t, kw: t.keywords.find((k) => findWord(titles, k)) })).filter((x): x is { t: Trigger; kw: string } => !!x.kw).sort((a, b) => b.t.weight - a.t.weight)
    if (triggers[0]) { score += triggers[0].t.weight; reasons.push(`событие «${triggers[0].t.label}» (${triggers[0].kw}) +${triggers[0].t.weight}`) }
    const regions = R.regions.filter((r) => r.keywords?.some((k) => findWord(titles, k))).sort((a, b) => (b.hot ? 1 : 0) - (a.hot ? 1 : 0)).slice(0, 3)
    if (regions.some((r) => r.hot)) { score += R.hotWeight; reasons.push(`горячая точка «${regions.find((r) => r.hot)!.name}» +${R.hotWeight}`) }
    const feeds = [...new Set(g.items.map((x) => x.feed.split(' · ')[0] === 'GDELT' ? x.feed : x.feed.split(' · ')[0]))]
    if (feeds.length > 1) { const b = Math.min(3, feeds.length - 1); score += b; reasons.push(`пишут ${feeds.length} издания +${b}`) }
    if (!topics.length && !triggers.length) score = Math.min(score, R.levels.medium - 0.5) // без рыночной темы — не выше «фона»
    const level: Level = score >= R.levels.high ? 'high' : score >= R.levels.medium ? 'medium' : 'low'
    return { id: main.id, items: g.items, title: main.title, time: g.items[g.items.length - 1].time, topics, triggers, regions, score: Math.round(score * 10) / 10, level, reasons, feeds }
  })
}

const LEVEL: Record<Level, { label: string; color: string; bars: number }> = {
  high: { label: 'Важная', color: 'var(--fg)', bars: 3 },
  medium: { label: 'Средняя', color: 'var(--fg-2)', bars: 2 },
  low: { label: 'Фон', color: 'var(--fg-3)', bars: 1 },
}
const hhmm = (t: number) => new Date(t).toISOString().slice(11, 16)
/** время в списке: сегодня — ЧЧ:ММ, раньше — ДД.ММ и ЧЧ:ММ (всё в UTC) */
const whenLabel = (t: number, now: number) => { const d = new Date(t).toISOString(); return d.slice(0, 10) === new Date(now).toISOString().slice(0, 10) ? d.slice(11, 16) : <>{d.slice(8, 10)}.{d.slice(5, 7)}<br />{d.slice(11, 16)}</> }
const ago = (ms: number) => { const m = Math.max(0, Math.round(ms / MIN)); return m < 60 ? `${m} мин` : m < 1440 ? `${Math.floor(m / 60)} ч${m % 60 && m < 360 ? ` ${m % 60} мин` : ''}` : `${Math.floor(m / 1440)} д` }

function Bars({ level }: { level: Level }) {
  const L = LEVEL[level]
  return <span className="inline-flex shrink-0 items-end gap-[2px]" title={L.label} aria-label={'Важность: ' + L.label}>{[1, 2, 3].map((i) => <span key={i} style={{ width: 4, borderRadius: 1.5, height: 4 + i * 3, background: i <= L.bars ? L.color : 'var(--surface-3)' }} />)}</span>
}

/* ================================================================ */
/** top: короткая сводка для обзора Alt Data, только самые важные сюжеты за сутки, без GDELT и без загрузки модели перевода. */
export default function News({ top }: { top?: boolean } = {}) {
  const R = useAltData<Rules>(RULES_URL, 0, (m) => { if (!Array.isArray(m?.feeds) || !Array.isArray(m.topics) || !Array.isArray(m.triggers)) throw new Error('нет feeds/topics/triggers'); return m }, { timeoutMs: 15000 })
  const rules = R.data
  const { st: feeds, reload: reloadFeeds } = useFeeds(rules?.feeds)

  const [query, setQuery] = useState(() => { try { return localStorage.getItem(LSQ) || DEFAULT_Q } catch { return DEFAULT_Q } })
  const [draft, setDraft] = useState(query)
  const g = useAltData<string, Item[]>(top ? null : gdeltUrl(query), 5 * MIN, parseGdelt, { refreshMs: 5 * MIN, as: 'text', timeoutMs: 45000, validate: gdeltProblem })
  // GDELT: лимит 1 запрос в 5 с; ответ о лимите приходит без CORS → браузер видит «сбой сети». Повторяем с паузой.
  const [gTry, setGTry] = useState(0)
  useEffect(() => { setGTry(0) }, [query])
  useEffect(() => {
    if (g.status === 'ok') { if (gTry) setGTry(0); return }
    if (g.status !== 'error' || gTry >= 12) return
    const t = setTimeout(() => { setGTry((n) => n + 1); g.reload() }, 6500 + Math.random() * 1500)
    return () => clearTimeout(t)
  }, [g.status, gTry]) // eslint-disable-line react-hooks/exhaustive-deps
  const gRetrying = g.status === 'error' && gTry < 12

  const now = useNow(MIN)
  const [level, setLevel] = useState<'all' | 'medium' | 'high'>('medium')
  const [sort, setSort] = useState<'time' | 'score'>('time')
  const [topicSel, setTopicSel] = useState<Set<string>>(() => new Set())
  const [region, setRegion] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [showOther, setShowOther] = useState(false)
  const [pick, setPick] = useState<string | null>(null)
  const [lang, setLang] = useState<'ru' | 'en'>('ru')

  const allItems = useMemo(() => [...Object.values(feeds).flatMap((f) => f.items), ...(g.data ?? [])], [feeds, g.data])
  const stories = useMemo(() => (rules ? buildStories(allItems, rules) : []), [allItems, rules])
  const market = useMemo(() => stories.filter((s) => s.topics.length || s.triggers.length), [stories])
  const otherCount = stories.length - market.length

  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase()
    let list = (showOther ? stories : market).filter((s) => (level === 'all' || (level === 'high' ? s.level === 'high' : s.level !== 'low'))
      && (!topicSel.size || s.topics.some((t) => topicSel.has(t.id)))
      && (!region || s.regions.some((r) => r.name === region))
      && (!q || s.items.some((x) => x.title.toLowerCase().includes(q) || x.desc.toLowerCase().includes(q))))
    list = list.slice().sort(sort === 'time' ? (a, b) => b.time - a.time : (a, b) => b.score - a.score || b.time - a.time)
    return list
  }, [stories, market, showOther, level, topicSel, region, text, sort])

  // перевод заголовков (как в «Анализе актива»): на компьютере модель грузится сама, на телефоне — по кнопке
  const ai = useNewsAI()
  useEffect(() => { if (!top && autoEnable()) enableNewsAI() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const best = useMemo(() => (top ? market.filter((s) => s.time > now - DAY).sort((a, b) => b.score - a.score || b.time - a.time).slice(0, 8) : []), [top, market, now])
  const visible = top ? best : filtered.slice(0, 120)
  const ids = useMemo(() => visible.map((s) => ({ id: newsId(s.title, s.items[0].link), title: s.title })), [visible])
  useEffect(() => { if (ids.length) requestAnalysis(ids) }, [ids, ai.enabled])
  const ruOf = (s: Story) => ai.results[newsId(s.title, s.items[0].link)]?.ru
  const show = (s: Story) => (lang === 'ru' && ruOf(s)) || s.title

  const k = useMemo(() => {
    const last24 = market.filter((s) => s.time > now - DAY)
    const hourly = Array.from({ length: 24 }, (_, i) => { const a = now - (24 - i) * HOUR; return last24.filter((s) => s.time > a && s.time <= a + HOUR).length })
    const byTopic = new Map<string, { t: Topic; n: number }>()
    last24.forEach((s) => s.topics.forEach((t) => { const o = byTopic.get(t.id) ?? { t, n: 0 }; o.n++; byTopic.set(t.id, o) }))
    const tops = [...byTopic.values()].sort((a, b) => b.n - a.n)
    const high = last24.filter((s) => s.level === 'high').sort((a, b) => b.score - a.score)
    return { h1: market.filter((s) => s.time > now - HOUR).length, d1: last24.length, hourly, high, tops }
  }, [market, now])

  const topicCounts = useMemo(() => { const m = new Map<string, number>(); market.forEach((s) => s.topics.forEach((t) => m.set(t.id, (m.get(t.id) ?? 0) + 1))); return m }, [market])
  const feedList = rules?.feeds ?? []
  const okFeeds = feedList.filter((f) => feeds[f.url]?.status === 'ok').length
  const loadingFeeds = feedList.some((f) => !feeds[f.url] || feeds[f.url].status === 'loading')

  // карта: новости по регионам (место — по упоминанию в заголовке)
  const points: MapPoint[] = useMemo(() => {
    if (!rules) return []
    const by = new Map<string, { r: Region; n: number; lv: number }>()
    const rank: Record<Level, number> = { low: 0, medium: 1, high: 2 }
    filtered.forEach((s) => s.regions.forEach((r) => { const o = by.get(r.name) ?? { r, n: 0, lv: 0 }; o.n++; o.lv = Math.max(o.lv, rank[s.level]); by.set(r.name, o) }))
    return [...by.values()].map(({ r, n, lv }) => {
      const [lon, lat] = r.center ?? [(r.bbox[0] + r.bbox[2]) / 2, (r.bbox[1] + r.bbox[3]) / 2]
      return { id: 'r:' + r.name, lon, lat, r: 5 + 2.6 * Math.sqrt(n), color: lv === 2 ? LEVEL.high.color : lv === 1 ? LEVEL.medium.color : LEVEL.low.color, hollow: true }
    })
  }, [filtered, rules])

  const sel = stories.find((s) => s.id === pick) ?? null
  const close = useCallback(() => setPick(null), [])
  const toggleTopic = (id: string) => setTopicSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const submitQ = (e: FormEvent) => { e.preventDefault(); const v = draft.trim(); if (v.length < 3) return; if (v === query) { g.reload(); return } setQuery(v); try { localStorage.setItem(LSQ, v) } catch { /* ок */ } }

  const newestAll = Math.max(0, ...feedList.map((f) => feeds[f.url]?.newest ?? 0))
  const summary: SourceInfo = { name: `RSS-ленты WSJ/MarketWatch, CNBC, NYT · онлайн ${okFeeds} из ${feedList.length}`, dataTime: newestAll || null, fetchedAt: Math.max(0, ...feedList.map((f) => feeds[f.url]?.fetchedAt ?? 0)) || null, delayNote: 'время = самая свежая новость; ленты проверяются каждые 3 мин', status: okFeeds === 0 ? (loadingFeeds ? 'loading' : 'error') : okFeeds < feedList.length ? 'stale' : 'ok' }
  const perFeed: SourceInfo[] = feedList.map((f) => { const s = feeds[f.url]; return { name: f.name + (s?.status === 'error' ? ` — недоступна: ${s.error}` : s ? ` — ${s.items.length} нов. за 48 ч` : ''), href: f.url, dataTime: s?.newest ?? null, fetchedAt: s?.fetchedAt ?? null, status: !s || s.status === 'loading' ? 'loading' : s.status === 'error' ? 'error' : s.stale ? 'stale' : 'ok' } })
  const gSrc: SourceInfo = { name: 'GDELT DOC 2.0 · мировые СМИ по запросу', href: 'https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/', dataTime: g.data?.length ? Math.max(...g.data.map((x) => x.time)) : null, fetchedAt: g.fetchedAt, delayNote: 'индекс GDELT заметно отстаёт (сейчас — часы)', status: gRetrying || g.status === 'loading' ? 'loading' : g.status === 'error' ? 'error' : g.stale ? 'stale' : 'ok' }

  if (R.status === 'error') return <ErrorBox source="справочник alt/impact-map.json" error={R.error} onRetry={R.reload} />
  if (!rules) return <Loading what="справочник тем и лент" />

  if (top) return (
    <Box title="Что двигает рынок за сутки" right={<a className="alt-btn" href="#/alt/events">Все новости и карта</a>}>
      {best.length ? <ul className="alt-top8">{best.map((s) => (
        <li key={s.id}><a href={s.items[0].link} target="_blank" rel="noopener noreferrer">
          <span className="pt-[4px]"><Bars level={s.level} /></span>
          <span className="min-w-0"><span className="block text-[15px] font-medium leading-snug">{show(s)}</span>
            <span className="num mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-fg-3"><span>{s.feeds[0]}{s.feeds.length > 1 && ` и ещё ${s.feeds.length - 1}`}, {ago(now - s.time)} назад</span>{s.topics.slice(0, 2).map((t) => <span key={t.id} className="alt-tag">{t.label}</span>)}</span></span>
        </a></li>))}</ul> : <p className="px-[var(--alt-pad)] py-8 text-[14.5px] text-fg-2">{loadingFeeds ? 'Ленты отвечают.' : okFeeds ? 'За сутки рыночных новостей нет.' : 'Источник недоступен: ни одна лента не ответила.'}</p>}
      <div className="px-[var(--alt-pad)] pb-3"><SourceBar sources={[summary]} /></div>
    </Box>
  )

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="alt-grid-kpi">
        <KpiTile label="Рыночных новостей за 1 ч" value={loadingFeeds && !market.length ? '…' : k.h1} spark={k.hourly} tone="neutral" sub={`за 24 ч: ${k.d1}`} />
        <KpiTile label="Важных за 24 ч" value={k.high.length} sub={k.high[0] ? show(k.high[0]) : 'нет'} />
        <KpiTile label="Главная тема 24 ч" value={k.tops[0]?.t.label ?? '—'} sub={k.tops[0] ? `${k.tops[0].n} сюж.` + (k.tops[1] ? ` · затем ${k.tops[1].t.label.toLowerCase()} ${k.tops[1].n}` : '') : undefined} />
        <KpiTile label="Источники онлайн" value={`${okFeeds} / ${feedList.length}`} sub={`+ GDELT: ${gSrc.status === 'ok' ? (g.data?.length ?? 0) + ' ст.' : gRetrying ? 'повтор…' : g.status === 'loading' ? 'загрузка' : 'нет ответа'} · обновл. 3 мин`} />
      </div>

      {R.stale && <StaleNote st={R} />}
      {okFeeds === 0 && !loadingFeeds && <ErrorBox source="все RSS-ленты" error="ни одна лента не ответила" onRetry={reloadFeeds} />}

      <Box title="Что двигает рынок: сюжеты из новостей" right={<>
        <div className="alt-seg" role="group" aria-label="Язык заголовков"><button type="button" aria-pressed={lang === 'ru'} onClick={() => setLang('ru')}>RU</button><button type="button" aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button></div>
        <button type="button" className="alt-btn" onClick={() => { reloadFeeds(); g.reload() }}>Обновить</button></>}>
        <div className="alt-b grid grid-cols-[minmax(0,1fr)] gap-3.5">
          <div className="flex flex-wrap items-center gap-2">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="фильтр по заголовкам: tanker, Russia, Fed…" spellCheck={false}
              className="num min-w-0 flex-1 basis-[220px] field field-dense" />
            <div className="alt-seg" role="group" aria-label="Важность">
              <button type="button" aria-pressed={level === 'all'} onClick={() => setLevel('all')}>Все</button>
              <button type="button" aria-pressed={level === 'medium'} onClick={() => setLevel('medium')}>Средняя+</button>
              <button type="button" aria-pressed={level === 'high'} onClick={() => setLevel('high')}>Важные</button>
            </div>
            <div className="alt-seg" role="group" aria-label="Сортировка">
              <button type="button" aria-pressed={sort === 'time'} onClick={() => setSort('time')}>Новые</button>
              <button type="button" aria-pressed={sort === 'score'} onClick={() => setSort('score')}>По важности</button>
            </div>
          </div>
          <div className="alt-chips is-bare" role="group" aria-label="Темы">
            {rules.topics.filter((t) => topicCounts.get(t.id)).map((t) => (
              <button key={t.id} type="button" aria-pressed={topicSel.has(t.id)} onClick={() => toggleTopic(t.id)}
                className="chip num">
                {t.label}<span className="text-[var(--alt-fg-3)]">{topicCounts.get(t.id)}</span>
              </button>))}
            {(topicSel.size > 0 || region) && <button type="button" className="alt-btn" onClick={() => { setTopicSel(new Set()); setRegion(null) }}>Сбросить{region ? ` · ${region}` : ''}</button>}
          </div>
          {ai.stage !== 'ready' && lang === 'ru' && (
            <div className="num text-[13px] text-[var(--alt-fg-3)]">
              {!ai.enabled ? <>Заголовки на английском. <button type="button" className="alt-acc underline" onClick={enableNewsAI}>Перевести на русский</button> — модель перевода ~230 МБ скачается один раз и работает в браузере.</>
                : ai.stage === 'error' ? <>Перевод недоступен: {ai.error}</>
                : <>Загрузка модели перевода{ai.total ? ` · ${Math.round((ai.loaded / ai.total) * 100)}%` : '…'} — пока заголовки на английском.</>}
            </div>
          )}

          <div className="grid grid-cols-[minmax(0,1fr)] gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
            <div className="min-w-0 overflow-hidden rounded-xl border border-line">
              <div className="alt-scroll max-h-[720px]" role="list">
                {filtered.length ? filtered.slice(0, 300).map((s) => (
                  <button key={s.id} type="button" role="listitem" onClick={() => setPick(s.id)} aria-current={pick === s.id ? 'true' : undefined}
                    className="alt-story">
                    <span className="num pt-[2px] text-[13px] leading-tight text-[var(--alt-fg-3)]">{whenLabel(s.time, now)}</span>
                    <span className="pt-[3px]"><Bars level={s.level} /></span>
                    <span className="min-w-0 flex-1">
                      <span className={'block text-[14.5px] leading-snug ' + (s.level === 'high' ? 'text-[var(--alt-fg)] font-medium' : s.level === 'medium' ? 'text-[var(--alt-fg)]' : 'text-[var(--alt-fg-2)]')}>{show(s)}</span>
                      <span className="num mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-[var(--alt-fg-3)]">
                        <span>{s.feeds[0]}{s.feeds.length > 1 && <span className="alt-acc"> +{s.feeds.length - 1}</span>}</span>
                        {s.topics.slice(0, 3).map((t) => <span key={t.id} className="alt-tag">{t.label}</span>)}
                        {s.regions[0] && <span>{s.regions[0].name}</span>}
                      </span>
                    </span>
                  </button>
                )) : <div className="px-[var(--alt-pad)] py-6 text-center text-[13px] text-[var(--alt-fg-3)]">{loadingFeeds ? 'Загрузка лент…' : 'Нет новостей по выбранным фильтрам'}</div>}
              </div>
              <div className="num flex flex-wrap items-center gap-x-3 border-t border-line px-[var(--alt-pad)] py-2.5 text-[13px] text-[var(--alt-fg-3)]">
                <span>показано {Math.min(300, filtered.length)} из {filtered.length}</span>
                <button type="button" className="alt-acc" onClick={() => setShowOther((v) => !v)}>{showOther ? 'скрыть' : 'показать'} новости без рыночной темы ({otherCount})</button>
              </div>
            </div>
            <div className="grid content-start gap-4 grid-cols-[minmax(0,1fr)]">
              <div className="overflow-hidden rounded-xl border border-line">
                <Suspense fallback={<div style={{ height: 380 }}><Loading what="карта" /></div>}>
                  <AltMap points={points} onPick={(id) => setRegion(id.slice(2))} selected={region ? 'r:' + region : null} height="clamp(280px, 42vh, 400px)" zoom={typeof window !== 'undefined' && window.innerWidth < 640 ? 0.3 : 1.1} legend={<><span><i className="alt-dot is-ring" style={{ color: LEVEL.high.color }} />есть важные</span><span><i className="alt-dot is-ring" style={{ color: LEVEL.medium.color }} />средние</span><span><i className="alt-dot is-ring" style={{ color: LEVEL.low.color }} />фон</span><p>Размер: число сюжетов. Место: по упоминанию страны или региона в заголовке. Нажми на круг, чтобы оставить только этот регион.</p></>} />
                </Suspense>
              </div>
              <form onSubmit={submitQ} className="grid gap-2.5 rounded-xl border border-line p-4">
                <div className="text-[14.5px] font-semibold">GDELT: поиск по мировым СМИ (добавляется в ленту)</div>
                <div className="flex gap-2">
                  <input value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} className="num min-w-0 flex-1 field field-dense" />
                  <button type="submit" className="alt-btn">Искать</button>
                </div>
                <div className="num text-[13px] leading-relaxed text-[var(--alt-fg-3)]">
                  {gRetrying ? `GDELT не ответил (лимит 1 запрос в 5 с; ответ о лимите приходит без CORS) — повтор ${gTry + 1}/12…`
                    : g.status === 'error' ? `GDELT недоступен: ${g.error}. Остальная лента работает.`
                    : g.status === 'loading' ? 'загрузка…' : `найдено ${g.data?.length ?? 0} статей за 24 ч; индекс GDELT обычно отстаёт на несколько часов`}
                </div>
              </form>
            </div>
          </div>
          <div className="text-[13px] leading-relaxed text-[var(--alt-fg-3)]">
            Важность и темы — правила по ключевым словам из файла alt/impact-map.json (слова-события вроде «seized», «sanctions», «blockade», темы, горячие точки, сколько изданий дали новость). Это сортировка заголовков, а не прогноз. Не является инвестиционной рекомендацией.
          </div>
        </div>
        <div className="px-[var(--alt-pad)] pb-4">
          <SourceBar sources={[summary, gSrc]} />
          <details className="num mt-1 text-[13px] text-[var(--alt-fg-3)]"><summary className="cursor-pointer select-none py-1">Все ленты по отдельности</summary><SourceBar sources={perFeed} /></details>
        </div>
      </Box>

      <SidePanel open={!!sel} onClose={close} title={sel ? show(sel) : ''} subtitle={sel ? `${LEVEL[sel.level].label} · ${fmtUTC(sel.time)} · ${ago(now - sel.time)} назад` : ''}>
        {sel && <StoryDetails s={sel} ru={ruOf(sel)} lang={lang} />}
      </SidePanel>
    </div>
  )
}

/* ---------------- панель сюжета ---------------- */
function StoryDetails({ s, ru, lang }: { s: Story; ru?: string; lang: 'ru' | 'en' }) {
  const desc = s.items.find((x) => x.desc)?.desc
  const rows: [ReactNode, ReactNode][] = [
    ['Первое сообщение (UTC)', fmtUTC(s.time)],
    ['Важность', <span key="l" className="inline-flex items-center gap-2"><Bars level={s.level} />{LEVEL[s.level].label} · {s.score}</span>],
    ['Почему', <span key="w" className="block text-[13px] leading-relaxed">{s.reasons.length ? s.reasons.map((r, i) => <span key={i} className="block">{r}</span>) : 'нет рыночных признаков'}</span>],
    ['Темы', s.topics.length ? s.topics.map((t) => t.label).join(', ') : '—'],
    ['Регион', s.regions.length ? s.regions.map((r) => r.name + (r.hot ? ' (горячая точка)' : '')).join(', ') : 'не определён'],
  ]
  // что может задеть: темы + регионы (активы с пометкой types — для природных событий, здесь их не берём)
  const seen = new Set<string>(), imp: { asset: string; why: string; from: string }[] = []
  const add = (a: Asset, from: string) => { if (a.types || seen.has(a.asset)) return; seen.add(a.asset); imp.push({ asset: a.asset, why: a.why, from }) }
  s.regions.forEach((r) => r.assets.forEach((a) => add(a, r.name)))
  s.topics.forEach((t) => t.assets.forEach((a) => add(a, t.label)))
  return (
    <div>
      {lang === 'ru' && ru && <div className="border-b border-[var(--alt-line)] px-[var(--alt-pad)] py-2 text-[13px] text-[var(--alt-fg-3)]">Оригинал: {s.title}</div>}
      {lang === 'en' && ru && <div className="border-b border-[var(--alt-line)] px-[var(--alt-pad)] py-2 text-[13px] text-[var(--alt-fg-3)]">Перевод: {ru}</div>}
      {desc && <div className="border-b border-[var(--alt-line)] px-[var(--alt-pad)] py-2.5 text-[13px] leading-relaxed text-[var(--alt-fg-2)]">{desc}</div>}
      <KV rows={rows} />
      <div className="px-[var(--alt-pad)] py-3">
        <div className="alt-sub">Источники ({s.items.length})</div>
        {s.items.map((x) => (
          <a key={x.id} href={x.link} target="_blank" rel="noopener noreferrer" className="group block border-t border-line py-2.5">
            <span className="num text-[13px] text-[var(--alt-fg-3)]">{hhmm(x.time)} UTC · {x.feed}</span>
            <span className="block text-[14.5px] leading-snug group-hover:text-accent">{x.title}</span>
          </a>
        ))}
      </div>
      <div className="alt-sec">
        <div className="alt-sub">Что может задеть на рынке</div>
        {imp.length ? (
          <table className="alt-table is-plain">
            <thead><tr><th>Актив</th><th>Почему</th></tr></thead>
            <tbody>{imp.map((r) => (
              <tr key={r.asset}>
                <td className="align-top !whitespace-normal text-[var(--alt-fg)]">{r.asset}</td>
                <td className="align-top !whitespace-normal text-[var(--alt-fg-2)]">{r.why}<div className="num mt-0.5 text-[13px] text-[var(--alt-fg-3)]">{r.from}</div></td>
              </tr>))}</tbody>
          </table>
        ) : <div className="text-[13px] text-[var(--alt-fg-3)]">Для этой новости в справочнике нет записей.</div>}
        <div className="mt-2 text-[13px] leading-relaxed text-[var(--alt-fg-3)]">Справочник исторически чувствительных активов из файла alt/impact-map.json, а не прогноз. Не является инвестиционной рекомендацией.</div>
      </div>
    </div>
  )
}
