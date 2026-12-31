/**
 * Alt Data → Ships: трафик через ключевые проливы.
 *  • IMF PortWatch (без ключа): публичный ArcGIS REST — слои PortWatch_chokepoints_database (список проливов)
 *    и Daily_Chokepoints_Data (суда в день по типам). Данные по спутниковому AIS, публикуются раз в неделю с задержкой в несколько дней.
 *  • Живые суда: aisstream.io запрещает подключение прямо из браузера (только через свой сервер) и закрывается 31.12.2026,
 *    поэтому на статическом сайте живой слой не подключён — карта говорит это прямо, без подмены данных.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, Loading, SourceBar, StaleNote, fmtPct, toneCls, useAltData, type Col, type SourceInfo } from '../components'
import { useReloadPromise } from '../../lib/refresh'
import { fetchWithCache } from '../fetchWithCache'
import type { MapPoint } from '../AltMap'

const AltMap = lazy(() => import('../AltMap'))

const DAY = 86400000
const ARC = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/'
const CHOKE_URL = ARC + 'PortWatch_chokepoints_database/FeatureServer/0/query?where=1%3D1&outFields=portid,portname,lat,lon,vessel_count_total,industry_top1,industry_top2&returnGeometry=false&f=json'
const DAILY = ARC + 'Daily_Chokepoints_Data/FeatureServer/0/query'
const FIELDS = ['date', 'portid', 'n_total', 'n_tanker', 'n_container', 'n_dry_bulk', 'n_general_cargo', 'n_roro'] as const
const HISTORY_DAYS = 400

/* ---------- названия и масштаб ---------- */
const RU: [RegExp, string, number][] = [
  [/suez/i, 'Суэцкий канал', 8], [/panama/i, 'Панамский канал', 9], [/bosporus|bosphorus/i, 'Босфор', 9.5], [/bab el/i, 'Баб-эль-Мандеб', 8],
  [/malacca/i, 'Малаккский пролив', 6.5], [/hormuz/i, 'Ормузский пролив', 7.5], [/good hope/i, 'Мыс Доброй Надежды', 6], [/gibraltar/i, 'Гибралтар', 8.5],
  [/dover/i, 'Па-де-Кале (Дувр)', 8.5], [/oresund/i, 'Эресунн', 8.5], [/taiwan/i, 'Тайваньский пролив', 6.5], [/korea/i, 'Корейский пролив', 7],
  [/tsugaru/i, 'Сангарский пролив', 8], [/luzon/i, 'Лусонский пролив', 6.5], [/lombok/i, 'Пролив Ломбок', 8.5], [/ombai/i, 'Пролив Омбай', 8],
  [/bohai/i, 'Бохайский пролив', 7.5], [/torres/i, 'Торресов пролив', 7.5], [/sunda/i, 'Зондский пролив', 8], [/makassar/i, 'Макасарский пролив', 6.5],
  [/magellan/i, 'Магелланов пролив', 7], [/yucatan/i, 'Юкатанский пролив', 7], [/windward/i, 'Наветренный пролив', 7.5], [/mona/i, 'Пролив Мона', 8],
  [/balabac/i, 'Пролив Балабак', 8], [/bering/i, 'Берингов пролив', 7], [/mindoro/i, 'Пролив Миндоро', 7.5], [/kerch/i, 'Керченский пролив', 9],
]
const ruName = (en: string) => RU.find(([re]) => re.test(en))?.[1] ?? en
const zoomOf = (en: string) => RU.find(([re]) => re.test(en))?.[2] ?? 7

/* ---------- типы судов (как в PortWatch) ---------- */
const TYPES = [
  { k: 'tanker', label: 'Танкеры', color: '#f97316' },
  { k: 'container', label: 'Контейнеровозы', color: '#38bdf8' },
  { k: 'bulk', label: 'Балкеры (сухогрузы)', color: '#eab308' },
  { k: 'gen', label: 'Ген. грузы', color: '#a78bfa' },
  { k: 'roro', label: 'Ро-ро (автомобили, техника)', color: '#34d399' },
] as const
type TypeKey = (typeof TYPES)[number]['k']

/* ---------- загрузка ---------- */
type ChokeRaw = { features?: { attributes: { portid: string; portname: string; lat: number; lon: number; vessel_count_total: number; industry_top1: string | null; industry_top2: string | null } }[]; error?: { message: string } }
type Choke = { id: string; en: string; name: string; lat: number; lon: number; ind: string[] }
type Row = [string, string, number, number, number, number, number, number]
type Page = { rows: Row[]; more: boolean }

const arcProblem = (j: unknown) => { const e = (j as { error?: { message?: string } })?.error; return e ? 'ArcGIS: ' + (e.message || 'ошибка запроса') : !(j as { features?: unknown })?.features ? 'нет features в ответе' : null }
const pageShrink = (j: unknown): Page => {
  const x = j as { features: { attributes: Record<string, string | number | null> }[]; exceededTransferLimit?: boolean }
  return { rows: x.features.map((f) => FIELDS.map((k, i) => (i < 2 ? String(f.attributes[k] ?? '') : Number(f.attributes[k] ?? 0))) as Row), more: !!x.exceededTransferLimit }
}
const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10)

type Daily = { status: 'loading' | 'ok' | 'error'; rows: Row[]; fetchedAt: number | null; stale: boolean; error?: string }
/** Суточные данные всех проливов за ~400 дней: постранично (ArcGIS отдаёт не больше 10 000 строк), с кэшем. */
function useDaily() {
  const [st, setSt] = useState<Daily>({ status: 'loading', rows: [], fetchedAt: null, stale: false })
  const [tick, setTick] = useState(0), force = useRef(false)
  const reload = useCallback(() => { force.current = true; setTick((x) => x + 1) }, []), done = useReloadPromise(reload)
  useEffect(() => {
    let alive = true
    const f0 = force.current; force.current = false
    const from = isoDay(Date.now() - HISTORY_DAYS * DAY)
    ;(async () => {
      const rows: Row[] = []; let fetchedAt = Infinity, stale = false
      for (let page = 0, off = 0; page < 6; page++) {
        const url = `${DAILY}?where=${encodeURIComponent(`date >= DATE '${from}'`)}&outFields=${FIELDS.join(',')}&orderByFields=${encodeURIComponent('date,ObjectId')}&resultOffset=${off}&resultRecordCount=5000&f=json`
        const r = await fetchWithCache<Page>(url, 6 * 3600000, { timeoutMs: 40000, validate: arcProblem, shrink: pageShrink, force: f0 })
        rows.push(...r.data.rows); fetchedAt = Math.min(fetchedAt, r.fetchedAt); stale ||= r.stale
        if (!r.data.more || !r.data.rows.length) break
        off += r.data.rows.length
      }
      done(!stale)
      if (alive) setSt({ status: 'ok', rows, fetchedAt: Number.isFinite(fetchedAt) ? fetchedAt : null, stale })
    })().catch((e: Error) => { done(false); if (alive) setSt({ status: 'error', rows: [], fetchedAt: null, stale: false, error: /failed to fetch/i.test(e.message) ? 'сеть недоступна' : e.message }) })
    return () => { alive = false }
  }, [tick])
  return { ...st, reload }
}

/* ---------- расчёты по проливу ---------- */
type Stat = Choke & {
  dates: string[]; total: number[]; types: Record<TypeKey, number[]>
  last: number | null; lastDate: string | null; avg7: number | null; avg365: number | null; dev: number | null; spark: number[]
  types7: Record<TypeKey, number>; typesYearShare: Record<TypeKey, number>
}
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null)

function buildStats(chokes: Choke[], rows: Row[]): Stat[] {
  const by = new Map<string, Row[]>()
  rows.forEach((r) => { const a = by.get(r[1]); if (a) a.push(r); else by.set(r[1], [r]) })
  return chokes.map((c) => {
    const rs = (by.get(c.id) ?? []).slice().sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    const dates = rs.map((r) => r[0]), total = rs.map((r) => r[2])
    const types: Record<TypeKey, number[]> = { tanker: rs.map((r) => r[3]), container: rs.map((r) => r[4]), bulk: rs.map((r) => r[5]), gen: rs.map((r) => r[6]), roro: rs.map((r) => r[7]) }
    const n = total.length
    const avg7 = mean(total.slice(-7)), avg365 = mean(total.slice(-365))
    const sum = (a: number[]) => a.reduce((s, x) => s + x, 0)
    const types7 = Object.fromEntries(TYPES.map((t) => [t.k, sum(types[t.k].slice(-7))])) as Record<TypeKey, number>
    const yearAll = TYPES.reduce((s, t) => s + sum(types[t.k].slice(-365)), 0)
    const typesYearShare = Object.fromEntries(TYPES.map((t) => [t.k, yearAll ? sum(types[t.k].slice(-365)) / yearAll : 0])) as Record<TypeKey, number>
    return {
      ...c, dates, total, types, last: n ? total[n - 1] : null, lastDate: n ? dates[n - 1] : null, avg7, avg365,
      dev: avg7 != null && avg365 ? avg7 / avg365 - 1 : null, spark: total.slice(-90), types7, typesYearShare,
    }
  })
}

/* ================================================================ */
const LSP = 'alt:ships:pick'
export default function Ships() {
  const ch = useAltData<ChokeRaw, Choke[]>(CHOKE_URL, 7 * DAY, (raw) => {
    if (raw.error) throw new Error(raw.error.message); if (!raw.features?.length) throw new Error('пустой список проливов')
    return raw.features.map(({ attributes: a }) => ({ id: a.portid, en: a.portname, name: ruName(a.portname), lat: a.lat, lon: a.lon, ind: [a.industry_top1, a.industry_top2].filter(Boolean) as string[] }))
  }, { timeoutMs: 30000 })
  const daily = useDaily()
  const stats = useMemo(() => (ch.data && daily.rows.length ? buildStats(ch.data, daily.rows) : []), [ch.data, daily.rows])
  const lastDate = useMemo(() => stats.reduce<string | null>((m, s) => (s.lastDate && (!m || s.lastDate > m) ? s.lastDate : m), null), [stats])

  const [pick, setPick] = useState<string | null>(() => { try { return localStorage.getItem(LSP) || 'chokepoint6' } catch { return 'chokepoint6' } })
  const [focus, setFocus] = useState<{ lon: number; lat: number; zoom: number } | null>(null)
  const sel = stats.find((s) => s.id === pick) ?? null
  const choose = useCallback((id: string, fly = true) => {
    setPick(id); try { localStorage.setItem(LSP, id) } catch { /* без сохранения */ }
    const c = ch.data?.find((x) => x.id === id)
    if (c && fly) setFocus({ lon: c.lon, lat: c.lat, zoom: zoomOf(c.en) })
  }, [ch.data])

  const points: MapPoint[] = useMemo(() => stats.map((s) => ({
    id: s.id, lon: s.lon, lat: s.lat, r: 4 + Math.sqrt(s.avg7 ?? 0) * 0.9,
    color: s.dev == null ? '#94a3b8' : s.dev <= -0.15 ? '#ef4444' : s.dev >= 0.15 ? '#22c55e' : '#38bdf8',
  })), [stats])

  const cols: Col<Stat>[] = useMemo(() => [
    { key: 'name', label: 'Пролив', mono: false, get: (s) => s.name, render: (s) => <span className="block max-w-[150px] truncate" title={s.en}>{s.name}</span> },
    { key: 'last', label: 'Судов/день', align: 'r', title: 'Транзиты за последний день в данных', get: (s) => s.last },
    { key: 'avg7', label: '7д ср.', align: 'r', title: 'Среднее за последние 7 дней', get: (s) => s.avg7, render: (s) => (s.avg7 == null ? '—' : s.avg7.toFixed(0)) },
    { key: 'dev', label: 'к году', align: 'r', title: 'Среднее за 7 дней к среднему за 365 дней', get: (s) => s.dev, render: (s) => <span className={toneCls(s.dev)}>{fmtPct(s.dev, 0)}</span> },
    { key: 'spark', label: '90 дн.', spark: (s) => s.spark },
  ], [])

  const tot = useMemo(() => {
    if (!stats.length || !lastDate) return null
    const sumAt = (d: string) => stats.reduce((a, s) => { const i = s.dates.lastIndexOf(d); return a + (i >= 0 ? s.total[i] : 0) }, 0)
    const all = stats[0].dates.slice(-365)
    const yearAvg = mean(all.map(sumAt))
    const lastSum = sumAt(lastDate)
    return { lastSum, dev: yearAvg ? lastSum / yearAvg - 1 : null, below: stats.filter((s) => (s.dev ?? 0) <= -0.15).length }
  }, [stats, lastDate])

  const loading = ch.status === 'loading' || daily.status === 'loading'
  const src: SourceInfo[] = [
    { name: 'IMF PortWatch · Daily Chokepoints Data (ArcGIS REST)', href: 'https://portwatch.imf.org/pages/chokepoints', dataTime: lastDate ? Date.parse(lastDate + 'T23:59:59Z') : null, fetchedAt: daily.fetchedAt, delayNote: 'суточные транзиты по спутниковому AIS; IMF публикует раз в неделю, задержка обычно 4–10 дней', status: daily.status === 'error' ? 'error' : daily.stale ? 'stale' : daily.status === 'loading' ? 'loading' : 'ok' },
    { name: 'Живые позиции судов (aisstream.io)', href: 'https://aisstream.io/documentation', dataTime: null, delayNote: 'не подключено: сервис запрещает прямое подключение из браузера и закрывается 31.12.2026', status: 'planned' },
  ]

  const aisOverlay = (
    <div className="pointer-events-none absolute bottom-9 left-2 z-[2] max-w-[min(330px,62%)] border border-[var(--alt-line-2)] bg-[rgba(7,8,11,0.86)] px-2.5 py-1.5 text-[10.5px] leading-snug text-[var(--alt-fg-2)]">
      <span className="text-[var(--alt-warn)]">Живые суда не подключены.</span> aisstream.io не разрешает подключение прямо из браузера и закрывается 31.12.2026. Точки — проливы PortWatch.
    </div>
  )

  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Судов в зоне видимости" value="—" sub="нужен живой AIS (см. карту)" />
        <KpiTile label="Танкеров" value="—" sub="нужен живой AIS" />
        <KpiTile label="На ходу" value="—" sub="нужен живой AIS" />
        <KpiTile label={`Транзитов за ${lastDate ? lastDate.slice(8, 10) + '.' + lastDate.slice(5, 7) : 'день'} · все проливы`} value={tot ? tot.lastSum.toLocaleString('ru-RU') : loading ? '…' : '—'} change={tot?.dev ?? undefined} changeLabel="к ср. за год" sub={tot ? `ниже нормы (−15%+): ${tot.below}` : undefined} />
      </div>

      {ch.status === 'error' && <ErrorBox source="IMF PortWatch · список проливов" error={ch.error} onRetry={ch.reload} />}
      {daily.status === 'error' && <ErrorBox source="IMF PortWatch · суточные данные" error={daily.error} onRetry={daily.reload} />}
      {daily.stale && <StaleNote st={daily} />}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,430px)_minmax(0,1fr)_minmax(0,380px)]">
        <Box title="Проливы · PortWatch" className="order-2 xl:order-1">
          {loading && !stats.length ? <Loading what="PortWatch" /> : (
            <DataTable rows={stats} cols={cols} rowKey={(s) => s.id} onRow={(s) => choose(s.id)} selected={pick} initialSort={{ key: 'avg7', dir: 'desc' }} maxHeight={620} />
          )}
        </Box>
        <div className="alt-box order-1 min-w-0 xl:order-2">
          <Suspense fallback={<div style={{ height: 620 }}><Loading what="карта" /></div>}>
            <AltMap points={points} onPick={(id) => choose(id)} selected={pick} height="clamp(320px, 62vh, 660px)" baseKey="alt:basemap:ships" defaultBase="sat" focus={focus}
              zoom={typeof window !== 'undefined' && window.innerWidth < 640 ? 0.3 : 1.1} overlay={aisOverlay} />
          </Suspense>
          <div className="num flex flex-wrap gap-x-3 gap-y-1 px-2.5 py-1.5 text-[10px] text-[var(--alt-fg-3)]">
            <span><span style={{ color: '#ef4444' }}>●</span> ниже среднего за год на 15%+</span><span><span style={{ color: '#38bdf8' }}>●</span> около нормы</span><span><span style={{ color: '#22c55e' }}>●</span> выше на 15%+</span><span>· размер — судов в день (7д ср.) · клик — зум и панель справа</span>
          </div>
        </div>
        <div className="order-3 min-w-0">{sel ? <ChokePanel s={sel} /> : <Box title="Пролив"><div className="px-3 py-6 text-[12px] text-[var(--alt-fg-3)]">{loading ? 'Загрузка…' : 'Выберите пролив в таблице или на карте.'}</div></Box>}</div>
      </div>
      <SourceBar sources={src} />
    </div>
  )
}

/* ---------------- панель пролива ---------------- */
function ChokePanel({ s }: { s: Stat }) {
  const lastDev = s.last != null && s.avg365 ? s.last / s.avg365 - 1 : null
  const yr = { dates: s.dates.slice(-365), total: s.total.slice(-365) }
  const ma7 = yr.total.map((_, i) => { const a = s.total.slice(Math.max(0, s.total.length - 365 + i - 6), s.total.length - 365 + i + 1); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN })
  const sum7 = TYPES.reduce((a, t) => a + s.types7[t.k], 0)
  const maxT = Math.max(1, ...TYPES.map((t) => s.types7[t.k]))
  return (
    <Box title={<span>{s.name} <span className="text-[var(--alt-fg-3)]">· {s.en}</span></span>}>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        <div className="border-r border-[var(--alt-line)] px-3 py-2.5"><div className="alt-cap">Судов {s.lastDate ? s.lastDate.slice(8, 10) + '.' + s.lastDate.slice(5, 7) : ''}</div><div className="num mt-1 text-[22px] leading-none text-[var(--alt-fg)]">{s.last ?? '—'}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">последний день в данных</div></div>
        <div className="border-r border-[var(--alt-line)] px-3 py-2.5"><div className="alt-cap">Среднее 1 год</div><div className="num mt-1 text-[22px] leading-none text-[var(--alt-fg)]">{s.avg365 == null ? '—' : s.avg365.toFixed(1)}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">7д ср.: {s.avg7 == null ? '—' : s.avg7.toFixed(1)}</div></div>
        <div className="px-3 py-2.5"><div className="alt-cap">Отклонение</div><div className={'num mt-1 text-[26px] leading-none font-medium ' + toneCls(s.dev)}>{fmtPct(s.dev, 0)}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">7 дней к году · день: <span className={toneCls(lastDev)}>{fmtPct(lastDev, 0)}</span></div></div>
      </div>
      <div className="px-3 pt-2.5"><div className="alt-cap">Судов в день · 365 дней</div></div>
      <DayChart dates={yr.dates} values={yr.total} ma={ma7} avg={s.avg365} />
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5">
        <div className="alt-cap mb-2">По типам · последние 7 дней ({sum7} транзитов)</div>
        {TYPES.map((t) => {
          const v = s.types7[t.k], share = sum7 ? v / sum7 : 0, d = share - s.typesYearShare[t.k]
          return (
            <div key={t.k} className="mb-1.5 grid grid-cols-[112px_minmax(0,1fr)_74px] items-center gap-2 text-[11px]">
              <span className="truncate text-[var(--alt-fg-2)]" title={t.label}><span style={{ color: t.color }}>■</span> {t.label}</span>
              <span className="h-[10px] bg-[var(--alt-panel-2)]"><span className="block h-full" style={{ width: `${(v / maxT) * 100}%`, background: t.color, opacity: 0.85 }} /></span>
              <span className="num text-right text-[var(--alt-fg)]">{v} <span className="text-[10px] text-[var(--alt-fg-3)]">{(share * 100).toFixed(0)}%</span></span>
              <span className="col-span-3 -mt-1 pl-[120px] text-[9.5px] text-[var(--alt-fg-3)] num">доля за год {(s.typesYearShare[t.k] * 100).toFixed(0)}% · сейчас <span className={toneCls(Math.abs(d) < 0.005 ? 0 : d)}>{d >= 0 ? '+' : ''}{(d * 100).toFixed(0)} п.п.</span></span>
            </div>
          )
        })}
        {s.ind.length > 0 && <div className="mt-2 text-[10.5px] text-[var(--alt-fg-3)]">Главные грузы через пролив (PortWatch): {s.ind.join(', ')}</div>}
        <div className="mt-2 text-[10px] leading-relaxed text-[var(--alt-fg-3)]">Транзиты считает IMF PortWatch по спутниковым AIS-сигналам. Не является инвестиционной рекомендацией.</div>
      </div>
    </Box>
  )
}

/** Линия «судов в день» за год + 7-дневное среднее + уровень среднего за год. Наведение — значение дня. */
function DayChart({ dates, values, ma, avg }: { dates: string[]; values: number[]; ma: number[]; avg: number | null }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  const H = 150, pl = 30, pr = 8, pt = 8, pb = 18
  const n = values.length
  if (n < 2) return <div ref={wrap} className="px-3 py-6 text-[11px] text-[var(--alt-fg-3)]">Мало данных для графика</div>
  const hi = Math.max(1, ...values) * 1.08
  const x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr), y = (v: number) => pt + (1 - v / hi) * (H - pt - pb)
  const path = (a: number[]) => a.map((v, i) => (Number.isFinite(v) ? `${i && Number.isFinite(a[i - 1]) ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}` : '')).join('')
  const ticks = [0, hi / 2, hi].map((v) => Math.round(v))
  const months = dates.map((d, i) => ({ d, i })).filter(({ d }, i) => i > 0 && d.slice(8, 10) === '01').filter((_, j, a) => a.length <= 6 || j % 2 === 0)
  const onMove = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (n - 1)); setHover(Math.max(0, Math.min(n - 1, i))) }
  return (
    <div ref={wrap} className="relative px-1">
      <svg width={w} height={H} onPointerMove={onMove} onPointerLeave={() => setHover(null)} className="block touch-none select-none">
        {ticks.map((t) => <g key={t}><line x1={pl} x2={w - pr} y1={y(t)} y2={y(t)} stroke="var(--alt-line)" /><text x={pl - 4} y={y(t) + 3} textAnchor="end" fontSize={9} fill="var(--alt-fg-3)" className="num">{t}</text></g>)}
        {months.map(({ d, i }) => <text key={d} x={x(i)} y={H - 4} fontSize={9} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{d.slice(5, 7)}.{d.slice(2, 4)}</text>)}
        {avg != null && <><line x1={pl} x2={w - pr} y1={y(avg)} y2={y(avg)} stroke="var(--alt-fg-3)" strokeDasharray="3 3" /><text x={w - pr} y={y(avg) - 3} fontSize={9} textAnchor="end" fill="var(--alt-fg-3)">ср. за год</text></>}
        <path d={path(values)} fill="none" stroke="var(--alt-accent)" strokeOpacity={0.35} strokeWidth={1} />
        <path d={path(ma)} fill="none" stroke="var(--alt-accent)" strokeWidth={2} />
        {hover != null && <><line x1={x(hover)} x2={x(hover)} y1={pt} y2={H - pb} stroke="var(--alt-fg-3)" /><circle cx={x(hover)} cy={y(values[hover])} r={3} fill="var(--alt-accent)" stroke="var(--alt-bg)" strokeWidth={2} /></>}
      </svg>
      {hover != null && (
        <div className="num pointer-events-none absolute top-1 border border-[var(--alt-line-2)] bg-[var(--alt-panel)] px-2 py-1 text-[10.5px] text-[var(--alt-fg)]" style={{ left: Math.min(w - 130, Math.max(0, x(hover) + 8)) }}>
          {dates[hover]} · {values[hover]} суд.<br /><span className="text-[var(--alt-fg-3)]">7д ср. {Number.isFinite(ma[hover]) ? ma[hover].toFixed(1) : '—'}</span>
        </div>
      )}
      <div className="num flex gap-3 px-2 pb-1 text-[9.5px] text-[var(--alt-fg-3)]"><span><span className="alt-acc">━</span> 7д среднее</span><span><span className="alt-acc opacity-40">━</span> по дням</span><span>┄ среднее за год</span></div>
    </div>
  )
}
