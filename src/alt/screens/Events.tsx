/**
 * Alt Data → Events: живая карта мировых событий.
 *  • USGS — все землетрясения за сутки (размер точки = магнитуда);
 *  • NASA EONET — открытые природные события (пожары, штормы, вулканы, лёд…), цвет и значок по категории;
 *  • GDELT — новости по поисковому запросу за 24 ч. GEO 2.0 API GDELT отключён (сервер отвечает 404), поэтому
 *    берётся DOC 2.0 API: у статей нет координат. Если в заголовке назван регион из impact-map.json, новость
 *    ставится кольцом в центр этого региона с пометкой «≈ по упоминанию»; иначе — только в списке.
 * Блок «Что может задеть на рынке» читает справочник public/alt/impact-map.json (правится без пересборки).
 * Всё обновляется каждые 5 минут. Ничего не подменяется: если источник не ответил — «Источник недоступен».
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, KV, Loading, SidePanel, SourceBar, StaleNote, fmtDur, fmtUTC, useAltData, useNow, type Col, type DataState, type SourceInfo } from '../components'
import type { MapPoint } from '../AltMap'

const AltMap = lazy(() => import('../AltMap'))

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR
const REFRESH = 5 * MIN

/* ---------- типы событий ---------- */
type EvType = 'earthquake' | 'wildfires' | 'severeStorms' | 'volcanoes' | 'seaLakeIce' | 'floods' | 'other' | 'news'
const TYPES: Record<EvType, { label: string; short: string; glyph: string; color: string }> = {
  earthquake: { label: 'Землетрясения', short: 'Землетр.', glyph: '●', color: '#facc15' },
  wildfires: { label: 'Пожары', short: 'Пожар', glyph: '▲', color: '#f97316' },
  severeStorms: { label: 'Штормы', short: 'Шторм', glyph: '◆', color: '#a78bfa' },
  volcanoes: { label: 'Вулканы', short: 'Вулкан', glyph: '■', color: '#ef4444' },
  seaLakeIce: { label: 'Лёд', short: 'Лёд', glyph: '◇', color: '#67e8f9' },
  floods: { label: 'Наводнения', short: 'Наводн.', glyph: '▼', color: '#3b82f6' },
  other: { label: 'Другое', short: 'Другое', glyph: '✱', color: '#94a3b8' },
  news: { label: 'Новости', short: 'Новость', glyph: '○', color: '#38bdf8' },
}
const TYPE_ORDER = Object.keys(TYPES) as EvType[]

type Quake = { mag: number; place: string; time: number; updated: number; depth: number; url: string; tsunami: number; sig: number; alert: string | null; magType: string; felt: number | null; status: string }
type Natural = { category: string; categoryTitle: string; sources: { id: string; url: string }[]; link: string; description: string | null; track: number; magValue: number | null; magUnit: string | null; firstTime: number }
type Article = { domain: string; language: string; country: string; url: string }
type Ev = {
  id: string; type: EvType; time: number; title: string; place: string
  lon: number | null; lat: number | null; power: number | null; powerText: string
  src: 'USGS' | 'NASA EONET' | 'GDELT'; url: string
  quake?: Quake; natural?: Natural; article?: Article
}

/* ---------- справочник «что может задеть» ---------- */
type ImpactAsset = { asset: string; why: string; types?: string[] }
type ImpactRegion = { name: string; bbox: [number, number, number, number]; center?: [number, number]; keywords?: string[]; assets: ImpactAsset[] }
type ImpactMap = { types: Record<string, { label?: string; assets: ImpactAsset[] }>; topics?: { keywords: string[]; assets: ImpactAsset[] }[]; regions: ImpactRegion[] }

const kwRe = new Map<string, RegExp>()
function hasWord(text: string, kw: string) {
  let re = kwRe.get(kw)
  if (!re) { re = new RegExp(`(^|[^\\p{L}\\p{N}])${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu'); kwRe.set(kw, re) }
  return re.test(text)
}
const inBox = (b: ImpactRegion['bbox'], lon: number, lat: number) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]
const area = (b: ImpactRegion['bbox']) => (b[2] - b[0]) * (b[3] - b[1])
/** Регионы события: по координатам (точные события) или по словам в заголовке (новости). Не больше двух, самые узкие первыми. */
function regionsOf(m: ImpactMap | null, ev: { lon: number | null; lat: number | null; title: string; type: EvType }): ImpactRegion[] {
  if (!m?.regions) return []
  if (ev.type !== 'news' && ev.lon != null && ev.lat != null) return m.regions.filter((r) => inBox(r.bbox, ev.lon!, ev.lat!)).sort((a, b) => area(a.bbox) - area(b.bbox)).slice(0, 2)
  return m.regions.filter((r) => r.keywords?.some((k) => hasWord(ev.title, k))).sort((a, b) => area(a.bbox) - area(b.bbox)).slice(0, 2)
}
type ImpactRow = { asset: string; why: string; from: string }
function impactOf(m: ImpactMap | null, ev: Ev, regs: ImpactRegion[]): ImpactRow[] {
  if (!m) return []
  const out: ImpactRow[] = [], seen = new Set<string>()
  const add = (a: ImpactAsset, from: string) => { if (a.types && !a.types.includes(ev.type)) return; if (seen.has(a.asset)) return; seen.add(a.asset); out.push({ asset: a.asset, why: a.why, from }) }
  regs.forEach((r) => r.assets.forEach((a) => add(a, r.name)))
  if (ev.type === 'news') (m.topics ?? []).forEach((t) => { const k = t.keywords.find((w) => hasWord(ev.title, w)); if (k) t.assets.forEach((a) => add(a, 'тема «' + k + '»')) })
  ;(m.types[ev.type]?.assets ?? []).forEach((a) => add(a, TYPES[ev.type].label.toLowerCase()))
  return out
}

/* ---------- источники ---------- */
const USGS_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson'
const EONET_DAYS = 30
const EONET_URL = `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&days=${EONET_DAYS}`
const DEFAULT_Q = '(oil OR sanctions OR strike OR port OR pipeline) sourcelang:english'
const gdeltUrl = (q: string) => `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(q)}&mode=ArtList&format=json&timespan=24h&maxrecords=250&sort=DateDesc`
const IMPACT_URL = import.meta.env.BASE_URL + 'alt/impact-map.json'
const LSQ = 'alt:events:q'

type USGSRaw = { metadata: { generated: number }; features: { id: string; properties: { mag: number | null; place: string | null; time: number; updated: number; url: string; tsunami: number; sig: number; alert: string | null; magType: string; felt: number | null; status: string; type: string }; geometry: { coordinates: [number, number, number] } }[] }
type EonetGeom = { date: string; type: string; coordinates: unknown; magnitudeValue?: number | null; magnitudeUnit?: string | null }
type EonetRaw = { events: { id: string; title: string; description: string | null; link: string; categories: { id: string; title: string }[]; sources: { id: string; url: string }[]; geometry: EonetGeom[] }[] }

function parseUSGS(raw: USGSRaw) {
  if (!raw?.features || !raw.metadata) throw new Error('нет features')
  const list: Ev[] = raw.features.filter((f) => f.properties.mag != null && f.geometry?.coordinates).map((f) => {
    const p = f.properties, [lon, lat, depth] = f.geometry.coordinates
    return {
      id: 'q:' + f.id, type: 'earthquake', time: p.time, title: `M ${p.mag!.toFixed(1)} · ${p.place ?? '—'}`, place: p.place ?? '—', lon, lat,
      power: p.mag, powerText: 'M ' + p.mag!.toFixed(1), src: 'USGS', url: p.url,
      quake: { mag: p.mag!, place: p.place ?? '—', time: p.time, updated: p.updated, depth, url: p.url, tsunami: p.tsunami, sig: p.sig, alert: p.alert, magType: p.magType, felt: p.felt, status: p.status },
    }
  })
  return { gen: raw.metadata.generated, list }
}

/** Центр геометрии EONET: точка или средняя точка первого кольца полигона. */
function geomCenter(g: EonetGeom): [number, number] | null {
  const c = g.coordinates as number[] | number[][][]
  if (g.type === 'Point' && Array.isArray(c) && typeof c[0] === 'number') return [c[0] as number, c[1] as number]
  if (g.type === 'Polygon' && Array.isArray(c[0])) { const ring = (c as number[][][])[0]; if (!ring?.length) return null; return [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length] }
  return null
}
const EONET_TYPE: Record<string, EvType> = { wildfires: 'wildfires', severeStorms: 'severeStorms', volcanoes: 'volcanoes', seaLakeIce: 'seaLakeIce', floods: 'floods' }
function parseEONET(raw: EonetRaw) {
  if (!Array.isArray(raw?.events)) throw new Error('нет events')
  const list: Ev[] = []
  for (const e of raw.events) {
    const cat = e.categories?.[0]
    if (!cat || cat.id === 'earthquakes') continue // землетрясения берём из USGS, без дублей
    const geo = (e.geometry ?? []).filter((g) => g?.date).sort((a, b) => Date.parse(a.date) - Date.parse(b.date))
    const last = geo[geo.length - 1]; if (!last) continue
    const c = geomCenter(last); if (!c) continue
    const mv = last.magnitudeValue ?? null, mu = last.magnitudeUnit ?? null
    const type = EONET_TYPE[cat.id] ?? 'other'
    list.push({
      id: 'e:' + e.id, type, time: Date.parse(last.date), title: e.title, place: e.title, lon: c[0], lat: c[1],
      power: mv, powerText: mv != null ? `${mv.toLocaleString('en-US', { maximumFractionDigits: 1 })} ${mu ?? ''}`.trim() : '—',
      src: 'NASA EONET', url: e.sources?.[0]?.url || e.link,
      natural: { category: cat.id, categoryTitle: cat.title, sources: e.sources ?? [], link: e.link, description: e.description, track: geo.length, magValue: mv, magUnit: mu, firstTime: Date.parse(geo[0].date) },
    })
  }
  return { newest: list.reduce((a, x) => Math.max(a, x.time), 0) || null, list }
}

/** Ответ GDELT DOC: JSON-текст или текстовое сообщение (лимит, ошибка запроса) — его показываем как ошибку. */
function gdeltProblem(t: unknown) {
  const s = String(t ?? '').trim()
  if (s.startsWith('{')) return null
  if (/limit requests/i.test(s)) return 'GDELT ограничивает частоту: не чаще 1 запроса в 5 секунд — повторите чуть позже'
  return 'GDELT отклонил запрос: ' + (s.slice(0, 160) || 'пустой ответ')
}
const gdTime = (s: string) => { const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(s); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : NaN }
function parseGDELT(text: string) {
  let j: { articles?: { url: string; title: string; seendate: string; domain: string; language: string; sourcecountry: string }[] }
  // eslint-disable-next-line no-control-regex
  try { j = JSON.parse(text) } catch { j = JSON.parse(text.replace(/[\u0000-\u001f]+/g, ' ')) }
  const list: Ev[] = (j.articles ?? []).filter((a) => a.url && a.title).map((a) => ({
    id: 'a:' + a.url, type: 'news', time: gdTime(a.seendate), title: a.title.replace(/\s+([,.:;!?])/g, '$1').replace(/\s+/g, ' ').trim(), place: '—', lon: null, lat: null,
    power: null, powerText: '—', src: 'GDELT', url: a.url, article: { domain: a.domain, language: a.language, country: a.sourcecountry, url: a.url },
  }))
  return { newest: list.reduce((m, x) => (Number.isFinite(x.time) ? Math.max(m, x.time) : m), 0) || null, list }
}

const srcStatus = (st: DataState<unknown>): SourceInfo['status'] => (st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok')
const quakeR = (m: number) => 2 + Math.max(0, m) * 1.5
const shortTime = (t: number) => (Number.isFinite(t) ? new Date(t).toISOString().slice(5, 16).replace('T', ' ') : '—')

/* ================================================================ */
export default function Events() {
  const [query, setQuery] = useState(() => { try { return localStorage.getItem(LSQ) || DEFAULT_Q } catch { return DEFAULT_Q } })
  const [draft, setDraft] = useState(query)
  const q = useAltData<USGSRaw, ReturnType<typeof parseUSGS>>(USGS_URL, REFRESH, parseUSGS, { refreshMs: REFRESH })
  const e = useAltData<EonetRaw, ReturnType<typeof parseEONET>>(EONET_URL, REFRESH, parseEONET, { refreshMs: REFRESH, timeoutMs: 40000 })
  const g = useAltData<string, ReturnType<typeof parseGDELT>>(gdeltUrl(query), REFRESH, parseGDELT, { refreshMs: REFRESH, as: 'text', timeoutMs: 45000, validate: gdeltProblem })
  const imp = useAltData<ImpactMap>(IMPACT_URL, 0, (m) => { if (!Array.isArray(m?.regions) || !m.types) throw new Error('нет regions/types'); return m }, { timeoutMs: 15000 })
  const impact = imp.data ?? null

  // GDELT пускает не чаще 1 запроса в 5 с с одного адреса, а лента новостей сайта при открытии тоже ходит в GDELT.
  // Ответ «превышен лимит» приходит без CORS-заголовка, браузер видит его как сбой сети. Поэтому повторяем
  // запрос с паузой (до 12 раз ≈ 1,5 мин), а ошибку показываем только когда попытки кончились.
  const G_TRIES = 12
  const [gTry, setGTry] = useState(0)
  useEffect(() => { setGTry(0) }, [query])
  useEffect(() => {
    if (g.status === 'ok') { if (gTry) setGTry(0); return }
    if (g.status !== 'error' || gTry >= G_TRIES) return
    const t = setTimeout(() => { setGTry((n) => n + 1); g.reload() }, 6500 + Math.random() * 1500)
    return () => clearTimeout(t)
  }, [g.status, gTry]) // eslint-disable-line react-hooks/exhaustive-deps
  const gRetrying = g.status === 'error' && gTry < G_TRIES
  const gErr = g.error && /failed to fetch|networkerror|load failed/i.test(g.error)
    ? 'браузер не получил ответ. Так выглядит превышение лимита GDELT (1 запрос в 5 с): этот ответ GDELT отдаёт без CORS-заголовка, и браузер его блокирует'
    : g.error

  const [off, setOff] = useState<Set<EvType>>(() => new Set())
  const [pick, setPick] = useState<string | null>(null)
  const now = useNow(MIN)

  // новости: регион по упоминанию в заголовке → кольцо в центре региона (один кружок на регион)
  const news = useMemo(() => (g.data?.list ?? []).map((a) => {
    const r = regionsOf(impact, a)[0]
    return { ev: a, region: r ?? null }
  }), [g.data, impact])
  const clusters = useMemo(() => {
    const m = new Map<string, { region: ImpactRegion; items: Ev[] }>()
    news.forEach(({ ev, region }) => { if (!region) return; const c = m.get(region.name) ?? { region, items: [] }; c.items.push(ev); m.set(region.name, c) })
    return m
  }, [news])
  const clusterOf = useMemo(() => { const m = new Map<string, string>(); news.forEach(({ ev, region }) => region && m.set(ev.id, 'n:' + region.name)); return m }, [news])

  const all: Ev[] = useMemo(() => [
    ...(q.data?.list ?? []), ...(e.data?.list ?? []),
    ...news.map(({ ev, region }) => (region ? { ...ev, place: '≈ ' + region.name } : ev)),
  ], [q.data, e.data, news])
  const counts = useMemo(() => { const c = Object.fromEntries(TYPE_ORDER.map((t) => [t, 0])) as Record<EvType, number>; all.forEach((x) => c[x.type]++); return c }, [all])
  const shown = useMemo(() => all.filter((x) => !off.has(x.type)), [all, off])

  const points: MapPoint[] = useMemo(() => {
    const pts: MapPoint[] = []
    shown.forEach((x) => {
      if (x.type === 'news' || x.lon == null || x.lat == null) return
      const r = x.type === 'earthquake' ? quakeR(x.power ?? 0) : x.type === 'severeStorms' ? 5 + Math.min(8, (x.power ?? 0) / 15) : x.type === 'volcanoes' ? 6 : 4.5
      pts.push({ id: x.id, lon: x.lon, lat: x.lat, r, color: TYPES[x.type].color })
    })
    if (!off.has('news')) clusters.forEach((c, name) => { const [lon, lat] = c.region.center ?? [(c.region.bbox[0] + c.region.bbox[2]) / 2, (c.region.bbox[1] + c.region.bbox[3]) / 2]; pts.push({ id: 'n:' + name, lon, lat, r: 5 + 2.2 * Math.sqrt(c.items.length), color: TYPES.news.color, hollow: true }) })
    return pts
  }, [shown, clusters, off])

  const k = useMemo(() => {
    const qs = q.data?.list ?? [], es = e.data?.list ?? [], ns = g.data?.list ?? []
    const q24 = qs.filter((x) => x.time > now - DAY), e24 = es.filter((x) => x.time > now - DAY), n24 = ns.filter((x) => x.time > now - DAY)
    const hourly = Array.from({ length: 24 }, (_, i) => { const a = now - (24 - i) * HOUR, b = a + HOUR; return [...q24, ...e24, ...n24].filter((x) => x.time > a && x.time <= b).length })
    const top = q24.length ? q24.reduce((a, b) => ((b.power ?? 0) > (a.power ?? 0) ? b : a)) : null
    return { total: q24.length + e24.length + n24.length, q24: q24.length, e24: e24.length, n24: n24.length, hourly, top,
      fires: es.filter((x) => x.type === 'wildfires').length, storms: es.filter((x) => x.type === 'severeStorms').length, volc: es.filter((x) => x.type === 'volcanoes').length,
      newsOnMap: news.filter((n) => n.region).length, newsAll: ns.length }
  }, [q.data, e.data, g.data, news, now])

  const cols: Col<Ev>[] = useMemo(() => [
    { key: 'time', label: 'Время UTC', get: (x) => x.time, render: (x) => shortTime(x.time) },
    { key: 'type', label: 'Тип', get: (x) => TYPES[x.type].short, render: (x) => <span className="whitespace-nowrap"><span style={{ color: TYPES[x.type].color }}>{TYPES[x.type].glyph}</span> {TYPES[x.type].short}</span> },
    { key: 'place', label: 'Место', mono: false, get: (x) => (x.type === 'news' ? x.title : x.place), render: (x) => <span className="block max-w-[150px] truncate sm:max-w-[210px] xl:max-w-[175px]" title={x.type === 'news' ? x.title : x.place}>{x.type === 'news' ? x.title : x.place}</span> },
    { key: 'power', label: 'Сила', align: 'r', get: (x) => x.power, render: (x) => x.powerText },
  ], [])

  const reloadAll = () => { q.reload(); e.reload(); g.reload() }
  const submit = (ev: FormEvent) => {
    ev.preventDefault()
    const v = draft.trim(); if (v.length < 3 || v === query) { if (v === query) g.reload(); return }
    setQuery(v); try { localStorage.setItem(LSQ, v) } catch { /* без сохранения */ }
  }
  const toggle = (t: EvType) => setOff((s) => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n })

  const close = useCallback(() => setPick(null), [])
  const sel = pick?.startsWith('n:') ? null : all.find((x) => x.id === pick) ?? null
  const cl = pick?.startsWith('n:') ? clusters.get(pick.slice(2)) ?? null : null
  const mapSel = pick && pick.startsWith('a:') ? clusterOf.get(pick) ?? null : pick

  const loadingAll = q.status === 'loading' && e.status === 'loading'
  const sources: SourceInfo[] = [
    { name: 'USGS · все землетрясения за 24 ч', href: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php', dataTime: q.data?.gen ?? null, fetchedAt: q.fetchedAt, delayNote: 'лента обновляется каждую минуту; событие появляется через ~2–20 мин после толчка', status: srcStatus(q) },
    { name: `NASA EONET · открытые события, обновлялись за ${EONET_DAYS} дней`, href: 'https://eonet.gsfc.nasa.gov', dataTime: e.data?.newest ?? null, fetchedAt: e.fetchedAt, delayNote: 'время = последняя отметка в ленте; источники EONET обновляют события от нескольких часов до суток', status: srcStatus(e) },
    { name: 'GDELT DOC 2.0 · новости за 24 ч', href: 'https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/', dataTime: g.data?.newest ?? null, fetchedAt: g.fetchedAt, delayNote: 'время = самая свежая статья в выдаче; GDELT обновляет индекс каждые 15 мин', status: gRetrying ? 'loading' : srcStatus(g) },
    { name: 'Справочник «что может задеть» · alt/impact-map.json', href: IMPACT_URL, dataTime: null, fetchedAt: imp.fetchedAt, delayNote: 'файл сайта, правится вручную', status: srcStatus(imp) },
  ]

  return (
    <div className="space-y-3">
      <Box title="Events · живая карта мировых событий" right={<><span className="num hidden text-[10px] text-[var(--alt-fg-3)] sm:inline">автообновление 5 мин</span><button type="button" className="alt-btn" onClick={reloadAll}>Обновить</button></>}>
        <div className="space-y-3 p-2 sm:p-3">
          <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
            <label className="alt-cap shrink-0" htmlFor="ev-q">Новости GDELT</label>
            <input id="ev-q" value={draft} onChange={(x) => setDraft(x.target.value)} spellCheck={false}
              className="num min-w-0 flex-1 basis-[260px] border border-[var(--alt-line-2)] bg-[var(--alt-bg)] px-2 py-1.5 text-[12px] text-[var(--alt-fg)] outline-none focus:border-[var(--alt-accent)]" placeholder={DEFAULT_Q} />
            <button type="submit" className="alt-btn">Искать</button>
            {query !== DEFAULT_Q && <button type="button" className="alt-btn" onClick={() => { setDraft(DEFAULT_Q); setQuery(DEFAULT_Q); try { localStorage.removeItem(LSQ) } catch { /* ок */ } }}>Сброс</button>}
          </form>

          {loadingAll ? <Loading what="USGS и NASA EONET" /> : (
            <div className="alt-grid-kpi">
              <KpiTile label="Событий за 24 ч" value={k.total} spark={k.hourly} tone="neutral" sub={`землетр. ${k.q24} · EONET ${k.e24} · новости ${k.n24}`} />
              <KpiTile label="Сильнейшее землетрясение 24 ч" value={k.top ? 'M ' + (k.top.power ?? 0).toFixed(1) : q.status === 'error' ? 'нет данных' : '—'} sub={k.top ? `${fmtDur(now - k.top.time)} назад · ${k.top.place}` : undefined} />
              <KpiTile label="Активные пожары / штормы" value={e.status === 'error' ? 'нет данных' : `${k.fires} / ${k.storms}`} sub={`EONET, открытые · вулканы ${k.volc}`} />
              <KpiTile label="Новости GDELT за 24 ч" value={gRetrying || g.status === 'loading' ? '…' : g.status === 'error' ? 'нет данных' : k.newsAll} sub={g.status === 'ok' ? `на карте ${k.newsOnMap} (≈ по упоминанию региона)` : gRetrying ? `повтор ${gTry + 1}/${G_TRIES}` : undefined} />
            </div>
          )}

          {q.status === 'error' && <ErrorBox source="USGS earthquake feed" error={q.error} onRetry={q.reload} />}
          {e.status === 'error' && <ErrorBox source="NASA EONET" error={e.error} onRetry={e.reload} />}
          {gRetrying && <div className="num border border-[var(--alt-warn)]/40 bg-[var(--alt-warn)]/5 px-3 py-2 text-[11px] text-[var(--alt-warn)]">GDELT пока не ответил ({gErr}). Повторяю запрос через несколько секунд — попытка {gTry + 1} из {G_TRIES}.</div>}
          {g.status === 'error' && !gRetrying && <ErrorBox source="GDELT DOC 2.0 API" error={gErr} onRetry={() => { setGTry(0); g.reload() }} />}
          {imp.status === 'error' && <ErrorBox source="справочник alt/impact-map.json" error={imp.error} onRetry={imp.reload} />}
          {[q, e, g].map((s, i) => <StaleNote key={i} st={s} />)}

          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Фильтр по типу">
            {TYPE_ORDER.filter((t) => counts[t] > 0 || t === 'news').map((t) => (
              <button key={t} type="button" aria-pressed={!off.has(t)} onClick={() => toggle(t)}
                className={'num flex items-center gap-1.5 border px-2 py-1 text-[10.5px] tracking-[0.04em] uppercase ' + (off.has(t) ? 'border-[var(--alt-line)] text-[var(--alt-fg-3)] opacity-60' : 'border-[var(--alt-line-2)] text-[var(--alt-fg-2)]')}>
                <span style={{ color: TYPES[t].color }}>{TYPES[t].glyph}</span>{TYPES[t].label}<span className="text-[var(--alt-fg-3)]">{counts[t]}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,520px)_minmax(0,1fr)]">
            <div className="alt-box order-2 xl:order-1">
              <DataTable rows={shown} cols={cols} rowKey={(x) => x.id} onRow={(x) => setPick(x.id)} selected={pick} initialSort={{ key: 'time', dir: 'desc' }} maxHeight={540} empty={loadingAll ? 'Загрузка…' : 'Нет событий по выбранным фильтрам'} />
            </div>
            <div className="alt-box order-1 xl:order-2">
              <Suspense fallback={<div style={{ height: 540 }}><Loading what="карта" /></div>}>
                <AltMap points={points} onPick={setPick} selected={mapSel} height="clamp(320px, 60vh, 540px)" zoom={typeof window !== 'undefined' && window.innerWidth < 640 ? 0.3 : 1.2} />
              </Suspense>
            </div>
          </div>
          <div className="num flex flex-wrap gap-x-4 gap-y-1 text-[10.5px] text-[var(--alt-fg-3)]">
            {TYPE_ORDER.filter((t) => counts[t] > 0).map((t) => <span key={t}><span style={{ color: TYPES[t].color }}>{TYPES[t].glyph}</span> {TYPES[t].label.toLowerCase()}</span>)}
            <span>· размер точки землетрясения = магнитуда</span>
            <span>· кольцо = новости, привязанные к региону по упоминанию в заголовке (координат у GDELT DOC нет)</span>
          </div>
          <div className="text-[10.5px] leading-relaxed text-[var(--alt-fg-3)]">
            GDELT GEO 2.0 API (новости с координатами) сейчас отключён — сервер GDELT отвечает 404. Поэтому новости берутся из GDELT DOC 2.0 API: это настоящие статьи, но без координат.
          </div>
        </div>
        <div className="px-2 pb-2 sm:px-3"><SourceBar sources={sources} /></div>
      </Box>

      <SidePanel open={!!sel || !!cl} onClose={close}
        title={sel ? sel.title : cl ? `Новости · ${cl.region.name}` : ''}
        subtitle={sel ? `${TYPES[sel.type].label} · ${fmtUTC(sel.time)}` : cl ? `${cl.items.length} стат. за 24 ч · место ≈ по упоминанию в заголовке` : ''}>
        {sel && <EventDetails ev={sel} impact={impact} impStatus={imp.status} />}
        {cl && <ClusterDetails c={cl} impact={impact} onPick={setPick} />}
      </SidePanel>
    </div>
  )
}

/* ---------------- боковая панель ---------------- */
const ext = (href: string, text: ReactNode) => <a href={href} target="_blank" rel="noopener noreferrer" className="alt-acc break-all hover:underline">{text}</a>
const coord = (lon: number | null, lat: number | null) => (lon == null || lat == null ? '—' : `${lat.toFixed(3)}°, ${lon.toFixed(3)}°`)

function EventDetails({ ev, impact, impStatus }: { ev: Ev; impact: ImpactMap | null; impStatus: string }) {
  const regs = regionsOf(impact, ev)
  let rows: [ReactNode, ReactNode][] = []
  if (ev.quake) {
    const x = ev.quake
    rows = [['Магнитуда', `${x.mag.toFixed(1)} ${x.magType ?? ''}`], ['Время (UTC)', fmtUTC(x.time)], ['Место', x.place], ['Координаты (шир., долг.)', coord(ev.lon, ev.lat)], ['Глубина', x.depth.toFixed(1) + ' км'],
      ['Значимость (sig)', x.sig], ['Ощутили (отчёты)', x.felt ?? '—'], ['Цунами-флаг', x.tsunami ? 'да' : 'нет'], ['Уровень PAGER', x.alert ?? '—'], ['Статус', x.status === 'reviewed' ? 'проверено сейсмологом' : 'автоматическая оценка'], ['Обновлено (UTC)', fmtUTC(x.updated)]]
  } else if (ev.natural) {
    const x = ev.natural
    rows = [['Категория', x.categoryTitle], ['Последняя отметка (UTC)', fmtUTC(ev.time)], ['Начало (UTC)', fmtUTC(x.firstTime)], ['Координаты (шир., долг.)', coord(ev.lon, ev.lat)],
      ['Сила', x.magValue != null ? `${x.magValue} ${x.magUnit ?? ''}` : '—'], ['Отметок в треке', x.track], ['Описание', x.description || '—']]
  } else if (ev.article) {
    const x = ev.article
    rows = [['Время (UTC)', fmtUTC(ev.time)], ['Издание', x.domain], ['Страна издания', x.country || '—'], ['Язык', x.language || '—'],
      ['Место события', regs.length ? '≈ ' + regs.map((r) => r.name).join(', ') + ' (по упоминанию в заголовке)' : 'не определено: у GDELT DOC нет координат']]
  }
  return (
    <div>
      <KV rows={rows} />
      <div className="flex flex-wrap gap-2 px-3 py-3">
        {ev.quake && ext(ev.quake.url, <span className="alt-btn inline-block">Карточка события на USGS ↗</span>)}
        {ev.natural && ev.natural.sources.map((s) => <span key={s.url}>{ext(s.url, <span className="alt-btn inline-block">Источник {s.id} ↗</span>)}</span>)}
        {ev.natural && ext(ev.natural.link, <span className="alt-btn inline-block">Запись EONET ↗</span>)}
        {ev.article && ext(ev.article.url, <span className="alt-btn inline-block">Открыть статью ↗</span>)}
      </div>
      <ImpactBlock ev={ev} regs={regs} impact={impact} impStatus={impStatus} />
    </div>
  )
}

function ClusterDetails({ c, impact, onPick }: { c: { region: ImpactRegion; items: Ev[] }; impact: ImpactMap | null; onPick: (id: string) => void }) {
  const items = c.items.slice().sort((a, b) => b.time - a.time)
  const pseudo: Ev = { id: 'n:' + c.region.name, type: 'news', time: Date.now(), title: '', place: c.region.name, lon: null, lat: null, power: null, powerText: '—', src: 'GDELT', url: '' }
  return (
    <div>
      <div className="border-b border-[var(--alt-line)]">
        {items.map((a) => (
          <button key={a.id} type="button" onClick={() => onPick(a.id)} className="block w-full border-t border-[var(--alt-line)] px-3 py-2 text-left hover:bg-[var(--alt-panel-2)]">
            <div className="text-[12.5px] leading-snug text-[var(--alt-fg)]">{a.title}</div>
            <div className="num mt-0.5 text-[10.5px] text-[var(--alt-fg-3)]">{shortTime(a.time)} UTC · {a.article?.domain}</div>
          </button>
        ))}
      </div>
      <ImpactBlock ev={pseudo} regs={[c.region]} impact={impact} impStatus="ok" />
    </div>
  )
}

function ImpactBlock({ ev, regs, impact, impStatus }: { ev: Ev; regs: ImpactRegion[]; impact: ImpactMap | null; impStatus: string }) {
  const rows = impactOf(impact, ev, regs)
  return (
    <div className="border-t border-[var(--alt-line-2)] px-3 py-3">
      <div className="alt-cap mb-2">Что может задеть на рынке</div>
      {impStatus === 'error' ? <div className="text-[12px] text-[var(--alt-down)]">Справочник alt/impact-map.json недоступен.</div>
        : !impact ? <div className="text-[12px] text-[var(--alt-fg-3)]">Загрузка справочника…</div>
        : !rows.length ? <div className="text-[12px] text-[var(--alt-fg-3)]">Для этого типа события и места в справочнике нет записей.</div>
        : (
          <table className="alt-table" style={{ fontSize: 11.5 }}>
            <thead><tr><th style={{ cursor: 'default' }}>Актив</th><th style={{ cursor: 'default' }}>Почему</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.asset} style={{ cursor: 'default' }}>
                <td className="align-top !whitespace-normal text-[var(--alt-fg)]">{r.asset}</td>
                <td className="align-top !whitespace-normal text-[var(--alt-fg-2)]">{r.why}<div className="num mt-0.5 text-[10px] text-[var(--alt-fg-3)]">{r.from}</div></td>
              </tr>))}</tbody>
          </table>
        )}
      {ev.type === 'earthquake' && (ev.power ?? 0) < 5 && rows.length > 0 && <div className="mt-2 text-[11px] text-[var(--alt-fg-3)]">Толчки слабее M5 обычно не сказываются на рынках — здесь показано, что чувствительно в этом регионе.</div>}
      <div className="mt-2 text-[10.5px] leading-relaxed text-[var(--alt-fg-3)]">Справочник исторически чувствительных активов из файла alt/impact-map.json, а не прогноз. Не является инвестиционной рекомендацией.</div>
    </div>
  )
}
