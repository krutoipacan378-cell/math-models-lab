/**
 * Alt Data → Insiders: сделки руководства с акциями своей компании (формы SEC, раскрытие через Yahoo Finance, без ключа).
 * Данные собирает scripts/fetch_data.py вместе с фундаменталом: до 150 последних записей на компанию (fundamentals.json).
 * Главное разделение: покупка и продажа на рынке — решение человека; гранты, опционы и подарки в суммы не входят.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, Loading, SourceBar, fmtNum, useAltData, type Col } from '../components'
import { useSeries, type Series } from '../../lib/marketData'
import { assetById } from '../../lib/assets'

const DAY = 86400000
const URL_ = import.meta.env.BASE_URL + 'data/fundamentals.json'
type Rec = { date: string | null; insider: string; pos: string; kind: 'sale' | 'buy' | 'other'; shares?: number | null; value?: number | null; text: string }
type File = Record<string, { updated?: string; insiders?: Rec[] }>
type Kind = 'buy' | 'sale' | 'award' | 'gift' | 'option' | 'other'
const KIND: Record<Kind, { label: string; cls: string }> = {
  buy: { label: 'Покупка', cls: 'alt-up' }, sale: { label: 'Продажа', cls: 'alt-down' }, award: { label: 'Грант акций', cls: '' },
  gift: { label: 'Подарок', cls: '' }, option: { label: 'Опцион', cls: '' }, other: { label: 'Прочее', cls: '' },
}
const POS: Record<string, string> = {
  'Chief Executive Officer': 'гендиректор', 'Chief Financial Officer': 'финдиректор', 'Chief Operating Officer': 'операционный директор', 'Chief Technology Officer': 'техдиректор',
  'General Counsel': 'главный юрист', Director: 'член совета директоров', Officer: 'руководитель', 'Divisional Officer': 'руководитель подразделения', President: 'президент',
  'Chairman of the Board': 'председатель совета', 'Officer and Director': 'руководитель и директор', 'Director and Beneficial Owner of more than 10% of a Class of Security': 'директор, владеет более 10%',
  Former: 'бывший руководитель',
  'Beneficial Owner of more than 10% of a Class of Security': 'владеет более 10%',
}
type Trade = { key: string; id: string; company: string; ticker: string; date: string; who: string; pos: string; kind: Kind; shares: number; value: number; price: string }
type Co = { id: string; name: string; ticker: string; trades: Trade[]; from: string; full: boolean; buy: number; sale: number; nBuy: number; sellers: number; last: string }

const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
const ruDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`
const usd = (v: number) => (v >= 999.5e6 ? `$${(v / 1e9).toFixed(2)} млрд` : v >= 1e6 ? `$${(v / 1e6).toFixed(1)} млн` : v >= 1000 ? `$${Math.round(v / 1000)} тыс` : `$${Math.round(v)}`)
const nice = (s: string) => s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase())
const kindOf = (r: Rec): Kind => (r.kind !== 'other' ? r.kind : /award|grant/i.test(r.text) ? 'award' : /gift/i.test(r.text) ? 'gift' : /conversion|exercise/i.test(r.text) ? 'option' : 'other')
const isMarket = (t: Trade) => (t.kind === 'buy' || t.kind === 'sale') && t.value > 0
const total = (a: Trade[]) => a.reduce((s, t) => s + t.value, 0)

function build(f: File): Co[] {
  const today = Date.now(), y = iso(today - 365 * DAY), q = iso(today - 90 * DAY)
  return Object.entries(f).flatMap(([id, v]) => {
    const a = assetById(id), recs = (v.insiders ?? []).filter((r) => r.date)
    if (!a || !recs.length) return []
    const ticker = a.yf ?? a.ticker
    const trades = recs.map((r, i): Trade => ({ key: id + i, id, company: a.name, ticker, date: r.date!, who: nice(r.insider), pos: POS[r.pos] ?? r.pos, kind: kindOf(r), shares: r.shares ?? 0, value: r.value ?? 0, price: r.text.match(/price ([\d.,]+(?: - [\d.,]+)?) per/)?.[1] ?? '' }))
      .sort((p, r) => (p.date < r.date ? 1 : p.date > r.date ? -1 : 0))
    const mk = trades.filter((t) => isMarket(t) && t.date >= y), from = trades[trades.length - 1].date
    const buys = mk.filter((t) => t.kind === 'buy'), sales = mk.filter((t) => t.kind === 'sale')
    return [{ id, name: a.name, ticker, trades, from, full: from <= y || recs.length < 150, buy: total(buys), sale: total(sales), nBuy: buys.length, sellers: new Set(sales.filter((t) => t.date >= q).map((t) => t.who)).size, last: mk[0]?.date ?? '' }]
  })
}

const CHIP = 'ins-chip num touch-hit border border-[var(--alt-line-2)] px-2 py-1 text-[11px] text-[var(--alt-fg-2)] hover:text-[var(--alt-fg)] aria-pressed:border-[var(--alt-accent)] aria-pressed:text-[var(--alt-accent)]'
type Filter = 'market' | 'buy' | 'sale' | 'all'
const FILTERS: [Filter, string][] = [['market', 'Покупки и продажи'], ['buy', 'Только покупки'], ['sale', 'Только продажи'], ['all', 'Все операции']]
const pass = (t: Trade, f: Filter) => (f === 'all' ? true : f === 'market' ? isMarket(t) : t.kind === f && isMarket(t))

export default function Insiders() {
  const st = useAltData<File, Co[]>(URL_, 30 * 60000, build, {
    cacheKey: 'insiders', init: { cache: 'no-cache' }, validate: (j) => (j && typeof j === 'object' && Object.values(j as File).some((x) => x.insiders?.length) ? null : 'в файле нет сделок'),
    shrink: (j) => Object.fromEntries(Object.entries(j as File).map(([k, v]) => [k, { updated: v.updated, insiders: v.insiders }])),
  })
  const upd = useAltData<{ updated: string }, number>(import.meta.env.BASE_URL + 'data/meta.json', 30 * 60000, (m) => Date.parse(m.updated), { cacheKey: 'meta-updated', init: { cache: 'no-cache' }, shrink: (m) => ({ updated: (m as { updated: string }).updated }) })
  const cos = useMemo(() => st.data ?? [], [st.data])
  const [pick, setPick] = useState('nvda'), [filter, setFilter] = useState<Filter>('market')
  const panel = useRef<HTMLDivElement>(null)
  const sel = cos.find((c) => c.id === pick) ?? cos[0]
  const all = useMemo(() => cos.flatMap((c) => c.trades).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.value - a.value)), [cos])
  const q = iso(Date.now() - 90 * DAY), recent = useMemo(() => all.filter((t) => isMarket(t) && t.date >= q), [all, q])
  const buys = recent.filter((t) => t.kind === 'buy'), sales = recent.filter((t) => t.kind === 'sale')
  const maxSale = sales.reduce<Trade | null>((m, t) => (!m || t.value > m.value ? t : m), null)
  const lastBuy = all.find((t) => t.kind === 'buy' && isMarket(t))
  const feed = useMemo(() => all.filter((t) => pass(t, filter)).slice(0, 200), [all, filter])
  const choose = (id: string) => { setPick(id); if (window.innerWidth < 1280) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  const cols: Col<Co>[] = useMemo(() => [
    { key: 'name', label: 'Компания', mono: false, get: (c) => c.name },
    { key: 'buy', label: 'Купили', align: 'r', title: 'Покупки на рынке за 12 месяцев', get: (c) => c.buy, render: (c) => (c.buy ? <span className="alt-up">{usd(c.buy)}</span> : <span className="text-[var(--alt-fg-3)]">—</span>) },
    { key: 'sale', label: 'Продали', align: 'r', title: 'Продажи на рынке за 12 месяцев; ≥ — история источника короче года', get: (c) => c.sale, render: (c) => (c.sale ? <span className="alt-down">{c.full ? '' : '≥ '}{usd(c.sale)}</span> : <span className="text-[var(--alt-fg-3)]">—</span>) },
    { key: 'sellers', label: 'Продавцов', align: 'r', title: 'Сколько разных людей продавали за последние 90 дней', get: (c) => c.sellers },
    { key: 'last', label: 'Последняя', align: 'r', title: 'Дата последней покупки или продажи на рынке', get: (c) => c.last, render: (c) => (c.last ? ruDate(c.last) : '—') },
  ], [])
  const feedCols: Col<Trade>[] = useMemo(() => [
    { key: 'date', label: 'Дата', get: (t) => t.date, render: (t) => ruDate(t.date) },
    { key: 'co', label: 'Компания', mono: false, get: (t) => t.company },
    { key: 'kind', label: 'Операция', mono: false, get: (t) => KIND[t.kind].label, render: (t) => <span className={KIND[t.kind].cls}>{KIND[t.kind].label}</span> },
    { key: 'value', label: 'Сумма', align: 'r', get: (t) => t.value, render: (t) => (t.value ? usd(t.value) : '—') },
    { key: 'price', label: 'Цена, $', align: 'r', get: (t) => parseFloat(t.price.replace(/,/g, '')) || null, render: (t) => (parseFloat(t.price) ? t.price.replace(' - ', '–') : '—') },
    { key: 'who', label: 'Кто', mono: false, get: (t) => t.who, render: (t) => <span>{t.who} <span className="text-[var(--alt-fg-3)]">· {t.pos}</span></span> },
  ], [])

  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Продали за 90 дней" value={cos.length ? usd(total(sales)) : '…'} sub={cos.length ? `сделок: ${sales.length} · компаний: ${new Set(sales.map((t) => t.id)).size}` : undefined} />
        <KpiTile label="Купили за 90 дней" value={cos.length ? usd(total(buys)) : '…'} sub={cos.length ? `сделок: ${buys.length} · компаний: ${new Set(buys.map((t) => t.id)).size}` : undefined} />
        <KpiTile label="Крупнейшая продажа за 90 дней" value={maxSale ? usd(maxSale.value) : '—'} sub={maxSale && `${maxSale.company} · ${maxSale.who}`} />
        <KpiTile label="Последняя покупка на рынке" value={lastBuy ? usd(lastBuy.value) : '—'} sub={lastBuy && `${lastBuy.company} · ${ruDate(lastBuy.date)}`} />
      </div>
      {st.status === 'error' && <ErrorBox source="Сделки инсайдеров" error={st.error} onRetry={st.reload} />}
      {st.status !== 'error' && <>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
          <Box title="Компании · 12 месяцев" className="order-2 xl:order-1">{!cos.length ? <Loading what="сделки" /> : <DataTable rows={cos} cols={cols} rowKey={(c) => c.id} onRow={(c) => choose(c.id)} selected={sel?.id} initialSort={{ key: 'sale', dir: 'desc' }} maxHeight={640} />}</Box>
          <div ref={panel} className="order-1 min-w-0 scroll-mt-28 xl:order-2">{sel ? <CoPanel key={sel.id} c={sel} /> : <Box title="Компания"><Loading what="сделки" /></Box>}</div>
        </div>
        <Box title="Лента сделок · все компании">
          <div className="flex flex-wrap gap-1.5 border-b border-[var(--alt-line)] px-3 py-2">{FILTERS.map(([k, l]) => <button key={k} type="button" className={CHIP} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l}</button>)}</div>
          <DataTable rows={feed} cols={feedCols} rowKey={(t) => t.key} onRow={(t) => choose(t.id)} maxHeight={460} />
        </Box>
      </>}
      <SourceBar sources={[{ name: 'Yahoo Finance · сделки из форм SEC', href: 'https://finance.yahoo.com', dataTime: upd.data, fetchedAt: st.fetchedAt,
        delayNote: 'о сделке сообщают в SEC в течение 2 рабочих дней; сайт обновляется раз в день', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' }]} />
    </div>
  )
}

function CoPanel({ c }: { c: Co }) {
  const S = useSeries(c.id)
  const mk = c.trades.filter(isMarket).slice(0, 8)
  return (
    <Box title={`${c.name} · ${c.ticker}`} right={<a href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(c.ticker)}&type=4&owner=only&count=40`} target="_blank" rel="noopener noreferrer" className="num alt-acc text-[11px] hover:underline">формы SEC ↗</a>}>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        {([['Купили, 12 мес.', c.buy ? usd(c.buy) : '—', c.buy ? 'alt-up' : '', `сделок: ${c.nBuy}`], ['Продали, 12 мес.', c.sale ? (c.full ? '' : '≥ ') + usd(c.sale) : '—', c.sale ? 'alt-down' : '', c.full ? 'за полный год' : `история с ${ruDate(c.from)}`], ['Продавцов, 90 дн.', String(c.sellers), '', 'разных людей']] as const).map(([k, v, cls, sub], i) => (
          <div key={k} className={'min-w-0 px-3 py-2.5 ' + (i < 2 ? 'border-r border-[var(--alt-line)]' : '')}>
            <div className="alt-cap">{k}</div><div className={'num mt-1 text-[15px] leading-tight sm:text-[20px] ' + (cls || 'text-[var(--alt-fg)]')}>{v}</div><div className="num mt-1 text-[10px] text-[var(--alt-fg-3)]">{sub}</div>
          </div>
        ))}
      </div>
      {S.data ? <PriceChart s={S.data} c={c} /> : <div className="num px-3 py-8 text-center text-[11px] text-[var(--alt-fg-3)]">{S.loading ? 'Загрузка цены…' : 'Цена недоступна'}</div>}
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5">
        <div className="alt-cap mb-1.5">Последние сделки на рынке</div>
        {mk.length ? mk.map((t) => (
          <div key={t.key} className="ins-row flex items-baseline gap-3 py-[3px] text-[11.5px]">
            <span className="num shrink-0 text-[var(--alt-fg-3)]">{ruDate(t.date)}</span><span className="min-w-0 flex-1 truncate text-[var(--alt-fg-2)]" title={`${t.who} · ${t.pos}`}>{t.who} <span className="text-[var(--alt-fg-3)]">· {t.pos}</span></span>
            <span className={'num shrink-0 ' + KIND[t.kind].cls}>{t.kind === 'buy' ? '+' : '−'}{usd(t.value)}</span>
          </div>
        )) : <div className="text-[11.5px] text-[var(--alt-fg-3)]">Покупок и продаж на рынке нет.</div>}
        <div className="mt-2 text-[11px] leading-relaxed text-[var(--alt-fg-3)]">Продажи — обычное дело: руководству платят акциями, и часто их продают по заранее заданному плану; источник этого не помечает. Покупки за свои деньги редки. Гранты, опционы и подарки в суммы не входят. Не является инвестиционной рекомендацией.</div>
      </div>
    </Box>
  )
}

/** Цена за год и дни, когда инсайдеры покупали (▲) и продавали (▼); размер метки — сумма за день. */
function PriceChart({ s, c }: { s: Series; c: Co }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360), [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  const { t, px, marks } = useMemo(() => {
    const y = iso(Date.now() - 365 * DAY), i0 = Math.max(0, s.t.findIndex((d) => d >= y)), t = s.t.slice(i0), px = s.c.slice(i0)
    const m = new Map<string, { i: number; kind: Kind; value: number; n: number }>()
    c.trades.filter((x) => isMarket(x) && x.date >= t[0]).forEach((x) => {
      let i = t.length - 1; while (i > 0 && t[i] > x.date) i--
      const k = i + x.kind, o = m.get(k); if (o) { o.value += x.value; o.n++ } else m.set(k, { i, kind: x.kind, value: x.value, n: 1 })
    })
    return { t, px, marks: [...m.values()].sort((a, b) => b.value - a.value) }
  }, [s, c])
  const H = 220, pl = 46, pr = 12, n = t.length
  if (n < 2) return null
  const lo = Math.min(...px), hi = Math.max(...px), pad = (hi - lo || 1) * 0.12, x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr), y = (v: number) => 10 + (1 - (v - lo + pad) / (hi - lo + 2 * pad)) * (H - 32)
  const maxV = marks[0]?.value ?? 1, size = (v: number) => 3.5 + 6 * Math.sqrt(v / maxV)
  const tri = (m: (typeof marks)[number]) => { const r = size(m.value), cx = x(m.i), up = m.kind === 'buy', tip = y(px[m.i]) + (up ? 3 : -3), b = tip + (up ? 1.7 : -1.7) * r; return `M${cx} ${tip}L${cx - r} ${b}L${cx + r} ${b}Z` }
  const months = t.map((d, i) => ({ d, i })).filter(({ d, i }) => i > 0 && d.slice(0, 7) !== t[i - 1].slice(0, 7) && (w > 520 || +d.slice(5, 7) % 3 === 1))
  // наведение прилипает к ближайшему дню со сделкой в пределах 8 px
  const move = (e: PointerEvent<SVGSVGElement>) => {
    const mx = e.clientX - e.currentTarget.getBoundingClientRect().left
    const near = marks.reduce<number | null>((b, m) => (Math.abs(x(m.i) - mx) <= 8 && (b == null || Math.abs(x(m.i) - mx) < Math.abs(x(b) - mx)) ? m.i : b), null)
    setHover(near ?? Math.max(0, Math.min(n - 1, Math.round(((mx - pl) / (w - pl - pr)) * (n - 1)))))
  }
  const hm = hover == null ? [] : marks.filter((m) => m.i === hover)
  return (
    <div ref={wrap} className="relative">
      <div className="num flex flex-wrap gap-x-4 px-3 pt-2.5 text-[10.5px] text-[var(--alt-fg-2)]"><span><span className="alt-acc">━</span> цена, $</span><span><span className="alt-up">▲</span> покупали</span><span><span className="alt-down">▼</span> продавали</span></div>
      <svg width={w} height={H} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} className="block select-none" style={{ touchAction: 'pan-y' }} role="img" aria-label={`${c.name}: цена и сделки инсайдеров за год`}>
        {[lo, (lo + hi) / 2, hi].map((v) => <g key={v}><line x1={pl} x2={w - pr} y1={y(v)} y2={y(v)} stroke="var(--alt-line)" /><text x={pl - 5} y={y(v) + 3} fontSize={9} textAnchor="end" fill="var(--alt-fg-3)" className="num">{v >= 100 ? v.toFixed(0) : v.toFixed(1)}</text></g>)}
        {months.map(({ d, i }) => <text key={d} x={x(i)} y={H - 6} fontSize={9} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{d.slice(5, 7)}.{d.slice(2, 4)}</text>)}
        <path d={px.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')} fill="none" stroke="var(--alt-accent)" strokeWidth={1.6} />
        {marks.map((m) => <path key={m.i + m.kind} className="ins-mark" d={tri(m)} fill={m.kind === 'buy' ? 'var(--alt-up)' : 'var(--alt-down)'} fillOpacity={0.85} stroke="var(--alt-panel)" strokeWidth={1} />)}
        {hover != null && <><line x1={x(hover)} x2={x(hover)} y1={8} y2={H - 20} stroke="var(--alt-fg-3)" /><circle cx={x(hover)} cy={y(px[hover])} r={3.5} fill="var(--alt-accent)" /></>}
      </svg>
      {hover != null && (
        <div className="ins-tip num pointer-events-none absolute top-8 w-[176px] border border-[var(--alt-line-2)] bg-[var(--alt-panel)] px-2 py-1.5 text-[10.5px] text-[var(--alt-fg)]" style={{ left: x(hover) > w / 2 ? Math.max(0, x(hover) - 186) : x(hover) + 10 }}>
          <div className="text-[var(--alt-fg-3)]">{ruDate(t[hover])}</div><div>цена {fmtNum(px[hover], 2)} $</div>
          {hm.map((m) => <div key={m.kind} className={KIND[m.kind].cls}>{m.kind === 'buy' ? 'купили' : 'продали'} {usd(m.value)}{m.n > 1 ? ` · сделок: ${m.n}` : ''}</div>)}
        </div>
      )}
    </div>
  )
}
