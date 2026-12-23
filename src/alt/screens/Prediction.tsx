/**
 * Alt Data → Prediction: вероятности событий с Manifold. Там ставят ИГРОВЫЕ деньги — экран говорит об этом сверху и в подвале.
 * История и описание — public/data/prediction.json (scripts/fetch_prediction.py, раз в день), текущие вероятности — одним запросом к API из браузера.
 * Вопросы отобраны и переведены вручную: src/alt/prediction.config.json.
 */
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { Box, DataTable, ErrorBox, KpiTile, Loading, SourceBar, useAltData, type Col } from '../components'
import { ruDate } from '../YearChart'
import CONFIG from '../prediction.config.json'

const DAY = 86400000
const URL_ = import.meta.env.BASE_URL + 'data/prediction.json'
const LIVE = 'https://api.manifold.markets/v0/market-probs?' + [...CONFIG.markets, ...CONFIG.multi].map((c) => 'ids=' + c.id).join('&')
type Item = { id: string; q: string; url: string; close: number; n: number; last: number | null; resolved: boolean; resolution?: string | null; p?: number; from?: string; h?: number[]; answers?: { id: string; text: string; p: number }[] }
type File = { updated: string; items: Item[] }
type Live = Record<string, { prob?: number; answerProbs?: Record<string, number> }>
type Row = { id: string; name: string; group: string; cond: string; it: Item; p: number; d7: number; d30: number; state: string }

const pp = (v: number) => { const r = Math.round(v * 100); return Number.isFinite(v) ? `${r > 0 ? '+' : ''}${r || 0} п.п.` : '—' }
const pct = (v: number) => (!Number.isFinite(v) ? '—' : v < 0.01 ? '<1%' : v > 0.99 ? '>99%' : Math.round(v * 100) + '%')
const day = (t: number) => ruDate(new Date(t).toISOString())
const FEW = 30
const RU: Record<string, string> = {
  Other: 'Другие', 'Alphabet (Google)': 'Alphabet (Google)', 'Jon Ossoff': 'Джон Оссофф', 'Gavin Newsom': 'Гэвин Ньюсом', 'Marco Rubio': 'Марко Рубио', 'J.D. Vance': 'Джей Ди Вэнс', 'JD Vance': 'Джей Ди Вэнс', 'Kamala Harris': 'Камала Харрис', 'Pete Buttigieg': 'Пит Буттиджич',
  'Josh Shapiro': 'Джош Шапиро', 'Ron DeSantis': 'Рон Десантис', 'Ron Desantis': 'Рон Десантис', 'Andy Beshear': 'Энди Бешир', 'Raphael Warnock': 'Рафаэль Уорнок', 'JB Pritzker': 'Джей Би Притцкер', 'Tucker Carlson': 'Такер Карлсон', 'Glenn Youngkin': 'Гленн Янгкин', 'Ted Cruz': 'Тед Круз', 'Thomas Massie': 'Томас Масси', 'Donald Trump Jr': 'Дональд Трамп-младший',
}
/** «By 12-31-2028» → «до 31.12.2028». */
const ansName = (s: string) => { const m = s.match(/^By (\d+)-(\d+)-(\d{4})$/); return m ? `до ${m[2].padStart(2, '0')}.${m[1].padStart(2, '0')}.${m[3]}` : RU[s.trim()] ?? s }
const ansOrder = (s: string) => { const m = s.match(/^By (\d+)-(\d+)-(\d{4})$/); return m ? +m[3] * 10000 + +m[1] * 100 + +m[2] : 0 }

const GROUPS = [...new Set(CONFIG.markets.map((c) => c.group))]
const CHIP = 'pr-chip num touch-hit border border-[var(--alt-line-2)] px-2 py-1 text-[11px] text-[var(--alt-fg-2)] hover:text-[var(--alt-fg)] aria-pressed:border-[var(--alt-accent)] aria-pressed:text-[var(--alt-accent)]'

function Bar({ p }: { p: number }) {
  return <span className="block h-[7px] w-full bg-[var(--alt-panel-2)]"><span className="block h-full rounded-r-[3px] bg-[var(--alt-accent)]" style={{ width: `${Math.max(0, Math.min(1, p || 0)) * 100}%` }} /></span>
}

export default function Prediction() {
  const st = useAltData<File>(URL_, 30 * 60000, undefined, { validate: (j) => ((j as File)?.items?.length ? null : 'нет вопросов'), init: { cache: 'no-cache' } })
  const lv = useAltData<Live>(LIVE, 60000, undefined, { cacheKey: 'manifold-probs', refreshMs: 120000, validate: (j) => (j && Object.values(j as Live).some((x) => x?.prob != null) ? null : 'нет вероятностей') })
  const items = useMemo(() => new Map((st.data?.items ?? []).map((x) => [x.id, x])), [st.data])
  const [group, setGroup] = useState<string | null>(null), [pick, setPick] = useState(CONFIG.markets[0].id)
  const panel = useRef<HTMLDivElement>(null)
  const all = useMemo(() => CONFIG.markets.flatMap((c): Row[] => {
    const it = items.get(c.id); if (!it?.h?.length) return []
    const p = it.resolved ? it.p ?? NaN : lv.data?.[c.id]?.prob ?? it.p ?? NaN, ago = (k: number) => (it.h!.length > k ? p - it.h![it.h!.length - 1 - k] : NaN)
    return [{ id: c.id, name: c.name, group: c.group, cond: c.cond, it, p, d7: ago(7), d30: ago(30), state: it.resolved ? (it.resolution === 'YES' ? 'решено: да' : it.resolution === 'NO' ? 'решено: нет' : 'закрыто') : it.close < Date.now() ? 'ждёт решения' : '' }]
  }), [items, lv.data])
  const rows = useMemo(() => (group ? all.filter((r) => r.group === group) : all), [all, group])
  const sel = all.find((r) => r.id === pick) ?? all[0], by = (id: string) => all.find((r) => r.id === id)
  const move = all.filter((r) => !r.state && r.it.n >= FEW && Number.isFinite(r.d30)).reduce<Row | null>((m, r) => (!m || Math.abs(r.d30) > Math.abs(m.d30) ? r : m), null)
  const choose = (id: string) => { setPick(id); if (window.innerWidth < 1280) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }
  const kpi = (id: string, label: string) => { const r = by(id); return <KpiTile label={label} value={r ? pct(r.p) : '…'} sub={r && (r.state || `30 дней: ${pp(r.d30)} · участников ${r.it.n}`)} /> }
  const cols: Col<Row>[] = useMemo(() => [
    { key: 'name', label: 'Событие', mono: false, get: (r) => r.name, render: (r) => <span className="block max-w-[330px] whitespace-normal leading-snug" title={r.it.q}>{r.name}{r.state && <span className="text-[var(--alt-warn)]"> · {r.state}</span>}</span> },
    { key: 'p', label: 'Вероятность', align: 'r', get: (r) => r.p, render: (r) => <span className="inline-flex items-center justify-end gap-2"><span className="hidden w-[60px] sm:block"><Bar p={r.p} /></span><span className="w-[34px] text-[var(--alt-fg)]">{pct(r.p)}</span></span> },
    { key: 'd30', label: '30 дней', align: 'r', title: 'Изменение вероятности за 30 дней, процентные пункты', get: (r) => (Number.isFinite(r.d30) ? r.d30 : null), render: (r) => pp(r.d30) },
    { key: 'n', label: 'Участников', align: 'r', title: `Сколько людей сделали ставки; меньше ${FEW} — оценка слабая`, get: (r) => r.it.n, render: (r) => <span className={r.it.n < FEW ? 'text-[var(--alt-warn)]' : ''}>{r.it.n}</span> },
  ], [])
  const live = lv.status === 'ok' && !lv.stale
  return (
    <div className="space-y-3">
      <div className="pr-warn border border-[var(--alt-warn)] px-3 py-2.5 text-[12px] leading-relaxed text-[var(--alt-fg-2)]"><b className="text-[var(--alt-warn)]">ИГРОВЫЕ ДЕНЬГИ.</b> На Manifold ставят очки, а не настоящие деньги. Это мнение участников сайта: оно слабее рынков с реальными ставками, особенно там, где участников мало.</div>
      <div className="alt-grid-kpi">
        {kpi('0tz5cpps6I', 'Рецессия в США в 2027')}
        {kpi('PtpAllAQCO', 'ФРС повысит ставку в 2027')}
        {kpi('0PZLySlnP2', 'S&P 500 вырастет за 2027')}
        <KpiTile label="Сильнее всего изменилось за 30 дней" value={move ? pp(move.d30) : '…'} sub={move && `${move.name} · сейчас ${pct(move.p)}`} />
      </div>
      {st.status === 'error' && <ErrorBox source="Manifold" error={st.error} onRetry={st.reload} />}
      {st.status !== 'error' && <>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
          <Box title="Вероятности событий" className="order-2 xl:order-1">
            <div className="flex flex-wrap gap-1.5 border-b border-[var(--alt-line)] px-3 py-2">
              <button type="button" className={CHIP} aria-pressed={!group} onClick={() => setGroup(null)}>Все</button>
              {GROUPS.map((g) => <button key={g} type="button" className={CHIP} aria-pressed={group === g} onClick={() => setGroup(group === g ? null : g)}>{g}</button>)}
            </div>
            {!all.length ? <Loading what="Manifold" /> : <DataTable rows={rows} cols={cols} rowKey={(r) => r.id} onRow={(r) => choose(r.id)} selected={sel?.id} maxHeight={560} />}
          </Box>
          <div ref={panel} className="order-1 min-w-0 scroll-mt-28 xl:order-2">{sel ? <Panel key={sel.id} r={sel} /> : <Box title="Событие"><Loading what="Manifold" /></Box>}</div>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-2 xl:grid-cols-3">
          {CONFIG.multi.map((c) => { const it = items.get(c.id); return it?.answers ? <Multi key={c.id} name={c.name} note={'note' in c ? c.note : undefined} sum={c.sum} it={it} probs={lv.data?.[c.id]?.answerProbs} /> : null })}
        </div>
      </>}
      <SourceBar sources={[
        { name: 'Manifold · вероятности сейчас · игровые деньги', href: 'https://manifold.markets', dataTime: live ? lv.fetchedAt : st.data ? Date.parse(st.data.updated) : null, fetchedAt: lv.fetchedAt ?? st.fetchedAt, delayNote: live ? 'реальное время, обновление раз в 2 минуты' : 'живые данные недоступны, показаны последние сохранённые', status: st.status === 'error' ? 'error' : live ? 'ok' : lv.status === 'loading' ? 'loading' : 'stale' },
        { name: 'Manifold · история и участники', href: 'https://docs.manifold.markets/api', dataTime: st.data ? Date.parse(st.data.updated) : null, fetchedAt: st.fetchedAt, delayNote: 'раз в день', status: st.status === 'error' ? 'error' : st.stale ? 'stale' : st.status === 'loading' ? 'loading' : 'ok' },
      ]} />
    </div>
  )
}

function Panel({ r }: { r: Row }) {
  const lo = Math.min(...r.it.h!, r.p), hi = Math.max(...r.it.h!, r.p)
  return (
    <Box title={r.group} right={<a href={r.it.url} target="_blank" rel="noopener noreferrer" className="num alt-acc text-[11px] hover:underline">вопрос на Manifold ↗</a>}>
      <div className="border-b border-[var(--alt-line)] px-3 py-3">
        <div className="text-[15px] font-medium leading-snug text-[var(--alt-fg)]">{r.name}</div>
        <div className="mt-1 text-[11.5px] leading-relaxed text-[var(--alt-fg-3)]">{r.cond}</div>
      </div>
      <div className="grid grid-cols-3 border-b border-[var(--alt-line)]">
        {([['Сейчас', pct(r.p), r.state || `${r.it.h!.length >= 360 ? 'за год' : 'за всё время'} ${pct(lo)}–${pct(hi)}`], ['30 дней', pp(r.d30), `7 дней: ${pp(r.d7)}`], ['Участников', String(r.it.n), r.it.n < FEW ? 'мало: слабая оценка' : `ставка ${r.it.last ? day(r.it.last) : '—'}`]] as const).map(([k, v, sub], i) => (
          <div key={k} className={'min-w-0 px-3 py-2.5 ' + (i < 2 ? 'border-r border-[var(--alt-line)]' : '')}>
            <div className="alt-cap">{k}</div><div className="num mt-1 text-[17px] leading-tight text-[var(--alt-fg)] sm:text-[20px]">{v}</div><div className={'num mt-1 text-[10px] ' + (i === 2 && r.it.n < FEW ? 'text-[var(--alt-warn)]' : 'text-[var(--alt-fg-3)]')}>{sub}</div>
          </div>
        ))}
      </div>
      <ProbChart from={r.it.from!} h={r.it.h!} name={r.name} />
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5 text-[11px] leading-relaxed text-[var(--alt-fg-3)]">Приём ставок до {day(r.it.close)}. Оригинал вопроса: «{r.it.q}». Точные условия — на странице вопроса. Не является инвестиционной рекомендацией.</div>
    </Box>
  )
}

/** Вероятность по дням, ось всегда 0–100%, чтобы мелкие колебания не выглядели обвалом. */
function ProbChart({ from, h, name }: { from: string; h: number[]; name: string }) {
  const wrap = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(360), [hover, setHover] = useState<number | null>(null)
  useEffect(() => { const el = wrap.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  const H = 220, pl = 40, pr = 12, n = h.length, t0 = Date.parse(from), date = (i: number) => new Date(t0 + i * DAY).toISOString().slice(0, 10)
  if (n < 2) return <div className="num px-3 py-8 text-center text-[11px] text-[var(--alt-fg-3)]">Вопрос создан сегодня, истории ещё нет</div>
  const x = (i: number) => pl + (i / (n - 1)) * (w - pl - pr), y = (v: number) => 10 + (1 - v) * (H - 34)
  const dates = h.map((_, i) => date(i)), firsts = dates.map((d, i) => ({ d, i })).filter((q) => q.d.slice(8) === '01'), every = firsts.length > (w > 520 ? 13 : 5) ? 3 : 1
  const ticks = firsts.length ? firsts.filter((q) => every === 1 || +q.d.slice(5, 7) % 3 === 1).map((q) => ({ i: q.i, t: `${q.d.slice(5, 7)}.${q.d.slice(2, 4)}` })) : [0, n - 1].map((i) => ({ i, t: `${dates[i].slice(8)}.${dates[i].slice(5, 7)}` }))
  const move = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (n - 1))))) }
  return (
    <div ref={wrap} className="relative">
      <div className="num px-3 pt-2.5 text-[10.5px] text-[var(--alt-fg-2)]"><span className="alt-acc">━</span> вероятность на конец дня</div>
      <svg width={w} height={H} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)} className="block select-none" style={{ touchAction: 'pan-y' }} role="img" aria-label={`${name}: вероятность по дням`}>
        {[0, 0.25, 0.5, 0.75, 1].map((v) => <g key={v}><line x1={pl} x2={w - pr} y1={y(v)} y2={y(v)} stroke="var(--alt-line)" /><text x={pl - 5} y={y(v) + 3} fontSize={9} textAnchor="end" fill="var(--alt-fg-3)" className="num">{v * 100}%</text></g>)}
        {ticks.map((q) => <text key={q.i} x={Math.max(pl + 8, Math.min(w - pr - 8, x(q.i)))} y={H - 6} fontSize={9} textAnchor="middle" fill="var(--alt-fg-3)" className="num">{q.t}</text>)}
        <path className="pr-line" d={h.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')} fill="none" stroke="var(--alt-accent)" strokeWidth={1.8} />
        {hover != null && <><line x1={x(hover)} x2={x(hover)} y1={8} y2={H - 22} stroke="var(--alt-fg-3)" /><circle cx={x(hover)} cy={y(h[hover])} r={3.5} fill="var(--alt-accent)" /></>}
      </svg>
      {hover != null && <div className="pr-tip num pointer-events-none absolute top-9 w-[104px] border border-[var(--alt-line-2)] bg-[var(--alt-panel)] px-2 py-1.5 text-[10.5px] text-[var(--alt-fg)]" style={{ left: x(hover) > w / 2 ? x(hover) - 114 : x(hover) + 10 }}><div className="text-[var(--alt-fg-3)]">{ruDate(date(hover))}</div>{pct(h[hover])}</div>}
    </div>
  )
}

function Multi({ name, note, sum, it, probs }: { name: string; note?: string; sum: boolean; it: Item; probs?: Record<string, number> }) {
  const a = it.answers!.map((x) => ({ ...x, p: probs?.[x.id] ?? x.p }))
  const list = sum ? a.sort((p, q) => q.p - p.p).slice(0, 7) : a.sort((p, q) => ansOrder(p.text) - ansOrder(q.text)).filter((x) => ansOrder(x.text) >= +new Date().toISOString().slice(0, 10).replace(/-/g, '')).slice(0, 8)
  return (
    <Box title={name} right={<a href={it.url} target="_blank" rel="noopener noreferrer" className="num alt-acc text-[11px] hover:underline" aria-label={`${name}: вопрос на Manifold`}>↗</a>}>
      <div className="pr-multi px-3 py-2.5">
        {list.map((x) => (
          <div key={x.id} className="num flex items-center gap-3 py-[3px] text-[11.5px]"><span className="w-[140px] shrink-0 truncate text-[var(--alt-fg-2)]" title={x.text}>{ansName(x.text)}</span><span className="min-w-0 flex-1"><Bar p={x.p} /></span><span className="w-[36px] shrink-0 text-right text-[var(--alt-fg)]">{pct(x.p)}</span></div>
        ))}
        <div className="mt-2 text-[10.5px] leading-relaxed text-[var(--alt-fg-3)]">{note ? note + ' ' : ''}Участников: {it.n}. Игровые деньги.</div>
      </div>
    </Box>
  )
}
