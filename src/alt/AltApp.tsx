/** Раздел «Alt Data»: терминал альтернативных данных. Маршруты #/alt и #/alt/<раздел>. */
import './alt.css'
import { lazy, Suspense, useCallback, useMemo, useState } from 'react'
import { Box, DataTable, ErrorBox, KeyGate, KpiTile, KV, Loading, SidePanel, SourceBar, StaleNote, fmtDur, fmtNum, fmtPct, fmtUTC, toneCls, useAltData, useNow, type Col, type DataState, type SourceInfo } from './components'
import { KEY_DOCS, hasKey, type KeyName } from './config'
import type { MapPoint } from './AltMap'
import { RefreshButton } from '../components/RefreshButton'
import { useSeriesMany, type Series } from '../lib/marketData'
import { assetById } from '../lib/assets'

const AltMap = lazy(() => import('./AltMap'))
const EventsScreen = lazy(() => import('./screens/EventsHub'))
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
  { id: 'events', label: 'Events', title: 'События мира', about: 'Новости, которые двигают рынок (захваты судов, санкции, удары, ставки), и природные события — на карте и в ленте.', sources: [{ name: 'USGS', href: 'https://earthquake.usgs.gov', note: 'без ключа' }, { name: 'NASA EONET', href: 'https://eonet.gsfc.nasa.gov', note: 'без ключа' }, { name: 'GDELT DOC 2.0', href: 'https://www.gdeltproject.org', note: 'без ключа' }], ready: true },
  { id: 'ships', label: 'Ships', title: 'Суда и проливы', about: 'Трафик через ключевые проливы: суда в день, отклонение от нормы, типы судов.', sources: [{ name: 'IMF PortWatch', href: 'https://portwatch.imf.org', note: 'без ключа, раз в неделю' }], ready: true },
  { id: 'jets', label: 'Jets', title: 'Авиация и бизнес-джеты', about: 'Пассажиры аэропортов США по дням, рейсы Европы и аэропорты бизнес-авиации: сравнение с прошлым годом.', sources: [{ name: 'TSA', href: 'https://www.tsa.gov/travel/passenger-volumes', note: 'без ключа, по будням' }, { name: 'EUROCONTROL', href: 'https://ansperformance.eu/data/', note: 'без ключа, раз в месяц' }], ready: true },
  { id: 'orbit', label: 'Orbit', title: 'Спутники', about: 'Где спутники пролетают сейчас и когда пройдут над проливами, портами и хранилищами нефти.', sources: [{ name: 'CelesTrak', href: 'https://celestrak.org', note: 'орбиты обновляются несколько раз в сутки, без ключа' }], ready: true },
  { id: 'positioning', label: 'Positioning', title: 'Позиционирование (COT)', about: 'Нетто-позиции крупных спекулянтов и хеджеров по фьючерсам.', sources: [{ name: 'CFTC Commitments of Traders', href: 'https://publicreporting.cftc.gov', note: 'еженедельно, данные на вторник, без ключа' }], ready: true },
  { id: 'prediction', label: 'Prediction', title: 'Рынки предсказаний', about: 'Вероятности событий по ставкам на игровые деньги: ФРС, рецессия, S&P 500, крипта, геополитика.', sources: [{ name: 'Manifold', href: 'https://manifold.markets', note: 'игровые деньги, без ключа, реальное время' }], ready: true },
  { id: 'attention', label: 'Attention', title: 'Внимание публики', about: 'Просмотры статей Википедии по компаниям и темам как прокси интереса.', sources: [{ name: 'Wikimedia Pageviews API', href: 'https://wikimedia.org/api/rest_v1/', note: 'дневные данные, задержка ~1 сутки, без ключа' }], ready: true },
  { id: 'insiders', label: 'Insiders', title: 'Сделки инсайдеров', about: 'Покупки и продажи акций менеджментом (Form 4).', sources: [{ name: 'Yahoo Finance (формы SEC)', href: 'https://finance.yahoo.com', note: 'без ключа, раз в день' }], ready: true },
  { id: 'power', label: 'Power', title: 'Электроэнергия', about: 'Выработка и спрос на электроэнергию в США по регионам и видам топлива.', sources: [{ name: 'U.S. EIA · EIA-930', href: 'https://www.eia.gov/electricity/gridmonitor/', note: 'без ключа, раз в день' }], ready: true },
]

export default function AltApp({ sub }: { sub: string }) {
  const sec = SECTIONS.find((s) => s.id === sub)
  return (
    <div className="alt-root">
      <div className="flex items-center gap-3 border-b border-[var(--alt-line)] px-[var(--gutter)] py-2">
        <span className="num text-[13px] font-semibold text-[var(--alt-fg)]">ALT<span className="alt-acc">/</span>DATA</span>
        <span className="alt-cap hidden sm:inline">терминал альтернативных данных · только реальные публичные источники</span>
      </div>
      <nav className="alt-tabs px-[var(--gutter)]" aria-label="Разделы Alt Data">
        <a href="#/alt" className="alt-tab" aria-current={!sec ? 'page' : undefined}>Overview</a>
        {SECTIONS.map((s) => <a key={s.id} href={'#/alt/' + s.id} className="alt-tab" aria-current={sec?.id === s.id ? 'page' : undefined}>{s.label}{!s.ready && <span className="soon">soon</span>}</a>)}
      </nav>
      {sec?.id !== 'orbit' && <div className="px-[var(--gutter)] pt-4"><RefreshButton key={sec?.id ?? ''} alt /></div>}
      <div className="px-[var(--gutter)] py-4">
        {sec?.id === 'events' ? <Suspense fallback={<Loading what="Events" />}><EventsScreen /></Suspense> : sec?.id === 'ships' ? <Suspense fallback={<Loading what="Ships" />}><ShipsScreen /></Suspense> : sec?.id === 'orbit' ? <Suspense fallback={<Loading what="Orbit" />}><OrbitScreen /></Suspense> : sec?.id === 'attention' ? <Suspense fallback={<Loading what="Attention" />}><AttentionScreen /></Suspense> : sec?.id === 'prediction' ? <Suspense fallback={<Loading what="Prediction" />}><PredictionScreen /></Suspense> : sec?.id === 'jets' ? <Suspense fallback={<Loading what="Jets" />}><JetsScreen /></Suspense> : sec?.id === 'power' ? <Suspense fallback={<Loading what="Power" />}><PowerScreen /></Suspense> : sec?.id === 'insiders' ? <Suspense fallback={<Loading what="Insiders" />}><InsidersScreen /></Suspense> : sec?.id === 'positioning' ? <Suspense fallback={<Loading what="Positioning" />}><PositioningScreen /></Suspense> : sec ? <ComingSoon s={sec} /> : sub && sub !== 'overview' ? <div className="py-10 text-center text-[var(--alt-fg-2)]">Раздел не найден. <a href="#/alt" className="alt-acc">Overview</a></div> : <Overview />}
      </div>
    </div>
  )
}

/* ---------------- заглушка «coming soon» ---------------- */
function ComingSoon({ s }: { s: Section }) {
  return (
    <>
      <Box title={`${s.label} · ${s.title}`} right={<span className="num text-[13px] text-[var(--alt-warn)]">COMING SOON</span>}>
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
const magColor = (m: number) => (m >= 6 ? 'var(--fg)' : m >= 5 ? 'var(--fg-2)' : m >= 4 ? 'var(--fg-3)' : 'var(--ctl)')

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
    <div className="space-y-3">
      <div className="text-[13px] text-[var(--alt-fg-3)]">
        Обзор проверяет основу раздела на живых данных без ключей: землетрясения USGS (карта, KPI, таблица, панель деталей) и рынки из дневных цен сайта.
      </div>
      <QuakeBlock st={q} pick={pick} setPick={setPick} />
      <MarketsBlock />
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
    { key: 'place', label: 'Место', get: (x) => x.place, mono: false },
  ], [])
  const src: SourceInfo = { name: 'USGS Earthquake Hazards Program · M2.5+ за 7 дней', href: 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php', dataTime: st.data?.gen ?? null, fetchedAt: st.fetchedAt, delayNote: 'лента USGS обновляется каждую минуту; событие появляется через ~2–20 мин после толчка', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' }

  return (
    <Box title="Монитор · землетрясения мира (живые данные)" right={<button type="button" className="alt-btn" onClick={st.reload}>Обновить</button>}>
      <div className="py-2">
        {st.status === 'error' ? <ErrorBox source="USGS earthquake feed" error={st.error} onRetry={st.reload} /> : st.status === 'loading' || !k ? <Loading what="USGS" /> : (
          <div className="space-y-3">
            <StaleNote st={st} />
            <div className="alt-grid-kpi">
              <KpiTile label="M2.5+ за 24 ч" value={k.n24} change={k.ch24} changeLabel="к пред. 24 ч" spark={k.spark24} tone="neutral" />
              <KpiTile label="M4.5+ за 7 дней" value={k.n45} spark={k.spark45} tone="neutral" sub="по дням" />
              <KpiTile label="Сильнейшее за 7 дней" value={'M ' + k.top.mag.toFixed(1)} spark={k.sparkMax} tone="neutral" sub={k.top.place} />
              <KpiTile label="Последнее событие" value={fmtDur(now - k.latest.time)} sub={`M ${k.latest.mag.toFixed(1)} · ${k.latest.place}`} />
            </div>
            <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
              <div className="alt-box"><Suspense fallback={<div style={{ height: 420 }}><Loading what="карта" /></div>}><AltMap points={points} onPick={setPick} selected={pick} height={420} /></Suspense></div>
              <div className="alt-box"><DataTable rows={list} cols={cols} rowKey={(x) => x.id} onRow={(x) => setPick(x.id)} selected={pick} initialSort={{ key: 'mag', dir: 'desc' }} maxHeight={420} /></div>
            </div>
            <div className="num flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--alt-fg-3)]">
              {[[2.5, 'M2.5–4'], [4, 'M4–5'], [5, 'M5–6'], [6, 'M6+']].map(([m, l]) => <span key={l} className="flex items-center gap-1.5"><span className="inline-block h-2 w-2 rounded-full" style={{ background: magColor(m as number) }} />{l}</span>)}
              <span>· медианная глубина {k.depthMed.toFixed(0)} км · событий в ленте {list.length}</span>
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
      <div className="px-3 py-3"><a href={x.url} target="_blank" rel="noopener noreferrer" className="alt-btn inline-block">Карточка события на USGS ↗</a></div>
      <div className="px-3 pb-3 text-[13px] text-[var(--alt-fg-3)]">Источник: USGS. Параметры могут уточняться в течение часов после события.</div>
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
    <Box title="Рынки · дневные цены (таблица со спарклайнами)">
      <div className="py-2">
        {M.loading ? <Loading what="цены" /> : !rows.length ? <ErrorBox source="файлы цен сайта (Yahoo Finance)" error={M.error || 'нет данных'} /> : (
          <div className="alt-box"><DataTable rows={rows} cols={cols} rowKey={(r) => r.id} onRow={(r) => setPick(r.id)} selected={pick} initialSort={{ key: 'd1', dir: 'desc' }} /></div>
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
      <div className="px-3 py-3"><a href={'#/m/asset-analysis'} onClick={() => { try { const k = 'mml:params:asset-analysis', p = JSON.parse(localStorage.getItem(k) || '{}'); localStorage.setItem(k, JSON.stringify({ ...p, profile: r.id, mode: 'real' })) } catch { /* без сохранения */ } }} className="alt-btn inline-block">Полный анализ актива →</a></div>
    </>
  )
}

/* ---------------- статус ключей ---------------- */
const LOADED_AT = Date.now()
function KeysBlock() {
  return (
    <Box title="Ключи API · config.js">
      <div className="py-2">
        <div className="alt-box overflow-x-auto">
          <table className="alt-table">
            <thead><tr><th>Ключ</th><th>Экран</th><th>Статус</th><th>Где получить бесплатно</th></tr></thead>
            <tbody>{KEY_DOCS.map((d) => (
              <tr key={d.key} style={{ cursor: 'default' }}>
                <td className="num">{d.key}</td>
                <td className="num">{d.screen}{!d.required && <span className="text-[var(--alt-fg-3)]"> · необяз.</span>}</td>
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
