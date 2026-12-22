/**
 * Alt Data → Attention: просмотры статей английской Википедии как мера интереса публики.
 * Данные собирает scripts/fetch_attention.py раз в день (public/data/attention.json): у API лимит ~20 запросов в минуту,
 * поэтому грузить десятки статей из браузера посетителя нельзя. Темы — src/alt/attention.config.json.
 * «К обычному» = просмотры за последний день / медиана 28 дней до него.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, Loading, SourceBar, fmtNum, fmtPct, toneCls, useAltData, type Col } from '../components'
import { useSeries, type Series } from '../../lib/marketData'
import CONFIG from '../attention.config.json'

const DAY = 86400000
const URL_ = import.meta.env.BASE_URL + 'data/attention.json'
type File = { updated: string; items: { article: string; title: string; from: string; v: (number | null)[] }[] }
type Spike = { date: string; views: number; x: number }
type Topic = { id: string; name: string; group: string; asset: string | null; title: string; dates: string[]; v: (number | null)[]; last: number; base: number; x: number; week: number; spark: number[]; spikes: Spike[] }

const num = (a: (number | null)[]) => a.filter((q): q is number => q != null)
const median = (a: (number | null)[]) => { const s = num(a).sort((p, q) => p - q), n = s.length; return n ? (n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN }
const mean = (a: (number | null)[]) => { const s = num(a); return s.length ? s.reduce((p, q) => p + q, 0) / s.length : NaN }
const ruDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const times = (x: number) => (Number.isFinite(x) ? '×' + x.toFixed(x < 10 ? 1 : 0) : '—')

/** Крупнейшие всплески за год: не ниже ×2 к медиане 28 дней до него, не чаще одного за две недели. */
function findSpikes(dates: string[], v: (number | null)[]): Spike[] {
  const all: (Spike & { i: number })[] = []
  for (let i = Math.max(28, v.length - 365); i < v.length; i++) {
    const q = v[i], b = median(v.slice(i - 28, i))
    if (q != null && b > 0 && q / b >= 2) all.push({ i, date: dates[i], views: q, x: q / b })
  }
  const out: typeof all = []
  for (const s of all.sort((a, b) => b.x - a.x)) { if (out.length === 6) break; if (out.every((o) => Math.abs(o.i - s.i) >= 14)) out.push(s) }
  return out
}
function build(f: File): Topic[] {
  const by = new Map(f.items.map((x) => [x.article, x]))
  return CONFIG.flatMap((c) => {
    const r = by.get(c.article); if (!r || num(r.v).length < 60) return []
    const t0 = Date.parse(r.from), dates = r.v.map((_, i) => new Date(t0 + i * DAY).toISOString().slice(0, 10)), n = r.v.length
    const last = r.v[n - 1] ?? NaN, base = median(r.v.slice(n - 29, n - 1))
    return [{ id: c.article, name: c.name, group: c.group, asset: c.asset, title: r.title, dates, v: r.v, last, base, x: last / base, week: mean(r.v.slice(-7)) / median(r.v.slice(-97, -7)) - 1, spark: num(r.v.slice(-90)), spikes: findSpikes(dates, r.v) }]
  })
}

const GROUPS = [...new Set(CONFIG.map((c) => c.group))]
const CHIP = 'att-chip num touch-hit border border-[var(--alt-line-2)] px-2 py-1 text-[11px] text-[var(--alt-fg-2)] hover:text-[var(--alt-fg)] aria-pressed:border-[var(--alt-accent)] aria-pressed:text-[var(--alt-accent)]'
const xCls = (x: number) => (x >= 2 ? 'text-[var(--alt-warn)]' : '')

export default function Attention() {
  const st = useAltData<File, Topic[]>(URL_, 30 * 60000, build, { validate: (j) => (Array.isArray((j as File)?.items) ? null : 'нет списка статей'), init: { cache: 'no-cache' } })
  const all = useMemo(() => st.data ?? [], [st.data])
  const [group, setGroup] = useState<string | null>(null), [pick, setPick] = useState('Nvidia')
  const panel = useRef<HTMLDivElement>(null)
  const rows = useMemo(() => (group ? all.filter((t) => t.group === group) : all), [all, group])
  const sel = all.find((t) => t.id === pick) ?? all[0]
  const last = all.reduce((m, t) => { const d = t.dates[t.dates.length - 1]; return d > m ? d : m }, '')
  // у статей с малой аудиторией скачки случайны — в плитки берём от 150 просмотров в день
  const big = useMemo(() => all.filter((t) => t.base >= 150 && Number.isFinite(t.x)), [all])
  const best = (f: (t: Topic) => number) => big.reduce<Topic | null>((m, t) => (!m || f(t) > f(m) ? t : m), null)
  const spike = best((t) => t.x), week = best((t) => t.week), top = best((t) => t.last)
  const choose = (id: string) => { setPick(id); if (window.innerWidth < 1280) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  const cols: Col<Topic>[] = useMemo(() => [
    { key: 'name', label: 'Тема', mono: false, get: (t) => t.name, render: (t) => <span title={t.title}>{t.name}</span> },
    { key: 'last', label: 'За день', align: 'r', title: 'Просмотров статьи за последний день', get: (t) => t.last, render: (t) => fmtNum(t.last, 0) },
    { key: 'x', label: 'К обычному', align: 'r', title: 'Во сколько раз больше медианы предыдущих 28 дней', get: (t) => t.x, render: (t) => <span className={xCls(t.x)}>{times(t.x)}</span> },
    { key: 'week', label: 'Неделя', align: 'r', title: 'Среднее за 7 дней против медианы предыдущих 90 дней', get: (t) => t.week, render: (t) => fmtPct(t.week, 0) },
    { key: 'spark', label: '90 дн.', spark: (t) => t.spark },
  ], [])

  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Самый сильный всплеск за день" value={spike?.name ?? '—'} sub={spike && `${times(spike.x)} к обычному · ${fmtNum(spike.last, 0)}`} />
        <KpiTile label="Рост интереса за неделю" value={week?.name ?? '—'} sub={week && `${fmtPct(week.week, 0)} к медиане 90 дней`} />
        <KpiTile label="Больше всего просмотров" value={top?.name ?? '—'} sub={top && `${fmtNum(top.last, 0)} за день`} />
        <KpiTile label="Данные за день" value={last ? ruDate(last) : '—'} sub={all.length ? `тем: ${all.length} · английская Википедия` : undefined} />
      </div>
      {st.status === 'error' && <ErrorBox source="Просмотры Википедии" error={st.error} onRetry={st.reload} />}
      {st.status !== 'error' && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <Box title="Интерес публики" className="order-2 xl:order-1">
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--alt-line)] px-3 py-2">
              <button type="button" className={CHIP} aria-pressed={!group} onClick={() => setGroup(null)}>Все</button>
              {GROUPS.map((g) => <button key={g} type="button" className={CHIP} aria-pressed={group === g} onClick={() => setGroup(group === g ? null : g)}>{g}</button>)}
            </div>
            {!all.length ? <Loading what="Википедия" /> : <DataTable rows={rows} cols={cols} rowKey={(t) => t.id} onRow={(t) => choose(t.id)} selected={sel?.id} initialSort={{ key: 'x', dir: 'desc' }} maxHeight={700} />}
          </Box>
          <div ref={panel} className="order-1 min-w-0 scroll-mt-28 xl:order-2">{sel ? <TopicPanel key={sel.id} t={sel} /> : <Box title="Тема"><Loading what="Википедия" /></Box>}</div>
        </div>
      )}
      <SourceBar sources={[{ name: 'Wikimedia Pageviews · английская Википедия, только люди', href: 'https://doc.wikimedia.org/generated-data-platform/aqs/analytics-api/', dataTime: last ? Date.parse(last + 'T23:59:59Z') : null, fetchedAt: st.fetchedAt,
        delayNote: 'просмотры за полные сутки UTC, собираются раз в день', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' }]} />
    </div>
  )
}

/** Изменение цены в этот день; null — торгов не было или нет данных. */
function dayMove(s: Series | null, d: string): number | null {
  const i = s ? s.t.indexOf(d) : -1
  return s && i > 0 ? s.c[i] / s.c[i - 1] - 1 : null
}

function TopicPanel({ t }: { t: Topic }) {
  const S = useSeries(t.asset)
  return (
    <Box title={`${t.name} · ${t.group}`} right={<a href={'https://en.wikipedia.org/wiki/' + encodeURIComponent(t.title.replace(/ /g, '_'))} target="_blank" rel="noopener noreferrer" className="num alt-acc text-[11px] hover:underline">статья ↗</a>}>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        {([['За день', fmtNum(t.last, 0), '', `обычно ${fmtNum(t.base, 0)}`], ['К обычному', times(t.x), xCls(t.x), 'медиана 28 дней'], ['Неделя', fmtPct(t.week, 0), '', 'к медиане 90 дней']] as const).map(([k, v, cls, sub], i) => (
          <div key={k} className={'min-w-0 px-3 py-2.5 ' + (i < 2 ? 'border-r border-[var(--alt-line)]' : '')}>
            <div className="alt-cap">{k}</div><div className={'num mt-1 text-[18px] leading-none sm:text-[22px] ' + (cls || 'text-[var(--alt-fg)]')}>{v}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">{sub}</div>
          </div>
        ))}
      </div>
      <Charts t={t} s={S.data} />
      {t.asset && !S.data && <div className="num px-3 pb-2 text-[10.5px] text-[var(--alt-fg-3)]">{S.loading ? 'Загрузка цены…' : 'Цена недоступна'}</div>}
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5">
        <div className="alt-cap mb-1.5">Крупнейшие всплески за год</div>
        {t.spikes.length ? t.spikes.map((s) => {
          const m = dayMove(S.data, s.date)
          return (
            <div key={s.date} className="att-spike num flex items-baseline justify-between gap-3 py-[3px] text-[11.5px]">
              <span className="text-[var(--alt-fg-2)]">{ruDate(s.date)}</span><span className="text-[var(--alt-fg)]">{fmtNum(s.views, 0)} <span className="text-[var(--alt-fg-3)]">{times(s.x)}</span></span>
              {S.data && <span className={'w-[112px] text-right ' + toneCls(m)}>{m == null ? <span className="text-[var(--alt-fg-3)]">торгов не было</span> : `${S.data.symbol} ${fmtPct(m, 1)}`}</span>}
            </div>
          )
        }) : <div className="text-[11.5px] text-[var(--alt-fg-3)]">За год не было дней с интересом вдвое выше обычного.</div>}
        <div className="mt-2 text-[11px] leading-relaxed text-[var(--alt-fg-3)]">Всплеск показывает, что тему массово читают, но не почему: причиной бывает и новость, и фильм, и сбой. Направление цены по нему не определить. Не является инвестиционной рекомендацией.</div>
      </div>
    </Box>
  )
}

const VIEW = '#38bdf8', PRICE = '#f5a524'
/** Просмотры и цена за год: два графика друг под другом с общей осью дат и общим наведением. */
function Charts({ t, s }: { t: Topic; s: Series | null }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360), [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  const dates = useMemo(() => t.dates.slice(-365), [t]), v = useMemo(() => t.v.slice(-365), [t]), n = dates.length
  // цена на каждый календарный день: в выходные — последнее закрытие
  const px = useMemo(() => {
    if (!s) return null
    let j = -1
    const out = dates.map((d) => { while (j + 1 < s.t.length && s.t[j + 1] <= d) j++; return j >= 0 ? s.c[j] : null })
    return num(out).length > 1 ? out : null
  }, [s, dates])
  const pl = 50, pr = 10, H1 = 170, H2 = 110, x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr)
  const short = (a: number) => (a >= 1e6 ? +(a / 1e6).toFixed(1) + ' млн' : a >= 10000 ? Math.round(a / 1000) + ' тыс' : a >= 1000 ? +(a / 1000).toFixed(1) + ' тыс' : a >= 10 || a === 0 ? String(Math.round(a)) : a.toFixed(2))
  const line = (a: (number | null)[], y: (q: number) => number) => a.map((q, i) => (q == null ? '' : `${i && a[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q).toFixed(1)}`)).join('')
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (n - 1))))) }
  const hi = Math.max(1, ...num(v)) * 1.05, y1 = (q: number) => 8 + (1 - q / hi) * (H1 - 28)
  const pv = px ? num(px) : [0, 1], plo = Math.min(...pv), phi = Math.max(...pv), pad = (phi - plo || 1) * 0.06, y2 = (q: number) => 8 + (1 - (q - plo + pad) / (phi - plo + 2 * pad)) * (H2 - 16)
  const months = dates.map((d, i) => ({ d, i })).filter(({ d }) => d.slice(8) === '01' && (w > 520 || +d.slice(5, 7) % 3 === 1))
  const events = { onPointerMove: move, onPointerDown: move, onPointerLeave: () => setHover(null), className: 'block select-none', style: { touchAction: 'pan-y' as const } }
  const guide = (H: number) => <>{months.map(({ d, i }) => <line key={d} x1={x(i)} x2={x(i)} y1={8} y2={H} stroke="var(--alt-line)" />)}{hover != null && <line x1={x(hover)} x2={x(hover)} y1={4} y2={H} stroke="var(--alt-fg-3)" />}</>
  const tick = (q: number, y: number) => <g key={q}><line x1={pl} x2={w - pr} y1={y} y2={y} stroke="var(--alt-line)" /><text x={pl - 5} y={y + 3} fontSize={9} textAnchor="end" fill="var(--alt-fg-3)" className="num">{short(q)}</text></g>
  return (
    <div ref={wrap} className="relative">
      <div className="num px-3 pt-2.5 text-[10.5px] text-[var(--alt-fg-2)]"><span style={{ color: VIEW }}>━</span> просмотров статьи в день</div>
      <svg width={w} height={H1} {...events} role="img" aria-label={`${t.name}: просмотры статьи за год`}>
        {guide(H1 - 20)}{[0, hi / 2.1, hi / 1.05].map((q) => tick(q, y1(q)))}
        {months.map(({ d, i }) => <text key={d} x={x(i)} y={H1 - 6} fontSize={9} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{d.slice(5, 7)}.{d.slice(2, 4)}</text>)}
        <path d={line(v, y1)} fill="none" stroke={VIEW} strokeWidth={1.6} />
        {hover != null && v[hover] != null && <circle cx={x(hover)} cy={y1(v[hover]!)} r={3.5} fill={VIEW} />}
      </svg>
      {px && <>
        <div className="num px-3 pt-1 text-[10.5px] text-[var(--alt-fg-2)]"><span style={{ color: PRICE }}>━</span> цена {s!.symbol}, $</div>
        <svg width={w} height={H2} {...events} role="img" aria-label={`Цена ${s!.symbol} за год`}>
          {guide(H2 - 8)}{[plo, phi].map((q) => tick(q, y2(q)))}
          <path d={line(px, y2)} fill="none" stroke={PRICE} strokeWidth={1.6} />
          {hover != null && px[hover] != null && <circle cx={x(hover)} cy={y2(px[hover]!)} r={3.5} fill={PRICE} />}
        </svg>
      </>}
      {hover != null && (
        <div className="att-tip num pointer-events-none absolute top-8 w-[150px] border border-[var(--alt-line-2)] bg-[var(--alt-panel)] px-2 py-1.5 text-[10.5px] text-[var(--alt-fg)]" style={{ left: x(hover) > w / 2 ? Math.max(0, x(hover) - 160) : x(hover) + 10 }}>
          <div className="text-[var(--alt-fg-3)]">{ruDate(dates[hover])}</div>
          <div><span style={{ color: VIEW }}>■</span> {v[hover] == null ? 'нет данных' : fmtNum(v[hover], 0)}</div>
          {px?.[hover] != null && <div><span style={{ color: PRICE }}>■</span> {fmtNum(px[hover], 2)} $</div>}
        </div>
      )}
    </div>
  )
}
