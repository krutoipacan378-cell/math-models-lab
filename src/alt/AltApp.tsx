/** Раздел «Alt Data»: терминал альтернативных данных. Маршруты #/alt и #/alt/<раздел>. */
import './alt.css'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Box, DataTable, ErrorBox, KeyGate, KpiTile, KV, Loading, SidePanel, SourceBar, StaleNote, fmtDur, fmtNum, fmtPct, fmtUTC, toneCls, useAltData, useNow, type Col, type DataState, type SourceInfo } from './components'
import { KEY_DOCS, hasKey, type KeyName } from './config'
import type { MapPoint } from './AltMap'
import { RefreshButton } from '../components/RefreshButton'
import { useSeriesMany, type Series } from '../lib/marketData'
import { assetById } from '../lib/assets'

const AltMap = lazy(() => import('./AltMap'))
const EventsScreen = lazy(() => import('./screens/EventsHub'))
const TopNews = lazy(() => import('./screens/News'))
const ShipsScreen = lazy(() => import('./screens/Ships'))
const OrbitScreen = lazy(() => import('./screens/Orbit'))
const AttentionScreen = lazy(() => import('./screens/Attention'))
const PredictionScreen = lazy(() => import('./screens/Prediction'))
const JetsScreen = lazy(() => import('./screens/Jets'))
const PowerScreen = lazy(() => import('./screens/Power'))
const InsidersScreen = lazy(() => import('./screens/Insiders'))
const PositioningScreen = lazy(() => import('./screens/Positioning'))

type Section = { id: string; label: string; title: string; about: string; sources: { name: string; href: string; note: string }[]; keys?: KeyName[]; ready?: boolean }
export const SECTIONS: Section[] = [
  { id: 'events', label: 'События', title: 'События мира', about: 'Новости, которые двигают рынок (захваты судов, санкции, удары, ставки), и природные события — на карте и в ленте.', sources: [{ name: 'USGS', href: 'https://earthquake.usgs.gov', note: 'без ключа' }, { name: 'NASA EONET', href: 'https://eonet.gsfc.nasa.gov', note: 'без ключа' }, { name: 'GDELT DOC 2.0', href: 'https://www.gdeltproject.org', note: 'без ключа' }], ready: true },
  { id: 'ships', label: 'Суда', title: 'Суда и проливы', about: 'Трафик через ключевые проливы: суда в день, отклонение от нормы, типы судов.', sources: [{ name: 'IMF PortWatch', href: 'https://portwatch.imf.org', note: 'без ключа, раз в неделю' }], ready: true },
  { id: 'jets', label: 'Авиация', title: 'Авиация и бизнес-джеты', about: 'Пассажиры аэропортов США по дням, рейсы Европы и аэропорты бизнес-авиации: сравнение с прошлым годом.', sources: [{ name: 'TSA', href: 'https://www.tsa.gov/travel/passenger-volumes', note: 'без ключа, по будням' }, { name: 'EUROCONTROL', href: 'https://ansperformance.eu/data/', note: 'без ключа, раз в месяц' }], ready: true },
  { id: 'orbit', label: 'Спутники', title: 'Спутники', about: 'Где спутники пролетают сейчас и когда пройдут над проливами, портами и хранилищами нефти.', sources: [{ name: 'CelesTrak', href: 'https://celestrak.org', note: 'орбиты обновляются несколько раз в сутки, без ключа' }], ready: true },
  { id: 'positioning', label: 'Позиции', title: 'Позиционирование (COT)', about: 'Нетто-позиции крупных спекулянтов и хеджеров по фьючерсам.', sources: [{ name: 'CFTC Commitments of Traders', href: 'https://publicreporting.cftc.gov', note: 'еженедельно, данные на вторник, без ключа' }], ready: true },
  { id: 'prediction', label: 'Предсказания', title: 'Рынки предсказаний', about: 'Вероятности событий по ставкам на игровые деньги: ФРС, рецессия, S&P 500, крипта, геополитика.', sources: [{ name: 'Manifold', href: 'https://manifold.markets', note: 'игровые деньги, без ключа, реальное время' }], ready: true },
  { id: 'attention', label: 'Внимание', title: 'Внимание публики', about: 'Просмотры статей Википедии по компаниям и темам как прокси интереса.', sources: [{ name: 'Wikimedia Pageviews API', href: 'https://wikimedia.org/api/rest_v1/', note: 'дневные данные, задержка ~1 сутки, без ключа' }], ready: true },
  { id: 'insiders', label: 'Инсайдеры', title: 'Сделки инсайдеров', about: 'Покупки и продажи акций менеджментом (Form 4).', sources: [{ name: 'Yahoo Finance (формы SEC)', href: 'https://finance.yahoo.com', note: 'без ключа, раз в день' }], ready: true },
  { id: 'power', label: 'Энергия', title: 'Электроэнергия', about: 'Выработка и спрос на электроэнергию в США по регионам и видам топлива.', sources: [{ name: 'U.S. EIA · EIA-930', href: 'https://www.eia.gov/electricity/gridmonitor/', note: 'без ключа, раз в день' }], ready: true },
]

const GLYPH: Record<string, string> = {
  overview: 'M2.5 2.5h4.5v4.5H2.5zM9 2.5h4.5v4.5H9zM2.5 9h4.5v4.5H2.5zM9 9h4.5v4.5H9z', events: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12ZM2 8h12M8 2c2.2 2 2.2 10 0 12M8 2c-2.2 2-2.2 10 0 12', ships: 'M2 10h12l-1.6 3.5H3.6zM4.5 10V6.5h7V10M8 6.5v-4',
  jets: 'M8 1.8v12.4M8 6 1.8 9.6M8 6l6.2 3.6M8 11.6l-2.6 2M8 11.6l2.6 2', orbit: 'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM2.6 11.6c-1.8-2.4 7-9.6 10.3-7.5 2.6 2.4-7.4 10-10.3 7.5Z', positioning: 'M3 13.5V8M6.3 13.5v-11M9.6 13.5V6M13 13.5v-4',
  prediction: 'M2.5 11a5.5 5.5 0 0 1 11 0M8 11l2.6-3.6M1.8 13.5h12.4', attention: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8ZM8 9.8a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6Z', insiders: 'M8 7.5A2.6 2.6 0 1 0 8 2.3a2.6 2.6 0 0 0 0 5.2ZM2.8 13.7c.5-2.6 2.6-4 5.2-4s4.700 1.400 5.200 4', power: 'M9 1.800 3.500 9H7.500L7 14.200 12.500 7H8.500z',
}
const Glyph = ({ id }: { id: string }) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={GLYPH[id]} /></svg>

export default function AltApp({ sub }: { sub: string }) {
  const sec = SECTIONS.find((s) => s.id === sub), nav = useRef<HTMLElement>(null)
  // на телефоне выбранный раздел всегда виден в строке разделов
  useEffect(() => { const n = nav.current, a = n?.querySelector<HTMLElement>('[aria-current]'); if (n && a) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2 }, [sub])
  return (
    <div className="alt-root">
      <nav className="alt-tabs" aria-label="Разделы Alt Data" ref={nav}>
        <a href="#/alt" className="alt-tab" aria-current={!sec ? 'page' : undefined}><Glyph id="overview" />Обзор</a>
        {SECTIONS.map((s) => <a key={s.id} href={'#/alt/' + s.id} className="alt-tab" title={s.title} aria-current={sec?.id === s.id ? 'page' : undefined}><Glyph id={s.id} />{s.label}{!s.ready && <span className="soon">скоро</span>}</a>)}
      </nav>
      <div className="alt-page">
        <div className="alt-top">
          <div><h1>{sec?.title ?? 'Альтернативные данные'}</h1><p>{sec?.about ?? 'Новости, суда, самолёты, спутники, позиции фондов и сделки инсайдеров. Только реальные публичные источники.'}</p></div>
          {sec?.id !== 'orbit' && <RefreshButton key={sec?.id ?? ''} alt />}
        </div>
        {sec?.id === 'events' ? <Suspense fallback={<Loading what="события" />}><EventsScreen /></Suspense> : sec?.id === 'ships' ? <Suspense fallback={<Loading what="суда" />}><ShipsScreen /></Suspense> : sec?.id === 'orbit' ? <Suspense fallback={<Loading what="спутники" />}><OrbitScreen /></Suspense> : sec?.id === 'attention' ? <Suspense fallback={<Loading what="внимание" />}><AttentionScreen /></Suspense> : sec?.id === 'prediction' ? <Suspense fallback={<Loading what="предсказания" />}><PredictionScreen /></Suspense> : sec?.id === 'jets' ? <Suspense fallback={<Loading what="авиация" />}><JetsScreen /></Suspense> : sec?.id === 'power' ? <Suspense fallback={<Loading what="энергия" />}><PowerScreen /></Suspense> : sec?.id === 'insiders' ? <Suspense fallback={<Loading what="инсайдеры" />}><InsidersScreen /></Suspense> : sec?.id === 'positioning' ? <Suspense fallback={<Loading what="позиции" />}><PositioningScreen /></Suspense> : sec ? <ComingSoon s={sec} /> : sub && sub !== 'overview' ? <div className="py-10 text-center text-[var(--alt-fg-2)]">Раздел не найден. <a href="#/alt" className="alt-link">Обзор</a></div> : <Overview />}
      </div>
    </div>
  )
}

/* ---------------- заглушка «coming soon» ---------------- */
function ComingSoon({ s }: { s: Section }) {
  return (
    <>
      <Box title={s.title} right={<span className="num text-[13px] text-[var(--alt-warn)]">В разработке</span>}>
        <div className="px-4 py-5">
          <div className="max-w-[640px] text-[13px] leading-relaxed text-[var(--alt-fg-2)]">{s.about}</div>
          <div className="alt-cap mt-4 mb-1.5">Планируемый источник</div>
          {s.sources.map((x) => <div key={x.name} className="num text-[13px]"><a href={x.href} target="_blank" rel="noopener noreferrer" className="alt-acc hover:underline">{x.name}</a> <span className="text-[var(--alt-fg-3)]">· {x.note}</span></div>)}
          {s.keys?.length ? <div className="mt-4"><div className="alt-cap mb-1.5">Ключ API</div><KeyGate keys={s.keys}><div className="num text-[13px] alt-up">✓ ключ задан в config.js — экран будет работать, когда раздел будет готов</div></KeyGate></div> : null}
          <div className="mt-4 text-[13px] text-[var(--alt-fg-3)]">Экран в разработке. Данных нет — поэтому ничего не показано (никаких выдуманных цифр).</div>
        </div>
      </Box>
      <SourceBar sources={s.sources.map((x) => ({ name: x.name, href: x.href, delayNote: x.note, status: 'planned' }))} />
    </>
  )
}

/* ---------------- Overview: проверка основы на реальных данных без ключей ---------------- */
type Quake = { id: string; mag: number; place: string; time: number; updated: number; depth: number; lon: number; lat: number; url: string; tsunami: number; sig: number; alert: string | null; type: string; magType: string; felt: number | null }
type USGS = { metadata: { generated: number; title: string; count: number }; features: { id: string; properties: { mag: number | null; place: string | null; time: number; updated: number; url: string; tsunami: number; sig: number; alert: string | null; type: string; magType: string; felt: number | null }; geometry: { coordinates: [number, number, number] } }[] }
const USGS_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week.geojson'
const DAY = 86400000

/** сильнее толчок — ярче точка (размер на карте тоже растёт) */
const magColor = (m: number) => (m >= 6 ? 'var(--r8)' : m >= 5 ? 'var(--r6)' : m >= 4 ? 'var(--r5)' : 'var(--r3)')

function Overview() {
  const q = useAltData<USGS, { gen: number; list: Quake[] }>(USGS_URL, 5 * 60000, (raw) => {
    if (!raw?.features || !raw.metadata) throw new Error('нет features')
    return {
      gen: raw.metadata.generated,
      list: raw.features.filter((f) => f.properties.mag != null && f.geometry?.coordinates).map((f) => ({
        id: f.id, mag: f.properties.mag!, place: f.properties.place ?? '—', time: f.properties.time, updated: f.properties.updated, url: f.properties.url,
        tsunami: f.properties.tsunami, sig: f.properties.sig, alert: f.properties.alert, type: f.properties.type, magType: f.properties.magType, felt: f.properties.felt,
        lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], depth: f.geometry.coordinates[2],
      })),
    }
  }, { refreshMs: 5 * 60000 })
  const [pick, setPick] = useState<string | null>(null)
  const quake = q.data?.list.find((x) => x.id === pick) ?? null
  const close = useCallback(() => setPick(null), [])

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Suspense fallback={<Loading what="новости" />}><TopNews top /></Suspense>
      <nav className="alt-doors" aria-label="Разделы">{SECTIONS.map((s) => <a key={s.id} href={'#/alt/' + s.id}><span><Glyph id={s.id} /></span><b>{s.title}</b><p>{s.about}</p></a>)}</nav>
      <MarketsBlock />
      <QuakeBlock st={q} pick={pick} setPick={setPick} />
      <KeysBlock />
      <SidePanel open={!!quake} onClose={close} title={quake ? `M ${quake.mag.toFixed(1)} · ${quake.place}` : ''} subtitle={quake ? fmtUTC(quake.time) : ''}>
        {quake && <QuakeDetails x={quake} />}
      </SidePanel>
    </div>
  )
}

function QuakeBlock({ st, pick, setPick }: { st: DataState<{ gen: number; list: Quake[] }>; pick: string | null; setPick: (id: string | null) => void }) {
  const now = useNow(60000)
  const list = st.data?.list ?? []
  const k = useMemo(() => {
    if (!list.length) return null
    const last24 = list.filter((x) => x.time > now - DAY), prev24 = list.filter((x) => x.time <= now - DAY && x.time > now - 2 * DAY)
    const days = Array.from({ length: 7 }, (_, i) => { const a = now - (7 - i) * DAY, b = a + DAY; return list.filter((x) => x.time > a && x.time <= b) })
    const strong = list.filter((x) => x.mag >= 4.5)
    const top = list.reduce((a, b) => (b.mag > a.mag ? b : a))
    const latest = list.reduce((a, b) => (b.time > a.time ? b : a))
    return {
      n24: last24.length, ch24: prev24.length ? last24.length / prev24.length - 1 : null, spark24: days.map((d) => d.length),
      n45: strong.length, spark45: days.map((d) => d.filter((x) => x.mag >= 4.5).length),
      top, latest, depthMed: list.map((x) => x.depth).sort((a, b) => a - b)[Math.floor(list.length / 2)], sparkMax: days.map((d) => (d.length ? Math.max(...d.map((x) => x.mag)) : NaN)),
    }
  }, [list, now])
  const points: MapPoint[] = useMemo(() => list.map((x) => ({ id: x.id, lon: x.lon, lat: x.lat, r: Math.max(2.5, (x.mag - 2) * 2.6), color: magColor(x.mag) })), [list])
  const cols: Col<Quake>[] = useMemo(() => [
    { key: 'time', label: 'Время UTC', get: (x) => x.time, render: (x) => fmtUTC(x.time, false).replace(' UTC', '') },
    { key: 'mag', label: 'M', align: 'r', get: (x) => x.mag, render: (x) => <span className={x.mag >= 5 ? 'font-semibold' : ''}>{x.mag.toFixed(1)}</span> },
    { key: 'depth', label: 'Глуб., км', align: 'r', get: (x) => x.depth, render: (x) => x.depth.toFixed(0) },
    { key: 'place', label: 'Место', get: (x) => x.place, mono: false, render: (x) => <span className="block max-w-[215px] truncate" title={x.place}>{x.place}</span> },
  ], [])
  const src: SourceInfo = { name: 'USGS Earthquake Hazards Program · M2.5+ за 7 дней', href: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php', dataTime: st.data?.gen ?? null, fetchedAt: st.fetchedAt, delayNote: 'лента USGS обновляется каждую минуту; событие появляется через ~2–20 мин после толчка', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' }

  return (
    <Box title="Землетрясения мира, живые данные" right={<button type="button" className="alt-btn" onClick={st.reload}>Обновить</button>}>
      <div className="alt-b">
        {st.status === 'error' ? <ErrorBox source="USGS earthquake feed" error={st.error} onRetry={st.reload} /> : st.status === 'loading' || !k ? <Loading what="USGS" /> : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5">
            <StaleNote st={st} />
            <div className="alt-grid-kpi">
              <KpiTile label="M2.5+ за 24 ч" value={k.n24} change={k.ch24} changeLabel="к пред. 24 ч" spark={k.spark24} tone="neutral" />
              <KpiTile label="M4.5+ за 7 дней" value={k.n45} spark={k.spark45} tone="neutral" sub="по дням" />
              <KpiTile label="Сильнейшее за 7 дней" value={'M\u00A0' + k.top.mag.toFixed(1)} spark={k.sparkMax} tone="neutral" sub={k.top.place} />
              <KpiTile label="Последнее событие" value={fmtDur(now - k.latest.time)} sub={`M ${k.latest.mag.toFixed(1)} · ${k.latest.place}`} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="min-w-0 overflow-hidden rounded-xl border border-line"><Suspense fallback={<div style={{ height: 500 }}><Loading what="карта" /></div>}><AltMap points={points} onPick={setPick} selected={pick} height="clamp(320px, 56vh, 500px)" legend={<>{[[2.5, 'M2.5–4'], [4, 'M4–5'], [5, 'M5–6'], [6, 'M6+']].map(([m, l]) => <span key={l}><i className="alt-dot" style={{ color: magColor(m as number) }} />{l}</span>)}<p>Медианная глубина {k.depthMed.toFixed(0)} км, событий в ленте {list.length}</p></>} /></Suspense></div>
              <div className="min-w-0 overflow-hidden rounded-xl border border-line"><DataTable rows={list} cols={cols} rowKey={(x) => x.id} onRow={(x) => setPick(x.id)} selected={pick} initialSort={{ key: 'mag', dir: 'desc' }} maxHeight={500} /></div>
            </div>
          </div>
        )}
        <SourceBar sources={[src]} />
      </div>
    </Box>
  )
}

function QuakeDetails({ x }: { x: Quake }) {
  return (
    <>
      <KV rows={[
        ['Магнитуда', `${x.mag.toFixed(1)} ${x.magType}`],
        ['Время (UTC)', fmtUTC(x.time)],
        ['Координаты', `${x.lat.toFixed(3)}°, ${x.lon.toFixed(3)}°`],
        ['Глубина', `${x.depth.toFixed(1)} км`],
        ['Значимость (sig)', x.sig],
        ['Ощутили (отчёты)', x.felt ?? '—'],
        ['Цунами-флаг', x.tsunami ? 'да' : 'нет'],
        ['Уровень PAGER', x.alert ?? '—'],
        ['Тип', x.type],
        ['Обновлено (UTC)', fmtUTC(x.updated)],
      ]} />
      <div className="px-[var(--alt-pad)] py-3"><a href={x.url} target="_blank" rel="noopener noreferrer" className="alt-btn inline-block">Карточка события на USGS</a></div>
      <div className="px-[var(--alt-pad)] pb-3 text-[13px] text-[var(--alt-fg-3)]">Источник: USGS. Параметры могут уточняться в течение часов после события.</div>
    </>
  )
}

/* ---------------- рынки: таблица со спарклайнами из дневных цен сайта ---------------- */
const MARKET_IDS = ['spy', 'qqq', 'ust', 'ig', 'gold', 'silver', 'btc', 'eth', 'nvda', 'aapl', 'msft', 'tsla']
type MRow = { id: string; ticker: string; name: string; px: number; d1: number; m1: number; y1: number; spark: number[]; last: string; src: string; s: Series }

function MarketsBlock() {
  const M = useSeriesMany(MARKET_IDS)
  const [pick, setPick] = useState<string | null>(null)
  const rows: MRow[] = useMemo(() => {
    if (!M.data) return []
    return MARKET_IDS.flatMap((id) => {
      const s = M.data![id]; if (!s || s.c.length < 260) return []
      const c = s.c, n = c.length, a = assetById(id)
      return [{ id, ticker: a?.ticker.split(' ')[0] ?? id.toUpperCase(), name: a?.name ?? id, px: c[n - 1], d1: c[n - 1] / c[n - 2] - 1, m1: c[n - 1] / c[n - 22] - 1, y1: c[n - 1] / c[n - 253] - 1, spark: c.slice(-90), last: s.last, src: s.source, s }]
    })
  }, [M.data])
  const cols: Col<MRow>[] = useMemo(() => [
    { key: 'ticker', label: 'Тикер', get: (r) => r.ticker, render: (r) => <span className="text-[var(--alt-fg)]">{r.ticker}</span> },
    { key: 'name', label: 'Название', get: (r) => r.name, mono: false, render: (r) => <span className="text-[var(--alt-fg-2)]">{r.name}</span> },
    { key: 'px', label: 'Цена', align: 'r', get: (r) => r.px, render: (r) => fmtNum(r.px, r.px < 10 ? 4 : 2) },
    { key: 'd1', label: '1Д', align: 'r', get: (r) => r.d1, render: (r) => <span className={toneCls(r.d1)}>{fmtPct(r.d1)}</span> },
    { key: 'm1', label: '1М', align: 'r', get: (r) => r.m1, render: (r) => <span className={toneCls(r.m1)}>{fmtPct(r.m1, 1)}</span> },
    { key: 'y1', label: '1Г', align: 'r', get: (r) => r.y1, render: (r) => <span className={toneCls(r.y1)}>{fmtPct(r.y1, 1)}</span> },
    { key: 'spark', label: '90 дней', spark: (r) => r.spark },
    { key: 'last', label: 'Дата', get: (r) => r.last },
  ], [])
  const sel = rows.find((r) => r.id === pick)
  // время данных = закрытие последнего дневного бара (21:00 UTC для бирж США), а не момент скачивания файла
  const yahoo = rows.filter((r) => !r.s.live), live = rows.filter((r) => r.s.live)
  const closeOf = (r: MRow) => Math.min(Date.parse(r.last + 'T21:00:00Z'), Date.parse(r.s.updated) || Infinity) // файл мог быть снят до закрытия торгов
  const yTime = yahoo.length ? Math.max(...yahoo.map(closeOf)) : null
  const yFile = yahoo.length ? Math.max(...yahoo.map((r) => Date.parse(r.s.updated) || 0)) : 0
  const lTime = live.length ? Math.max(...live.map((r) => Date.parse(r.s.updated) || 0)) : null
  const srcs: SourceInfo[] = [{ name: 'Yahoo Finance (yfinance) · дневные цены закрытия', href: 'https://finance.yahoo.com', dataTime: yTime, fetchedAt: yFile || null, delayNote: 'время данных = последнее дневное закрытие; файлы сайта обновляются по расписанию', status: M.loading ? 'loading' : yahoo.length ? 'ok' : 'error' }]
  const fresh = yahoo.filter((r) => r.s.liveAt)
  if (fresh.length) srcs.push({ name: 'Binance Futures · живая цена акций, фондов и металлов (' + fresh.length + ')', href: 'https://www.binance.com', dataTime: Math.max(...fresh.map((r) => Date.parse(r.s.liveAt!))), delayNote: 'цена контракта, приведённая к уровню Yahoo; вне торгов США — последнее закрытие', status: 'ok' })
  if (live.length) srcs.push({ name: 'Binance · дневные свечи крипты (' + live.map((r) => r.ticker).join(', ') + ')', href: 'https://www.binance.com', dataTime: lTime, delayNote: 'текущая дневная свеча, цена на момент загрузки', status: 'ok' })
  return (
    <Box title="Рынки, дневные цены">
      <div className="alt-b">
        {M.loading ? <Loading what="цены" /> : !rows.length ? <ErrorBox source="файлы цен сайта (Yahoo Finance)" error={M.error || 'нет данных'} /> : (
          <div className="alt-bleed"><DataTable rows={rows} cols={cols} rowKey={(r) => r.id} onRow={(r) => setPick(r.id)} selected={pick} initialSort={{ key: 'd1', dir: 'desc' }} /></div>
        )}
        <SourceBar sources={srcs} />
      </div>
      <SidePanel open={!!sel} onClose={() => setPick(null)} title={sel ? `${sel.ticker} · ${sel.name}` : ''} subtitle={sel ? 'данные на ' + sel.last : ''}>
        {sel && <AssetDetails r={sel} />}
      </SidePanel>
    </Box>
  )
}
function AssetDetails({ r }: { r: MRow }) {
  const c = r.s.c, n = c.length, yr = c.slice(-252)
  const rets = c.slice(-31).slice(1).map((v, i) => Math.log(v / c[n - 31 + i]))
  const m = rets.reduce((a, b) => a + b, 0) / rets.length, vol = Math.sqrt(rets.reduce((a, b) => a + (b - m) ** 2, 0) / (rets.length - 1) * 252)
  return (
    <>
      <KV rows={[
        ['Цена', fmtNum(r.px, r.px < 10 ? 4 : 2)],
        ['1 день', <span className={toneCls(r.d1)}>{fmtPct(r.d1)}</span>],
        ['1 месяц', <span className={toneCls(r.m1)}>{fmtPct(r.m1)}</span>],
        ['1 год', <span className={toneCls(r.y1)}>{fmtPct(r.y1)}</span>],
        ['Макс. 52 нед.', fmtNum(Math.max(...yr))],
        ['Мин. 52 нед.', fmtNum(Math.min(...yr))],
        ['Волатильность 30д', fmtPct(vol, 1) + ' годовых'],
        ['Дата данных', r.last],
        ['Источник', r.src],
      ]} />
      <div className="px-[var(--alt-pad)] py-3"><a href={'#/m/asset-analysis'} onClick={() => { try { const k = 'mml:params:asset-analysis', p = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...p, profile: r.id, mode: 'real' })) } catch { /* без сохранения */ } }} className="alt-btn inline-block">Полный анализ актива</a></div>
    </>
  )
}

/* ---------------- статус ключей ---------------- */
const LOADED_AT = Date.now()
function KeysBlock() {
  return (
    <Box title="Ключи API, файл config.js">
      <div className="alt-b">
        <div className="alt-scroll">
          <table className="alt-table is-plain">
            <thead><tr><th>Ключ</th><th>Экран</th><th>Статус</th><th>Где получить бесплатно</th></tr></thead>
            <tbody>{KEY_DOCS.map((d) => (
              <tr key={d.key}>
                <td className="num">{d.key}</td>
                <td className="num">{d.screen}{!d.required && <span className="text-fg-3">, необяз.</span>}</td>
                <td className="num">{hasKey(d.key) ? <span className="alt-up">✓ задан</span> : <span className={d.required ? 'alt-down' : 'text-[var(--alt-fg-3)]'}>✗ не задан</span>}</td>
                <td><a href={d.where} target="_blank" rel="noopener noreferrer" className="alt-acc hover:underline">{d.where.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')}</a> <span className="text-[var(--alt-fg-3)]">— {d.how}</span></td>
              </tr>))}</tbody>
          </table>
        </div>
        <div className="mt-2 text-[13px] text-[var(--alt-fg-3)]">Ключи вписываются в <span className="num">config.js</span> рядом с index.html (в проекте — <span className="num">public/config.js</span>). Сайт статический: ключи видны посетителям, поэтому только бесплатные.</div>
        <SourceBar sources={[{ name: 'локальный файл config.js', fetchedAt: LOADED_AT, dataTime: null, delayNote: 'читается при загрузке страницы', status: 'ok' }]} />
      </div>
    </Box>
  )
}
