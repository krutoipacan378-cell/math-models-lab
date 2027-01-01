/**
 * Alt Data → Positioning: отчёт CFTC Commitments of Traders (legacy, только фьючерсы), публичный Socrata API без ключа.
 * Крупные спекулянты = Non-Commercial, хеджеры = Commercial. Позиции — на вторник, публикация обычно в пятницу.
 * COT-индекс = (нетто − минимум) / (максимум − минимум) за последние 156 недель: 100 — самый большой нетто-лонг за 3 года, 0 — самый маленький.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, DataTable, ErrorBox, KV, KpiTile, Loading, SourceBar, StaleNote, fmtNum, fmtPct, toneCls, useAltData, type Col } from '../components'

const API = 'https://publicreporting.cftc.gov/resource/6dca-aqww.json'
const WEEKS = 156
const DAY = 86400000

type Group = 'Энергия' | 'Металлы' | 'Зерно и сырьё' | 'Индексы' | 'Валюты' | 'Облигации' | 'Крипта'
const GROUPS: Group[] = ['Энергия', 'Металлы', 'Индексы', 'Валюты', 'Облигации', 'Крипта', 'Зерно и сырьё']
/** код контракта CFTC → название и группа */
const MARKETS: [string, string, Group][] = [
  ['067651', 'Нефть WTI', 'Энергия'], ['06765T', 'Нефть Brent', 'Энергия'], ['023651', 'Природный газ', 'Энергия'], ['111659', 'Бензин RBOB', 'Энергия'], ['022651', 'Дизель ULSD', 'Энергия'],
  ['088691', 'Золото', 'Металлы'], ['084691', 'Серебро', 'Металлы'], ['085692', 'Медь', 'Металлы'], ['076651', 'Платина', 'Металлы'], ['075651', 'Палладий', 'Металлы'],
  ['13874A', 'S&P 500 E-mini', 'Индексы'], ['209742', 'Nasdaq-100 mini', 'Индексы'], ['239742', 'Russell 2000 mini', 'Индексы'], ['1170E1', 'VIX', 'Индексы'],
  ['098662', 'Индекс доллара', 'Валюты'], ['099741', 'Евро', 'Валюты'], ['097741', 'Иена', 'Валюты'], ['096742', 'Фунт', 'Валюты'], ['092741', 'Франк', 'Валюты'], ['232741', 'Австрал. доллар', 'Валюты'], ['090741', 'Канад. доллар', 'Валюты'],
  ['042601', 'US Treasury 2Y', 'Облигации'], ['044601', 'US Treasury 5Y', 'Облигации'], ['043602', 'US Treasury 10Y', 'Облигации'], ['020601', 'US Treasury Bond', 'Облигации'],
  ['133741', 'Bitcoin CME', 'Крипта'], ['146021', 'Ether CME', 'Крипта'],
  ['002602', 'Кукуруза', 'Зерно и сырьё'], ['001602', 'Пшеница SRW', 'Зерно и сырьё'], ['005602', 'Соя', 'Зерно и сырьё'], ['083731', 'Кофе', 'Зерно и сырьё'], ['080732', 'Сахар', 'Зерно и сырьё'], ['073732', 'Какао', 'Зерно и сырьё'], ['033661', 'Хлопок', 'Зерно и сырьё'],
]

const FIELDS = ['report_date_as_yyyy_mm_dd', 'cftc_contract_market_code', 'open_interest_all', 'noncomm_positions_long_all', 'noncomm_positions_short_all', 'comm_positions_long_all', 'comm_positions_short_all'] as const
/** [дата, код, открытый интерес, спек. лонг, спек. шорт, хедж. лонг, хедж. шорт] */
type Row = [string, string, number, number, number, number, number]

// дата начала меняется раз в месяц, чтобы ссылка (и ключ кэша) не менялась каждый день
const since = (() => { const d = new Date(Date.now() - (WEEKS * 7 + 45) * DAY); return d.toISOString().slice(0, 8) + '01' })()
const COT_URL = API + '?' + new URLSearchParams({
  $select: FIELDS.join(','),
  $where: `report_date_as_yyyy_mm_dd >= '${since}' and cftc_contract_market_code in(${MARKETS.map((m) => `'${m[0]}'`).join(',')})`,
  $order: 'report_date_as_yyyy_mm_dd,cftc_contract_market_code', $limit: '20000',
})
const problem = (j: unknown) => (!Array.isArray(j) ? 'CFTC: ' + ((j as { message?: string })?.message ?? 'ответ не список') : !j.length ? 'CFTC вернул пустой список' : null)
const shrink = (j: unknown): Row[] => (j as Record<string, string>[]).map((r) => FIELDS.map((f, i) => (i === 0 ? r[f].slice(0, 10) : i === 1 ? r[f] : Number(r[f]))) as unknown as Row)

type Market = {
  code: string; name: string; group: Group; dates: string[]; spec: number[]; comm: number[]; oi: number[]
  long: number; short: number; cLong: number; cShort: number
  net: number; netOi: number; chg: number; chgOi: number; idx: number; lo: number; hi: number
}
function build(rows: Row[]): Market[] {
  return MARKETS.flatMap(([code, name, group]) => {
    const r = rows.filter((x) => x[1] === code && x.slice(2).every((v) => Number.isFinite(v))).slice(-WEEKS)
    if (r.length < 2) return []
    const spec = r.map((x) => x[3] - x[4]), comm = r.map((x) => x[5] - x[6]), oi = r.map((x) => x[2]), L = r.length - 1
    const lo = Math.min(...spec), hi = Math.max(...spec), chg = spec[L] - spec[L - 1]
    return [{ code, name, group, dates: r.map((x) => x[0]), spec, comm, oi, long: r[L][3], short: r[L][4], cLong: r[L][5], cShort: r[L][6],
      net: spec[L], netOi: spec[L] / oi[L], chg, chgOi: chg / oi[L], idx: hi > lo ? ((spec[L] - lo) / (hi - lo)) * 100 : NaN, lo, hi }]
  })
}
const CHIP = 'pos-chip num touch-hit border border-[var(--alt-line-2)] px-2 py-1 text-[13px] text-[var(--alt-fg-2)] hover:text-[var(--alt-fg)] aria-pressed:border-[var(--alt-accent)] aria-pressed:text-[var(--alt-accent)]'
const signed = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmtNum(Math.abs(v), 0)
const ruDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`

export default function Positioning() {
  const st = useAltData<Row[], Market[]>(COT_URL, 3 * 3600000, build, { timeoutMs: 40000, validate: problem, shrink })
  const all = useMemo(() => st.data ?? [], [st.data])
  const [group, setGroup] = useState<Group | null>(null)
  const [pick, setPick] = useState('067651')
  const panel = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => (group ? all.filter((m) => m.group === group) : all), [all, group])
  const sel = all.find((m) => m.code === pick) ?? all[0]
  const last = all.reduce((m, x) => { const d = x.dates[x.dates.length - 1]; return d > m ? d : m }, '')
  const byIdx = useMemo(() => all.filter((m) => Number.isFinite(m.idx)).sort((a, b) => b.idx - a.idx), [all])
  const top = byIdx[0], bottom = byIdx[byIdx.length - 1]
  const mover = useMemo(() => all.slice().sort((a, b) => Math.abs(b.chgOi) - Math.abs(a.chgOi))[0], [all])
  const choose = (code: string) => {
    setPick(code)
    if (window.innerWidth < 1280) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const cols: Col<Market>[] = useMemo(() => [
    { key: 'name', label: 'Рынок', mono: false, get: (m) => m.name },
    { key: 'net', label: 'Нетто', align: 'r', title: 'Лонги минус шорты крупных спекулянтов, контрактов', get: (m) => m.net, render: (m) => <span className={toneCls(m.net)}>{signed(m.net)}</span> },
    { key: 'netOi', label: '% от ОИ', align: 'r', title: 'Нетто-позиция в процентах от открытого интереса', get: (m) => m.netOi, render: (m) => fmtPct(m.netOi, 1) },
    { key: 'chg', label: 'За неделю', align: 'r', title: 'Изменение нетто-позиции за неделю; сортировка — в долях открытого интереса', get: (m) => m.chgOi, render: (m) => <span className={toneCls(m.chg)}>{signed(m.chg)}</span> },
    { key: 'idx', label: 'Индекс 3 г.', align: 'r', title: '0 — минимум нетто-позиции за 3 года, 100 — максимум', get: (m) => m.idx, render: (m) => <IdxBar v={m.idx} /> },
    { key: 'spark', label: '52 нед.', spark: (m) => m.spec.slice(-52) },
  ], [])

  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Ближе всего к максимуму за 3 года" value={top?.name ?? '—'} sub={top && `индекс ${top.idx.toFixed(0)} · нетто ${signed(top.net)}`} />
        <KpiTile label="Ближе всего к минимуму за 3 года" value={bottom?.name ?? '—'} sub={bottom && `индекс ${bottom.idx.toFixed(0)} · нетто ${signed(bottom.net)}`} />
        <KpiTile label="Главный сдвиг за неделю" value={mover?.name ?? '—'} sub={mover && `${signed(mover.chg)} контр. · ${fmtPct(mover.chgOi, 1)} от ОИ`} />
        <KpiTile label="Отчёт на дату" value={last ? ruDate(last) : '—'} sub={all.length ? `рынков: ${all.length} · позиции на вторник` : undefined} />
      </div>
      {st.status === 'error' && <ErrorBox source="CFTC Commitments of Traders" error={st.error} onRetry={st.reload} />}
      <StaleNote st={st} />

      {st.status !== 'error' && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Box title="Крупные спекулянты · нетто-позиции" className="order-2 xl:order-1">
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--alt-line)] px-3 py-2">
              <button type="button" className={CHIP} aria-pressed={!group} onClick={() => setGroup(null)}>Все</button>
              {GROUPS.map((g) => <button key={g} type="button" className={CHIP} aria-pressed={group === g} onClick={() => setGroup(group === g ? null : g)}>{g}</button>)}
            </div>
            {!all.length ? <Loading what="CFTC" /> : <DataTable rows={rows} cols={cols} rowKey={(m) => m.code} onRow={(m) => choose(m.code)} selected={sel?.code} initialSort={{ key: 'idx', dir: 'desc' }} maxHeight={640} />}
          </Box>
          <div ref={panel} className="order-1 min-w-0 scroll-mt-28 xl:order-2">{sel ? <MarketPanel m={sel} /> : <Box title="Рынок"><Loading what="CFTC" /></Box>}</div>
        </div>
      )}
      <SourceBar sources={[{ name: 'CFTC Commitments of Traders · legacy, только фьючерсы', href: 'https://publicreporting.cftc.gov/d/6dca-aqww', dataTime: last ? Date.parse(last + 'T21:00:00Z') : null, fetchedAt: st.fetchedAt,
        delayNote: 'позиции на вторник, CFTC публикует их обычно в пятницу', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' }]} />
    </div>
  )
}

/** Положение в диапазоне за 3 года: шкала 0–100 с меткой. */
function IdxBar({ v }: { v: number }) {
  if (!Number.isFinite(v)) return <>—</>
  return (
    <span className="inline-flex items-center gap-2">
      <span className="relative hidden h-[3px] w-[52px] bg-[var(--alt-line-2)] sm:inline-block"><span className="absolute top-[-3px] h-[9px] w-[3px] bg-[var(--market)]" style={{ left: `calc(${v}% - 1.5px)` }} /></span>
      <span className="inline-block w-[24px] text-right">{v.toFixed(0)}</span>
    </span>
  )
}

function MarketPanel({ m }: { m: Market }) {
  return (
    <Box title={`${m.name} · ${m.group}`}>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        {([['Нетто спекулянтов', signed(m.net), toneCls(m.net), `${fmtPct(m.netOi, 1)} от ОИ`], ['За неделю', signed(m.chg), toneCls(m.chg), `${fmtPct(m.chgOi, 1)} от ОИ`], ['Индекс 3 года', Number.isFinite(m.idx) ? m.idx.toFixed(0) : '—', 'text-[var(--alt-fg)]', 'из 100']] as const).map(([k, v, cls, sub], i) => (
          <div key={k} className={'min-w-0 px-3 py-2.5 ' + (i < 2 ? 'border-r border-[var(--alt-line)]' : '')}>
            <div className="alt-cap">{k}</div><div className={'num mt-1 text-[18px] leading-none sm:text-[22px] ' + cls}>{v}</div><div className="num mt-1 text-[13px] text-[var(--alt-fg-3)]">{sub}</div>
          </div>
        ))}
      </div>
      <div className="alt-cap px-3 pt-2.5">Нетто-позиции, контрактов · {m.dates.length} недель</div>
      <NetChart m={m} />
      <div className="border-t border-[var(--alt-line)]">
        <KV rows={[
          ['Спекулянты', `лонг ${fmtNum(m.long, 0)} · шорт ${fmtNum(m.short, 0)}`],
          ['Хеджеры', `лонг ${fmtNum(m.cLong, 0)} · шорт ${fmtNum(m.cShort, 0)}`],
          ['Открытый интерес', fmtNum(m.oi[m.oi.length - 1], 0)],
          ['Диапазон 3 года', `${signed(m.lo)} … ${signed(m.hi)}`],
        ]} />
      </div>
      <div className="px-3 py-2.5 text-[13px] leading-relaxed text-[var(--alt-fg-3)]">
        Индекс показывает, где позиция спекулянтов внутри своего диапазона за 3 года: 100 — максимум, 0 — минимум. Это не прогноз цены: крайние значения могут держаться месяцами.
        {m.group === 'Облигации' && ' Большие шорты по Treasuries часто связаны с арбитражем «облигация против фьючерса», а не со ставкой на падение.'} Не является инвестиционной рекомендацией.
      </div>
    </Box>
  )
}

/** Нетто спекулянтов и хеджеров по неделям, наведение — значения на дату. */
function NetChart({ m }: { m: Market }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360), [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  useEffect(() => setHover(null), [m.code])
  const H = 230, pl = 56, pr = 10, pt = 10, pb = 20, n = m.dates.length
  const v = [...m.spec, ...m.comm, 0], lo0 = Math.min(...v), hi0 = Math.max(...v), padY = (hi0 - lo0 || 1) * 0.06, lo = lo0 - padY, hi = hi0 + padY
  const x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr), y = (a: number) => pt + (1 - (a - lo) / (hi - lo)) * (H - pt - pb)
  const path = (a: number[]) => a.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`).join('')
  const raw = (hi - lo) / 4, p10 = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 5, 10].map((k) => k * p10).find((s) => s >= raw)!
  const ticks: number[] = []; for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) ticks.push(t)
  const short = (a: number) => (Math.abs(a) >= 1e6 ? +(a / 1e6).toFixed(1) + ' млн' : Math.abs(a) >= 1000 ? +(a / 1000).toFixed(1) + ' тыс' : String(Math.round(a)))
  const years = m.dates.map((d, i) => ({ d, i })).filter(({ d, i }) => i > 0 && d.slice(0, 4) !== m.dates[i - 1].slice(0, 4))
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (n - 1))))) }
  return (
    <div ref={wrap} className="relative">
      <svg width={w} height={H} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} className="block select-none" style={{ touchAction: 'pan-y' }} role="img" aria-label={`${m.name}: нетто-позиции спекулянтов и хеджеров`}>
        {ticks.map((t) => <g key={t}><line x1={pl} x2={w - pr} y1={y(t)} y2={y(t)} stroke={Math.abs(t) < step / 1e6 ? 'var(--alt-fg-3)' : 'var(--alt-line)'} /><text x={pl - 5} y={y(t) + 3} fontSize={13} textAnchor="end" fill="var(--alt-fg-3)" className="num">{short(t)}</text></g>)}
        {years.map(({ d, i }) => <g key={d}><line x1={x(i)} x2={x(i)} y1={pt} y2={H - pb} stroke="var(--alt-line)" /><text x={x(i)} y={H - 6} fontSize={13} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{d.slice(0, 4)}</text></g>)}
        <path d={path(m.comm)} fill="none" stroke="var(--s3)" strokeWidth={1.75} strokeDasharray="6 3" /><path d={path(m.spec)} fill="none" stroke="var(--s1)" strokeWidth={2} />
        {hover != null && <><line x1={x(hover)} x2={x(hover)} y1={pt} y2={H - pb} stroke="var(--alt-fg-3)" /><circle cx={x(hover)} cy={y(m.comm[hover])} r={3.5} fill="var(--s3)" /><circle cx={x(hover)} cy={y(m.spec[hover])} r={3.5} fill="var(--s1)" /></>}
      </svg>
      {hover != null && (
        <div className="alt-pos-tip num pointer-events-none absolute top-2 w-[176px] border border-[var(--alt-line-2)] bg-[var(--alt-panel)] px-2 py-1.5 text-[13px] text-[var(--alt-fg)]" style={{ left: x(hover) > w / 2 ? Math.max(0, x(hover) - 186) : x(hover) + 10 }}>
          <div className="text-[var(--alt-fg-3)]">{ruDate(m.dates[hover])}</div>
          <div><span style={{ color: 'var(--s1)' }}>■</span> спекулянты {signed(m.spec[hover])}</div><div><span style={{ color: 'var(--s3)' }}>■</span> хеджеры {signed(m.comm[hover])}</div>
        </div>
      )}
      <div className="num flex gap-4 px-3 pb-2 text-[13px] text-[var(--alt-fg-2)]"><span><span style={{ color: 'var(--s1)' }}>━</span> крупные спекулянты</span><span><span style={{ color: 'var(--s3)' }}>╍</span> хеджеры</span></div>
    </div>
  )
}
