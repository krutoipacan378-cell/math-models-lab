/**
 * Alt Data → Power: спрос на электричество и выработка по топливу в США, 13 регионов (EIA-930, без ключа).
 * Данные раз в день собирает scripts/fetch_power.py (public/data/power.json): исходный файл ~45 МБ, из браузера его не загрузить.
 * Сравнение с прошлым годом — тот же день недели (сдвиг 364 дня) и только по дням, где есть обе точки.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, Loading, SourceBar, Sparkline, fmtPct, useAltData, type Col } from '../components'

const DAY = 86400000, YEAR = 364
const URL_ = import.meta.env.BASE_URL + 'data/power.json'
type Arr = (number | null)[]
type Key = 'demand' | 'gas' | 'coal' | 'nuclear' | 'wind' | 'solar' | 'hydro' | 'other'
type File = { updated: string; from: string; hourTo: string; regions: Record<string, Record<Key | 'storage', Arr>>; hourly: Record<string, { d: Arr; f: Arr }> }
const FUEL: [Exclude<Key, 'demand'>, string][] = [['gas', 'Газ'], ['nuclear', 'Атом'], ['coal', 'Уголь'], ['wind', 'Ветер'], ['solar', 'Солнце'], ['hydro', 'Вода'], ['other', 'Прочее']]
const LABEL: Record<Key, string> = { demand: 'Спрос', ...Object.fromEntries(FUEL) } as Record<Key, string>
const REG: Record<string, [string, string]> = {
  US: ['США', 'все 48 штатов континентальной части'], TEX: ['Техас', 'ERCOT'], CAL: ['Калифорния', 'CISO и соседние сети'], MIDA: ['Средняя Атлантика', 'PJM: от Чикаго до Вирджинии'],
  MIDW: ['Средний Запад', 'MISO и соседние сети'], CENT: ['Центр', 'SPP: от Оклахомы до Дакоты'], SE: ['Юго-Восток', 'Southern Company'], FLA: ['Флорида', ''], CAR: ['Каролины', ''], TEN: ['Теннесси', 'TVA'],
  NY: ['Нью-Йорк', 'NYISO'], NE: ['Новая Англия', 'ISO-NE'], NW: ['Северо-Запад', 'и горные штаты'], SW: ['Юго-Запад', 'Аризона и Нью-Мексико'],
}
type Region = { id: string; name: string; note: string; s: Record<Key, Arr>; dates: string[]; day: number; date: string; dayYoy: number; m1: number; y1: number; mix: { k: Exclude<Key, 'demand'>; share: number; dpp: number }[]; gas: number; green: number; spark: number[]; hd: Arr; hf: Arr }
type Data = { regions: Region[]; to: string; hourTo: number }

const num = (a: Arr) => a.filter((q): q is number => q != null)
const mean = (a: number[]) => (a.length ? a.reduce((p, q) => p + q, 0) / a.length : NaN)
const ruDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const gw = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : (v / 1000).toFixed(Math.abs(v) >= 100000 ? 0 : Math.abs(v) >= 10000 ? 1 : 2))
const pct = (v: number) => (Number.isFinite(v) ? (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%' : '—')
/** Среднее за последние n дней к тем же дням год назад; нужно хотя бы 80% пар. */
function yoy(a: Arr, n: number) {
  let p = 0, q = 0, c = 0
  for (let i = Math.max(YEAR, a.length - n); i < a.length; i++) { const x = a[i], y = a[i - YEAR]; if (x != null && y != null) { p += x; q += y; c++ } }
  return c >= n * 0.8 && q > 0 ? p / q - 1 : NaN
}
/** Скользящее среднее 7 дней: убирает провалы выходных. */
const smooth = (a: Arr): Arr => a.map((_, i) => { const q = num(a.slice(Math.max(0, i - 6), i + 1)); return q.length >= 5 ? mean(q) : null })

function build(f: File): Data {
  const t0 = Date.parse(f.from), n = f.regions.US.demand.length, dates = Array.from({ length: n }, (_, i) => new Date(t0 + i * DAY).toISOString().slice(0, 10))
  const regions = Object.entries(f.regions).map(([id, s]): Region => {
    let j = n - 1; while (j > 0 && s.demand[j] == null) j--
    const sh = (a: number, b: number) => { const v = FUEL.map(([k]) => Math.max(0, mean(num(s[k].slice(a, b))) || 0)), t = v.reduce((p, q) => p + q, 0); return v.map((x) => (t ? x / t : NaN)) }
    const now = sh(n - 28, n), was = sh(n - 28 - YEAR, n - YEAR), at = (k: string) => now[FUEL.findIndex(([q]) => q === k)], ago = s.demand[j - YEAR]
    return { id, name: REG[id]?.[0] ?? id, note: REG[id]?.[1] ?? '', s, dates, day: s.demand[j] ?? NaN, date: dates[j], dayYoy: ago ? s.demand[j]! / ago - 1 : NaN, m1: yoy(s.demand, 28), y1: yoy(s.demand, YEAR),
      mix: FUEL.map(([k], i) => ({ k, share: now[i], dpp: (now[i] - was[i]) * 100 })).sort((a, b) => b.share - a.share), gas: at('gas'), green: at('wind') + at('solar'), spark: num(s.demand.slice(-90)), hd: f.hourly[id]?.d ?? [], hf: f.hourly[id]?.f ?? [] }
  })
  return { regions, to: dates[n - 1], hourTo: Date.parse(f.hourTo) }
}

const CHIP = 'pw-chip num touch-hit border border-[var(--alt-line-2)] px-2 py-1 text-[11px] text-[var(--alt-fg-2)] hover:text-[var(--alt-fg)] aria-pressed:border-[var(--alt-accent)] aria-pressed:text-[var(--alt-accent)]'

export default function Power() {
  const st = useAltData<File, Data>(URL_, 30 * 60000, build, { validate: (j) => ((j as File)?.regions?.US?.demand?.length ? null : 'нет данных по регионам'), init: { cache: 'no-cache' } })
  const all = useMemo(() => st.data?.regions ?? [], [st.data]), us = all.find((r) => r.id === 'US')
  const [pick, setPick] = useState('US'), [metric, setMetric] = useState<Key>('demand')
  const panel = useRef<HTMLDivElement>(null)
  const sel = all.find((r) => r.id === pick) ?? us
  const grow = all.filter((r) => r.id !== 'US' && Number.isFinite(r.y1)).reduce<Region | null>((m, r) => (!m || r.y1 > m.y1 ? r : m), null)
  const choose = (id: string) => { setPick(id); if (window.innerWidth < 1280) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const cols: Col<Region>[] = useMemo(() => [
    { key: 'name', label: 'Регион', mono: false, get: (r) => r.name, render: (r) => <span title={r.note}>{r.name}</span> },
    { key: 'day', label: 'Спрос, ГВт', align: 'r', title: 'Средняя мощность за последние сутки', get: (r) => r.day, render: (r) => gw(r.day) },
    { key: 'y1', label: 'Год', align: 'r', title: 'Последние 12 месяцев к предыдущим 12', get: (r) => r.y1, render: (r) => fmtPct(r.y1, 1) },
    { key: 'm1', label: '28 дней', align: 'r', title: 'Последние 28 дней к тем же дням год назад; сильно зависит от погоды', get: (r) => r.m1, render: (r) => fmtPct(r.m1, 1) },
    { key: 'gas', label: 'Газ', align: 'r', title: 'Доля газа в выработке за 28 дней', get: (r) => r.gas, render: (r) => pct(r.gas) },
    { key: 'green', label: 'Ветер+солнце', align: 'r', title: 'Доля ветра и солнца в выработке за 28 дней', get: (r) => r.green, render: (r) => pct(r.green) },
    { key: 'spark', label: '90 дн.', render: (r) => <Sparkline data={r.spark} tone="accent" fill={false} /> },
  ], [])
  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Спрос США за сутки" value={us ? `${gw(us.day)} ГВт` : '…'} sub={us && `${fmtPct(us.dayYoy, 1)} к тому же дню год назад · ${ruDate(us.date)}`} />
        <KpiTile label="Спрос США за 12 месяцев" value={us ? fmtPct(us.y1, 1) : '…'} sub="к предыдущим 12 месяцам" />
        <KpiTile label="Быстрее всех растёт" value={grow?.name ?? '…'} sub={grow && `${fmtPct(grow.y1, 1)} за 12 месяцев`} />
        <KpiTile label="Доля газа в выработке" value={us ? pct(us.gas) : '…'} sub={us && `28 дней · ветер и солнце ${pct(us.green)}`} />
      </div>
      {st.status === 'error' && <ErrorBox source="Электроэнергия США (EIA)" error={st.error} onRetry={st.reload} />}
      {st.status !== 'error' && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <Box title="Регионы США" className="order-2 xl:order-1">{!all.length ? <Loading what="EIA" /> : <DataTable rows={all} cols={cols} rowKey={(r) => r.id} onRow={(r) => choose(r.id)} selected={sel?.id} initialSort={{ key: 'day', dir: 'desc' }} maxHeight={700} />}</Box>
          <div ref={panel} className="order-1 min-w-0 scroll-mt-28 xl:order-2">{sel ? <RegionPanel r={sel} hourTo={st.data!.hourTo} metric={metric} setMetric={setMetric} /> : <Box title="Регион"><Loading what="EIA" /></Box>}</div>
        </div>
      )}
      <SourceBar sources={[{ name: 'U.S. EIA · Hourly Electric Grid Monitor (EIA-930)', href: 'https://www.eia.gov/electricity/gridmonitor/', dataTime: st.data?.hourTo ?? null, fetchedAt: st.fetchedAt,
        delayNote: 'EIA публикует файл раз в день и уточняет задним числом', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' }]} />
    </div>
  )
}

function RegionPanel({ r, hourTo, metric, setMetric }: { r: Region; hourTo: number; metric: Key; setMetric: (k: Key) => void }) {
  const [week, setWeek] = useState(false)
  const chart = useMemo(() => {
    if (week) {
      const n = r.hd.length
      return { a: r.hd, b: r.hf, raw: null as Arr | null, names: ['спрос по часам', 'прогноз на сутки вперёд'] as const, label: (i: number) => { const s = new Date(hourTo - (n - 1 - i) * 3600000).toISOString(); return `${ruDate(s)} ${s.slice(11, 16)} UTC` },
        ticks: r.hd.map((_, i) => ({ i, d: new Date(hourTo - (n - 1 - i) * 3600000).toISOString() })).filter((q) => q.d.slice(11, 13) === '00').map((q) => ({ i: q.i, t: `${q.d.slice(8, 10)}.${q.d.slice(5, 7)}` })) }
    }
    const v = r.s[metric], sm = smooth(v), n = v.length, k = n - YEAR, dates = r.dates.slice(k)
    return { a: sm.slice(k), b: sm.slice(Math.max(0, k - YEAR), n - YEAR), raw: v.slice(k), names: ['последние 12 месяцев', 'годом раньше'] as const, label: (i: number) => ruDate(dates[i]),
      ticks: dates.map((d, i) => ({ i, d })).filter((q) => q.d.slice(8) === '01').map((q) => ({ i: q.i, t: `${q.d.slice(5, 7)}.${q.d.slice(2, 4)}` })) }
  }, [r, hourTo, metric, week])
  const max = Math.max(...r.mix.map((m) => m.share))
  return (
    <Box title={r.note ? `${r.name} · ${r.note}` : r.name}>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        {([['Спрос за сутки', `${gw(r.day)} ГВт`, ruDate(r.date)], ['12 месяцев', fmtPct(r.y1, 1), 'к предыдущим 12'], ['28 дней', fmtPct(r.m1, 1), 'к прошлому году']] as const).map(([k, v, sub], i) => (
          <div key={k} className={'min-w-0 px-3 py-2.5 ' + (i < 2 ? 'border-r border-[var(--alt-line)]' : '')}>
            <div className="alt-cap">{k}</div><div className="num mt-1 text-[16px] leading-tight text-[var(--alt-fg)] sm:text-[20px]">{v}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">{sub}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5 border-b border-[var(--alt-line)] px-3 py-2">
        <button type="button" className={CHIP} aria-pressed={week} onClick={() => setWeek(true)}>7 дней по часам</button>
        {(['demand', ...FUEL.map(([k]) => k)] as Key[]).map((k) => <button key={k} type="button" className={CHIP} aria-pressed={!week && metric === k} onClick={() => { setWeek(false); setMetric(k) }}>{LABEL[k]}</button>)}
      </div>
      <Chart key={week ? 'w' : metric} {...chart} title={week ? 'Спрос' : LABEL[metric]} zero={!week && metric !== 'demand'} />
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5">
        <div className="alt-cap mb-1.5">Из чего делают электричество · 28 дней и изменение за год</div>
        {r.mix.map((m) => (
          <button key={m.k} type="button" onClick={() => { setWeek(false); setMetric(m.k) }} className="pw-mix num flex w-full items-center gap-3 py-[3px] text-left text-[11.5px] hover:bg-[var(--alt-panel-2)]">
            <span className="w-[58px] shrink-0 text-[var(--alt-fg-2)]">{LABEL[m.k]}</span>
            <span className="h-[8px] min-w-0 flex-1"><span className="block h-full rounded-r-[3px] bg-[var(--alt-accent)]" style={{ width: `${max ? (m.share / max) * 100 : 0}%` }} /></span>
            <span className="w-[42px] shrink-0 text-right text-[var(--alt-fg)]">{pct(m.share)}</span>
            <span className="w-[72px] shrink-0 whitespace-nowrap text-right text-[var(--alt-fg-3)]">{Number.isFinite(m.dpp) ? `${m.dpp > 0 ? '+' : ''}${m.dpp.toFixed(1)} п.п.` : '—'}</span>
          </button>
        ))}
        <div className="mt-2 text-[11px] leading-relaxed text-[var(--alt-fg-3)]">Спрос сильно зависит от погоды: за месяц его чаще меняют жара и холод, чем экономика. Рост за 12 месяцев надёжнее, но и в нём есть погода. Разрыв линии — не все энергосистемы прислали данные. Батареи и гидронакопители в доли не входят. Не является инвестиционной рекомендацией.</div>
      </div>
    </Box>
  )
}

function Chart({ a, b, raw, names, label, ticks, title, zero }: { a: Arr; b: Arr; raw: Arr | null; names: readonly [string, string]; label: (i: number) => string; ticks: { i: number; t: string }[]; title: string; zero: boolean }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360), [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  const n = a.length, vals = [...num(a), ...num(b)]
  if (num(a).length < 2) return <div className="num px-3 py-8 text-center text-[11px] text-[var(--alt-fg-3)]">Нет данных за этот период</div>
  const H = 230, pl = 44, pr = 12, lo0 = Math.min(...vals), hi0 = Math.max(...vals), pad = (hi0 - lo0 || 1) * 0.08, lo = zero ? Math.min(0, lo0) : lo0 - pad, hi = hi0 + pad || 1
  const x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr), y = (v: number) => 10 + (1 - (v - lo) / (hi - lo)) * (H - 34)
  const line = (q: Arr) => q.map((v, i) => (v == null ? '' : `${i && q[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)).join('')
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (n - 1))))) }
  const step = w > 520 || ticks.length < 9 ? 1 : 3, h = hover, A = h == null ? null : a[h], B = h == null ? null : b[h]
  return (
    <div ref={wrap} className="relative">
      <div className="num flex flex-wrap gap-x-4 px-3 pt-2.5 text-[10.5px] text-[var(--alt-fg-2)]"><span>{title}, ГВт{raw ? ' · среднее за 7 дней' : ''}</span><span><span className="alt-acc">━</span> {names[0]}</span><span><span className="text-[var(--alt-fg-3)]">╍</span> {names[1]}</span></div>
      <svg width={w} height={H} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} className="block select-none" style={{ touchAction: 'pan-y' }} role="img" aria-label={`${title}: ${names[0]} и ${names[1]}`}>
        {[0, 1, 2, 3].map((k) => { const v = lo + ((hi - lo) * k) / 3; return <g key={k}><line x1={pl} x2={w - pr} y1={y(v)} y2={y(v)} stroke="var(--alt-line)" /><text x={pl - 5} y={y(v) + 3} fontSize={9} textAnchor="end" fill="var(--alt-fg-3)" className="num">{gw(v)}</text></g> })}
        {ticks.filter((_, k) => k % step === 0).map((q) => <text key={q.i} x={x(q.i)} y={H - 6} fontSize={9} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{q.t}</text>)}
        <path d={line(b)} fill="none" stroke="var(--alt-fg-3)" strokeWidth={1.4} strokeDasharray="4 3" />
        <path className="pw-line" d={line(a)} fill="none" stroke="var(--alt-accent)" strokeWidth={1.8} />
        {h != null && <><line x1={x(h)} x2={x(h)} y1={8} y2={H - 22} stroke="var(--alt-fg-3)" />{A != null && <circle cx={x(h)} cy={y(A)} r={3.5} fill="var(--alt-accent)" />}</>}
      </svg>
      {h != null && (
        <div className="pw-tip num pointer-events-none absolute top-9 w-[182px] border border-[var(--alt-line-2)] bg-[var(--alt-panel)] px-2 py-1.5 text-[10.5px] text-[var(--alt-fg)]" style={{ left: x(h) > w / 2 ? Math.max(0, x(h) - 192) : x(h) + 10 }}>
          <div className="text-[var(--alt-fg-3)]">{label(h)}</div>
          <div><span className="alt-acc">■</span> {A == null ? 'нет данных' : `${gw(A)} ГВт`}</div>
          <div className="text-[var(--alt-fg-2)]"><span className="text-[var(--alt-fg-3)]">■</span> {B == null ? 'нет данных' : `${gw(B)} ГВт · ${raw ? 'годом раньше' : 'прогноз'}`}</div>
          {A != null && B != null && B > 0 && <div>разница {fmtPct(A / B - 1, 1)}</div>}
          {raw?.[h] != null && <div className="text-[var(--alt-fg-3)]">за сам день {gw(raw[h])} ГВт</div>}
        </div>
      )}
    </div>
  )
}
