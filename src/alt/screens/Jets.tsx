/**
 * Alt Data → Jets: пассажиры аэропортов США (TSA, по дням) и рейсы Европы по аэропортам, странам и аэропортам бизнес-авиации (EUROCONTROL).
 * Данные собирает scripts/fetch_flights.py (public/data/flights.json). Отдельные самолёты и их владельцы не отслеживаются.
 * Сравнение с прошлым годом — тот же день недели (сдвиг 364 дня).
 */
import { useMemo, useRef, useState } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, Loading, SourceBar, Sparkline, fmtNum, fmtPct, useAltData, type Col } from '../components'
import { YEAR, YearChart, mean, num, ruDate, smooth, yearView, yoy, type Arr } from '../YearChart'

const DAY = 86400000
const URL_ = import.meta.env.BASE_URL + 'data/flights.json'
type File = { updated: string; us: { from: string; v: Arr }; eu: { from: string; airports: number; all: Arr; bizAll: Arr; biz: Record<string, { name: string; v: Arr }>; top: Record<string, { name: string; country: string; v: Arr }>; countries: Record<string, Arr> } }
type Group = 'main' | 'airports' | 'countries'
type Row = { id: string; group: Group; name: string; note: string; pax: boolean; v: Arr; dates: string[]; day: number; date: string; m28: number; m1: number; y1: number; spark: number[]; peaks: { date: string; v: number; x: number }[] }
const GROUPS: [Group, string][] = [['main', 'Главное и бизнес-джеты'], ['airports', 'Крупные аэропорты Европы'], ['countries', 'Страны']]
const BIZ: Record<string, [string, string]> = { LFPB: ['Ле-Бурже', 'Париж'], EGLF: ['Фарнборо', 'Лондон'], EGKB: ['Биггин-Хилл', 'Лондон'], LFMD: ['Канны', 'Лазурный берег'], LFLY: ['Лион-Брон', 'Лион'] }
const APT: Record<string, string> = {
  LTFM: 'Стамбул', LFPG: 'Париж Шарль-де-Голль', EHAM: 'Амстердам', EGLL: 'Лондон Хитроу', LEMD: 'Мадрид', EDDF: 'Франкфурт', LEBL: 'Барселона', LIRF: 'Рим Фьюмичино', EDDM: 'Мюнхен', LGAV: 'Афины', LTFJ: 'Стамбул Сабиха Гёкчен',
  LSZH: 'Цюрих', EKCH: 'Копенгаген', EIDW: 'Дублин', EGKK: 'Лондон Гатвик', LEPA: 'Пальма-де-Мальорка', LOWW: 'Вена', LPPT: 'Лиссабон', LIMC: 'Милан Мальпенса', LTAI: 'Анталья', ENGM: 'Осло', LFPO: 'Париж Орли', EGSS: 'Лондон Станстед',
  EGCC: 'Манчестер', EPWA: 'Варшава', ESSA: 'Стокгольм', EBBR: 'Брюссель', LEMG: 'Малага', EDDB: 'Берлин', LSGG: 'Женева', EFHK: 'Хельсинки', EDDL: 'Дюссельдорф', EGGW: 'Лондон Лутон', LFMN: 'Ницца',
}
const CTR: Record<string, string> = {
  Spain: 'Испания', 'United Kingdom': 'Великобритания', Italy: 'Италия', France: 'Франция', Germany: 'Германия', Türkiye: 'Турция', Norway: 'Норвегия', Greece: 'Греция', Poland: 'Польша', Netherlands: 'Нидерланды', Portugal: 'Португалия', Switzerland: 'Швейцария',
  Ireland: 'Ирландия', Belgium: 'Бельгия', Austria: 'Австрия', Denmark: 'Дания', Morocco: 'Марокко', Sweden: 'Швеция', Romania: 'Румыния', 'Czech Republic': 'Чехия', Finland: 'Финляндия', Hungary: 'Венгрия', Israel: 'Израиль', Cyprus: 'Кипр', Serbia: 'Сербия', Albania: 'Албания', Malta: 'Мальта', Georgia: 'Грузия',
}
const fmtV = (v: number, pax: boolean) => (!Number.isFinite(v) ? '—' : pax ? (v / 1e6).toFixed(2) : fmtNum(v, v < 100 ? 1 : 0))
const unit = (r: Row) => (r.pax ? 'млн' : 'рейс.')

/** Самые загруженные дни за год: не чаще одного за неделю. x — к медиане 28 дней до него. */
function findPeaks(dates: string[], v: Arr) {
  const out: { i: number; date: string; v: number; x: number }[] = []
  const all = v.map((q, i) => ({ i, q })).filter((p): p is { i: number; q: number } => p.i >= v.length - YEAR && p.q != null).sort((a, b) => b.q - a.q)
  for (const { i, q } of all) {
    if (out.length === 6) break
    if (out.every((o) => Math.abs(o.i - i) >= 7)) { const s = num(v.slice(i - 28, i)).sort((a, b) => a - b); out.push({ i, date: dates[i], v: q, x: q / s[s.length >> 1] - 1 }) }
  }
  return out
}
function build(f: File): Row[] {
  const row = (id: string, group: Group, name: string, note: string, from: string, v: Arr, pax = false): Row => {
    const t0 = Date.parse(from), dates = v.map((_, i) => new Date(t0 + i * DAY).toISOString().slice(0, 10))
    let j = v.length - 1; while (j > 0 && v[j] == null) j--
    return { id, group, name, note, pax, v, dates, day: v[j] ?? NaN, date: dates[j], m28: mean(num(v.slice(-28))), m1: yoy(v, 28), y1: yoy(v, YEAR), spark: num(smooth(v).slice(-90)), peaks: findPeaks(dates, v) }
  }
  const e = f.eu
  return [
    row('US', 'main', 'США: пассажиры', 'прошли досмотр в аэропортах, TSA', f.us.from, f.us.v, true),
    row('EU', 'main', 'Европа: все рейсы', `вылеты и прилёты, аэропортов: ${e.airports}`, e.from, e.all),
    row('BIZ', 'main', 'Бизнес-джеты: 5 аэропортов', 'Ле-Бурже, Фарнборо, Биггин-Хилл, Канны, Лион-Брон', e.from, e.bizAll),
    ...Object.entries(e.biz).map(([k, x]) => row(k, 'main', BIZ[k]?.[0] ?? x.name, `аэропорт бизнес-авиации${BIZ[k] ? ', ' + BIZ[k][1] : ''}`, e.from, x.v)),
    ...Object.entries(e.top).map(([k, x]) => row(k, 'airports', APT[k] ?? x.name, CTR[x.country] ?? x.country, e.from, x.v)),
    ...Object.entries(e.countries).map(([k, v]) => row('c:' + k, 'countries', CTR[k] ?? k, 'все аэропорты страны с полной историей', e.from, v)),
  ]
}

const CHIP = 'jt-chip num touch-hit border border-[var(--alt-line-2)] px-2 py-1 text-[11px] text-[var(--alt-fg-2)] hover:text-[var(--alt-fg)] aria-pressed:border-[var(--alt-accent)] aria-pressed:text-[var(--alt-accent)]'

export default function Jets() {
  const st = useAltData<File, Row[]>(URL_, 30 * 60000, build, { validate: (j) => ((j as File)?.us?.v?.length && (j as File)?.eu?.all?.length ? null : 'нет данных о рейсах'), init: { cache: 'no-cache' } })
  const all = useMemo(() => st.data ?? [], [st.data])
  const [group, setGroup] = useState<Group>('main'), [pick, setPick] = useState('US')
  const panel = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => all.filter((r) => r.group === group), [all, group]), by = (id: string) => all.find((r) => r.id === id)
  const sel = by(pick) ?? all[0], us = by('US'), eu = by('EU'), biz = by('BIZ')
  const status = st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok'
  const choose = (id: string) => { setPick(id); if (window.innerWidth < 1280) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const cols: Col<Row>[] = useMemo(() => [
    { key: 'name', label: group === 'countries' ? 'Страна' : group === 'airports' ? 'Аэропорт' : 'Показатель', mono: false, get: (r) => r.name, render: (r) => <span title={r.note}>{r.name}</span> },
    { key: 'm28', label: 'В день', align: 'r', title: 'Среднее за последние 28 дней: рейсы (вылеты и прилёты) или пассажиры', get: (r) => r.m28, render: (r) => fmtV(r.m28, r.pax) + (r.pax ? ' млн' : '') },
    { key: 'm1', label: '28 дней', align: 'r', title: 'Последние 28 дней к тем же дням год назад', get: (r) => r.m1, render: (r) => fmtPct(r.m1, 1) },
    { key: 'y1', label: 'Год', align: 'r', title: 'Последние 12 месяцев к предыдущим 12', get: (r) => r.y1, render: (r) => fmtPct(r.y1, 1) },
    { key: 'spark', label: '90 дн.', render: (r) => <Sparkline data={r.spark} tone="accent" fill={false} /> },
  ], [group])
  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Пассажиры США за день" value={us ? `${fmtV(us.day, true)} млн` : '…'} sub={us && `${ruDate(us.date)} · 28 дней ${fmtPct(us.m1, 1)} к прошлому году`} />
        <KpiTile label="Пассажиры США за 12 месяцев" value={us ? fmtPct(us.y1, 1) : '…'} sub="к предыдущим 12 месяцам" />
        <KpiTile label="Аэропорты бизнес-джетов" value={biz ? fmtPct(biz.y1, 1) : '…'} sub={biz && `5 в Европе, 12 месяцев · 28 дней ${fmtPct(biz.m1, 1)} · по ${ruDate(biz.date)}`} />
        <KpiTile label="Все рейсы Европы" value={eu ? fmtPct(eu.y1, 1) : '…'} sub={eu && `12 месяцев · ${fmtV(eu.m28, false)} в день`} />
      </div>
      {st.status === 'error' && <ErrorBox source="Авиация (TSA, EUROCONTROL)" error={st.error} onRetry={st.reload} />}
      {st.status !== 'error' && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <Box title="Полёты" className="order-2 xl:order-1">
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--alt-line)] px-3 py-2">{GROUPS.map(([g, l]) => <button key={g} type="button" className={CHIP} aria-pressed={group === g} onClick={() => setGroup(g)}>{l}</button>)}</div>
            {!all.length ? <Loading what="рейсы" /> : <DataTable key={group} rows={rows} cols={cols} rowKey={(r) => r.id} onRow={(r) => choose(r.id)} selected={sel?.id} initialSort={group === 'main' ? undefined : { key: 'm28', dir: 'desc' }} maxHeight={640} />}
          </Box>
          <div ref={panel} className="order-1 min-w-0 scroll-mt-28 xl:order-2">{sel ? <Panel r={sel} /> : <Box title="Полёты"><Loading what="рейсы" /></Box>}</div>
        </div>
      )}
      <SourceBar sources={[
        { name: 'TSA · пассажиры аэропортов США', href: 'https://www.tsa.gov/travel/passenger-volumes', dataTime: us ? Date.parse(us.date + 'T23:59:59Z') : null, fetchedAt: st.fetchedAt, delayNote: 'обновляется по будням', status },
        { name: 'EUROCONTROL · рейсы по аэропортам', href: 'https://ansperformance.eu/data/', dataTime: eu ? Date.parse(eu.dates[eu.dates.length - 1] + 'T23:59:59Z') : null, fetchedAt: st.fetchedAt, delayNote: 'выходит раз в месяц, за прошлый месяц', status },
      ]} />
    </div>
  )
}

function Panel({ r }: { r: Row }) {
  const view = useMemo(() => yearView(r.v, r.dates), [r])
  return (
    <Box title={r.name} right={<span className="hidden text-[11px] text-[var(--alt-fg-3)] sm:inline">{r.note}</span>}>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        {([['В день', `${fmtV(r.m28, r.pax)}${r.pax ? ' млн' : ''}`, `28 дней по ${ruDate(r.dates[r.dates.length - 1])}`], ['28 дней', fmtPct(r.m1, 1), 'к прошлому году'], ['12 месяцев', fmtPct(r.y1, 1), 'к предыдущим 12']] as const).map(([k, v, sub], i) => (
          <div key={k} className={'min-w-0 px-3 py-2.5 ' + (i < 2 ? 'border-r border-[var(--alt-line)]' : '')}>
            <div className="alt-cap">{k}</div><div className="num mt-1 text-[16px] leading-tight text-[var(--alt-fg)] sm:text-[20px]">{v}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">{sub}</div>
          </div>
        ))}
      </div>
      <YearChart key={r.id} {...view} title={r.pax ? 'Пассажиры в день' : 'В день'} zero={false} fmt={(v) => fmtV(v, r.pax)} unit={unit(r)} />
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5">
        <div className="alt-cap mb-1.5">Самые загруженные дни за год</div>
        {r.peaks.map((p) => (
          <div key={p.date} className="jt-peak num flex items-baseline justify-between gap-3 py-[3px] text-[11.5px]">
            <span className="text-[var(--alt-fg-2)]">{ruDate(p.date)}</span><span className="text-[var(--alt-fg)]">{fmtV(p.v, r.pax)} {unit(r)}</span><span className="w-[120px] text-right text-[var(--alt-fg-3)]">{fmtPct(p.x, 0)} к обычному</span>
          </div>
        ))}
        <div className="mt-2 text-[11px] leading-relaxed text-[var(--alt-fg-3)]">«К обычному» — против медианы 28 дней до этого дня. Рейсы — вылеты и прилёты вместе. На полёты влияют сезон, праздники, погода и забастовки. В аэропортах бизнес-авиации бывают и другие частные и служебные рейсы. Не является инвестиционной рекомендацией.</div>
      </div>
    </Box>
  )
}
