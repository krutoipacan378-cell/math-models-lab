/**
 * «Анализ»: выбрал актив → нажал кнопку → сайт сам берёт живую цену, свечи и новости и только после этого
 * выдаёт оценку и уровни сделки (вход, цель, стоп). Правило и его проверка на истории — в signal.ts.
 */
import './analyze.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CandleChart } from '../components/CandleChart'
import { Button, Legend, Note, Panel, Segmented } from '../components/ui'
import { loadFundamentals, type Series } from '../lib/marketData'
import { GROUP_LABEL, REGISTRY, type AssetGroup } from '../lib/assets'
import { timeAgo, type NewsItem } from '../lib/news'
import { autoEnable, enableNewsAI, newsAIState, requestAnalysis, useNewsAI } from '../lib/newsAI'
import { background, newsId, score, type AIResult, type Scored } from '../lib/newsScore'
import { load, save } from '../lib/storage'
import { backtest, backtest2, breakoutPlan, conditions, holdOf, plan2, signal2, type Cond, indicators, makePlan, sideOf, techParts, total, LIMIT_BARS, THRESHOLD, type Backtest, type BtSide, type Part, type Plan } from './signal'
import { BASE_TARGETS, coinName, livePrice, loadFunding, loadNews, loadPrices, loadTargets, newsKw, newsQuery, type Prices, type Target, type Tf } from './sources'

type StepState = { s: 'wait' | 'run' | 'ok' | 'warn' | 'err'; note: string }
/** Активы, которые есть в мини-Aladdin. */
const BOOK = new Set(REGISTRY.filter((a) => a.yf || a.binance).map((a) => a.id))
const ASSET_GROUPS: AssetGroup[] = ['crypto', 'stock', 'index', 'commodity', 'bond']
const STEPS = ['Цена и график', 'Новости в Google', 'Разбор новостей', 'Проверка на истории', 'Оценка и уровни'] as const
type Rule = 'new' | 'old'
type NewsRow = NewsItem & { id: string; sc: Scored }
type Result = {
  t: Target; name: string; tf: Tf; at: number; prices: Prices; series: Series; e50: number[]; e200: number[]
  rule: Rule; conds: Cond[]; level: number | null; brk: Plan | null; newsBg: number
  parts: Part[]; score: number; plan: Plan | null; up: Plan; down: Plan; bt: Backtest; news: NewsRow[]; query: string; aiN: number; googleOk: boolean; earnings: string | null
}
const NEUTRAL: AIResult = { ru: '', probs: { positive: 0, negative: 0, neutral: 1 } }
const px = (v: number) => (v >= 1000 ? v.toLocaleString('ru-RU', { maximumFractionDigits: v >= 10000 ? 0 : 1 }) : v >= 10 ? v.toFixed(2).replace('.', ',') : Number(v.toPrecision(4)).toFixed(Math.min(10, Math.max(2, 3 - Math.floor(Math.log10(v))))).replace('.', ',')) + ' $'
const sg = (v: number, d = 1) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d).replace('.', ',')
const pct = (v: number, d = 1) => sg(v * 100, d) + '%'
const hm = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const TF_NAME: Record<Tf, string> = { '4h': 'свечи 4 часа', '1d': 'дневные свечи' }

export default function Analyze({ sub }: { sub: string }) {
  const [all, setAll] = useState<Target[]>(BASE_TARGETS), [listErr, setListErr] = useState(false)
  useEffect(() => { loadTargets().then((x) => setAll([...BASE_TARGETS, ...x]), () => setListErr(true)) }, [])
  const target = all.find((t) => t.id === sub) ?? (sub ? null : all.find((t) => t.id === 'btc')!)
  const [q, setQ] = useState(''), [tf, setTf] = useState<Tf>('4h'), [rule, setRule] = useState<Rule>(() => load<Rule>('analyze:rule', 'new'))
  useEffect(() => { save('analyze:rule', rule) }, [rule])
  const [steps, setSteps] = useState<StepState[] | null>(null), [res, setRes] = useState<Result | null>(null), [busy, setBusy] = useState(false)
  const run = useRef(0), skipAI = useRef(false)
  const curTf: Tf = target && (!target.perp || (rule === 'new' && !target.crypto)) ? '1d' : rule === 'new' ? '4h' : tf
  useEffect(() => { run.current++; setSteps(null); setRes(null); setBusy(false) }, [target?.id, curTf, rule])
  useEffect(() => () => { run.current++ }, [])

  const found = useMemo(() => {
    const s = q.trim().toLowerCase()
    if (!s) return []
    const rank = (t: Target) => (t.ticker.toLowerCase() === s ? 0 : t.alias.split(' ').some((w) => w.startsWith(s)) ? 1 : 2)
    return all.filter((t) => t.alias.includes(s) || t.ticker.toLowerCase().includes(s)).sort((a, b) => rank(a) - rank(b)).slice(0, 14)
  }, [q, all])
  const pick = (t: Target) => { setQ(''); window.location.hash = '#/analyze/' + encodeURIComponent(t.id) }

  const start = async () => {
    if (!target) return
    const my = ++run.current, live = () => run.current === my
    skipAI.current = false
    const st: StepState[] = STEPS.map(() => ({ s: 'wait', note: '' }))
    const step = (i: number, s: StepState['s'], note = '') => { if (live()) { st[i] = { s, note }; setSteps([...st]) } }
    setBusy(true); setRes(null)
    try {
      step(0, 'run', 'запрашиваю биржу'); step(1, 'run', 'ищу свежие новости')
      const nameP = target.reg || !target.crypto ? Promise.resolve(target.name) : coinName(target.ticker)
      const newsP = nameP.then(async (name) => ({ name, ...(await loadNews(target, name)) }))
      newsP.then((n) => step(1, n.google ? 'ok' : 'warn', n.google ? `${n.items.length} свежих за 4 дня` : `поиск Google не ответил${n.items.length ? `, есть ${n.items.length} из Yahoo Finance` : ''}`), () => step(1, 'warn', 'источник недоступен'))
      const fundP = target.crypto && target.perp ? loadFunding(target).catch(() => null) : Promise.resolve(null)
      let prices: Prices
      try { prices = await loadPrices(target, curTf, rule === 'new' && target.crypto ? 6 : 1) } catch (e) { await newsP.catch(() => null); step(0, 'err', (e as Error).message); return }
      step(0, prices.live ? 'ok' : 'warn', `${px(prices.price)}${prices.live ? '' : ' — не живая, последнее закрытие'}`)
      const news = await newsP.catch(() => ({ name: target.name, items: [] as NewsItem[], google: false, error: '' }))
      const funding = await fundP, kw = newsKw(target, news.name)
      const rel = news.items.map((n) => ({ ...n, id: newsId(n.title, n.url) }))

      if (rel.length) {
        step(2, 'run', 'готовлю модель')
        if (autoEnable()) enableNewsAI()
        await requestAnalysis(rel)
        const t0 = Date.now()
        while (live() && newsAIState().enabled && !skipAI.current && newsAIState().stage !== 'error' && Date.now() - t0 < 60000) {
          const s = newsAIState(), k = rel.filter((n) => s.results[n.id]).length
          if (k === rel.length) break
          step(2, 'run', s.stage === 'ready' || k ? `${k} из ${rel.length}` : `загружаю модель ${(s.loaded / 1e6).toFixed(0)} МБ (только первый раз)`)
          await sleep(300)
        }
      }
      if (!live()) return
      const ai = newsAIState().results, rows: NewsRow[] = rel.map((n) => ({ ...n, sc: score(n.title, n.source, ai[n.id] ?? NEUTRAL, kw) }))
      const aiN = rows.filter((n) => ai[n.id]).length
      step(2, !rows.length ? 'warn' : 'ok', !rows.length ? 'свежих новостей нет' : aiN === rows.length ? `${aiN} разобрал ИИ` : aiN ? `ИИ разобрал ${aiN}, остальные — по ключевым словам` : 'по ключевым словам')

      step(3, 'run'); await sleep(30)
      const b = prices.bars, x = indicators(b), n = b.c.length, tfMs = (curTf === '4h' ? 4 : 24) * 3600000
      // проверенное правило решает по последней закрытой свече, прежнее — по текущей
      const i = rule === 'new' && b.t[n - 1] + tfMs > Date.now() ? n - 2 : n - 1
      const bt = rule === 'new' ? backtest2(b, target.crypto, x) : backtest(b, x)
      step(3, bt.all.n ? 'ok' : 'warn', bt.all.n ? `${bt.all.n} сделок по этому правилу` : 'сделок не было')

      step(4, 'run')
      const parts = techParts(b, x, i), bg = background(rows.map((n) => n.sc))
      if (target.crypto) {
        const f = funding, p = f === null ? 0 : f > 0.0005 ? -10 : f > 0.0002 ? -5 : f < -0.0005 ? 10 : f < -0.0001 ? 5 : 0
        parts.push({ key: 'fund', name: 'Перекос фьючерсов', pts: p, max: 10, why: f === null ? 'нет данных' : `funding ${(f * 100).toFixed(4).replace('.', ',')}%${p < 0 ? ' — много лонгов, риск сброса' : p > 0 ? ' — много шортов, риск выноса вверх' : ' — без перекоса'}` })
      }
      // для облигаций «доходности растут» = цена падает, модель тональности этого не различает
      const bond = target.reg?.group === 'bond'
      parts.push({ key: 'news', name: 'Новости', pts: rows.length && !bond ? bg.value * 20 * Math.min(1, rows.length / 4) : 0, max: 20, why: bond ? 'для облигаций в оценку не входят: рост доходности — это падение цены, модель их путает' : rows.length ? `хороших ${bg.pos}, плохих ${bg.neg}, нейтральных ${bg.neu}` : 'свежих новостей не нашлось' })
      const sc = Math.round(total(parts))
      let plan: Plan | null = null, brk: Plan | null = null, conds: Cond[] = [], level: number | null = null
      if (rule === 'old') { const side = sideOf(sc); if (side) plan = makePlan(b, x, i, side) } else {
        const c = conditions(b, x, i, target.crypto); conds = c.list; level = c.level
        const gone = Math.abs(prices.price - b.c[i]) > x.atr[i]
        if (signal2(b, x, i, target.crypto)) { if (gone) conds = [...conds, { ok: false, text: 'после сигнала цена ушла больше чем на 1 ATR — вход опоздал' }]; else plan = plan2(prices.price, x.atr[i], target.crypto) }
        else if (level && conds[0].ok && conds[1].ok) brk = plan2(level, x.atr[i], true)
      }
      let earnings: string | null = null
      if (target.reg && !target.crypto) {
        const d = (await loadFundamentals())[target.reg.id]?.earningsDate, days = d ? (Date.parse(d) - Date.now()) / 86400000 : NaN
        if (days > -1 && days < 14) earnings = d!.slice(0, 10)
      }
      const series: Series = {
        id: target.id + curTf, symbol: target.perp ?? target.ticker, source: prices.source, updated: '', last: '', o: b.o, h: b.h, l: b.l, c: b.c, v: b.v,
        t: b.t.map((t) => new Date(t).toISOString().slice(0, curTf === '4h' ? 16 : 10)),
      }
      if (!live()) return
      step(4, 'ok', plan ? (plan.side > 0 ? 'лонг' : 'шорт') : 'сделки нет')
      setRes({ t: target, name: news.name, tf: curTf, at: Date.now(), prices, series, e50: x.e50, e200: x.e200, parts, score: sc, rule, conds, level, brk, newsBg: rows.length >= 4 ? bg.value : 0, plan, up: breakoutPlan(b, x, i, 1), down: breakoutPlan(b, x, i, -1), bt, news: rows, query: newsQuery(target, news.name), aiN, googleOk: news.google, earnings })
    } catch (e) { const k = st.findIndex((x) => x.s === 'run'); step(k < 0 ? 4 : k, 'err', (e as Error).message) } finally { if (live()) setBusy(false) }
  }

  const groups = ASSET_GROUPS.map((g) => ({ g, items: BASE_TARGETS.filter((t) => t.reg!.group === g) })).filter((x) => x.items.length)
  return (
    <div className="page-dense grid grid-cols-[minmax(0,1fr)] gap-4">
      <section className="card an-deck">
        <h1>Анализ актива</h1>
        <p className="mt-2 max-w-[112ch] text-[15.5px] leading-relaxed text-fg-2">Выбери актив и нажми кнопку. Сайт возьмёт текущую цену, свечи и свежие новости, а потом посчитает оценку и уровни сделки.</p>
        <div className="an-bar">
          <div className="an-find">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden><circle cx="7.8" cy="7.8" r="5.3" /><path d="m11.8 11.8 4 4" /></svg>
            <input className="field" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) pick(found[0]); if (e.key === 'Escape') setQ('') }}
              placeholder={`Найти монету или акцию${all.length > BASE_TARGETS.length ? ` (${all.length})` : ''}: DOGE, PEPE, INTC…`} aria-label="Поиск актива" />
            {q.trim() && (
              <div className="an-found">
                {found.map((t) => <button key={t.id} type="button" onClick={() => pick(t)}><span className="num w-24 flex-none truncate font-semibold">{t.ticker}</span><span className="truncate text-fg-2">{t.name === t.ticker ? '' : t.name}</span><span className="ml-auto flex-none text-[13px] text-fg-3">{t.crypto ? 'монета' : 'рынок'}</span></button>)}
                {!found.length && <div className="px-3 py-2.5 text-[14px] text-fg-2">{listErr ? 'Полный список Binance не загрузился, доступны только активы ниже.' : 'Ничего не нашлось. Попробуй тикер.'}</div>}
              </div>
            )}
          </div>
          <Segmented<Rule> value={rule} onChange={setRule} options={[{ value: 'new', label: 'Проверенное правило' }, { value: 'old', label: 'Прежнее' }]} />
          {rule === 'old' && <Segmented<Tf> value={curTf} onChange={setTf} options={target && !target.perp ? [{ value: '1d', label: 'Недели' }] : [{ value: '4h', label: 'Дни' }, { value: '1d', label: 'Недели' }]} />}
          <Button variant="primary" className="an-go" disabled={!target || busy} onClick={start}>{busy ? 'Анализирую…' : `Анализ ${target?.ticker ?? ''}`}</Button>
        </div>
        <div className="an-groups">
          {groups.map(({ g, items }, i) => (
            <div key={g} className={'an-group ' + (i < 2 ? 'is-wide' : i === 2 ? 'is-first' : '')} role="group" aria-label={GROUP_LABEL[g]}>
              <span>{GROUP_LABEL[g]}</span>
              <div>{items.map((t) => <button key={t.id} type="button" className="chip" aria-pressed={t.id === target?.id} onClick={() => pick(t)}>{t.reg!.name.replace(/ \(.*/, '')}</button>)}</div>
            </div>
          ))}
          {target && !target.reg && <div className="an-group is-wide"><span>Выбран</span><div><button type="button" className="chip" aria-pressed="true">{target.ticker}</button></div></div>}
        </div>
        {sub && !target && <div className="mt-4"><Note tone="warn">{all.length > BASE_TARGETS.length || listErr ? `Актив «${sub}» не найден.` : 'Загружаю список активов…'}</Note></div>}
      </section>

      {!steps && <Intro />}

      {steps && <Panel title={`Ход анализа: ${target?.name ?? ''}`} actions={busy && steps[2].s === 'run' ? <Button onClick={() => { skipAI.current = true }}>Не ждать ИИ</Button> : undefined}>
        <ol className="an-steps">
          {STEPS.map((n, i) => { const s = steps[i]; return (
            <li key={n} data-s={s.s}>
              <span className="an-mark"><span>{s.s === 'ok' ? <Tick ok /> : s.s === 'err' ? <Tick /> : s.s === 'warn' ? '!' : i + 1}</span></span>
              <span className={s.s === 'wait' ? 'text-fg-3' : 'font-medium text-fg'}>{n}</span>
              <div className={'num mt-0.5 min-h-5 text-[13px] leading-snug ' + (s.s === 'err' ? 'text-bad' : 'text-fg-3')}>{s.note}</div>
            </li>) })}
        </ol>
      </Panel>}

      {res && <Verdict r={res} again={busy ? null : start} />}
    </div>
  )
}

const Tick = ({ ok }: { ok?: boolean }) => <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ok ? 'm2 6.4 2.7 2.7L10 3.4' : 'm2.6 2.6 6.8 6.8M9.4 2.6 2.6 9.4'} /></svg>

/** До первого запуска: что именно соберёт кнопка. Рисунки условные, чисел на них нет. */
function Intro() {
  const candles = [[18, 62, 30, 1], [40, 50, 26, 1], [62, 44, 24, 0], [84, 52, 30, 1], [106, 34, 26, 1], [128, 38, 22, 0], [150, 46, 24, 0], [172, 30, 30, 1], [194, 20, 24, 1]]
  const art = [
    <g key="a">{candles.map(([x, y, h, up]) => <g key={x} stroke={up ? 'var(--good)' : 'var(--bad)'} fill={up ? 'var(--good)' : 'var(--bad)'}><path d={`M${x + 5} ${y - 9}v${h + 18}`} strokeWidth="1.5" /><rect x={x} y={y} width="10" height={h} rx="2" stroke="none" /></g>)}</g>,
    <g key="b" strokeLinecap="round">{[24, 51, 78].map((y, i) => <g key={y}><rect x="14" y={y} width="192" height="20" rx="6" fill="var(--surface-2)" stroke="var(--line)" /><circle cx="27" cy={y + 10} r="4" fill={['var(--good)', 'var(--fg-3)', 'var(--bad)'][i]} /><path d={`M42 ${y + 10}h${[112, 78, 134][i]}`} stroke="var(--fg-3)" strokeWidth="3" opacity="0.65" /></g>)}</g>,
    <g key="c"><rect x="34" y="18" width="150" height="46" rx="6" fill="var(--good)" opacity="0.16" /><rect x="34" y="66" width="150" height="34" rx="6" fill="var(--bad)" opacity="0.16" /><path d="M34 18h150" stroke="var(--good)" strokeWidth="2" /><path d="M34 65h150" stroke="var(--fg)" strokeWidth="2" /><path d="M34 100h150" stroke="var(--bad)" strokeWidth="2" /><path d="M40 82 62 74 78 86 98 65 118 70 140 44 156 50 176 26" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" /></g>,
  ]
  const text = [
    ['Цена и свечи', 'Текущая цена и свечи с биржи Binance, для акций ещё дневная история Yahoo Finance. Если живой цены нет, расчёт идёт по последнему закрытию, и сайт об этом напишет.'],
    ['Новости за 4 дня', 'Заголовки об активе из Google Новостей и Yahoo Finance. Нейросеть прямо в браузере переводит их и отделяет хорошие от плохих, а без неё работают ключевые слова.'],
    ['Правило и уровни', 'Правило сначала проверяется на истории этого актива. Потом вердикт: сделка с входом, целью и стопом или «вне рынка», если условия не выполнены.'],
  ]
  return (
    <section className="an-intro" aria-label="Что соберёт анализ">
      {text.map(([h, t], i) => (
        <article key={h} className="card">
          <svg className="an-art" viewBox="0 0 220 120" aria-hidden>{art[i]}</svg>
          <div className="px-[18px] pb-5 pt-4"><h2 className="text-[17px]">{i + 1}. {h}</h2><p className="mt-1.5 text-[14.5px] leading-relaxed text-fg-2">{t}</p></div>
        </article>
      ))}
    </section>
  )
}

type Rung = { v: number; name: string; hint?: string; tone: string; now?: boolean }
/** Лестница уровней: высота = цена. Подписи раздвигаются, если уровни стоят рядом. */
function Ladder({ rungs, zones = [], ghost }: { rungs: Rung[]; zones?: { a: number; b: number; up: boolean; text: string }[]; ghost?: boolean }) {
  const H = Math.max(292, rungs.length * 50 + 36), P = 24, GAP = 50, slim = window.innerWidth < 640, TW = slim ? 62 : 92, LX = slim ? 82 : 132
  const vs = rungs.map((r) => r.v), lo = Math.min(...vs), hi = Math.max(...vs), y = (v: number) => (hi > lo ? P + (1 - (v - lo) / (hi - lo)) * (H - 2 * P) : H / 2)
  const ls = rungs.map((r) => ({ ...r, y: y(r.v), ly: y(r.v) })).sort((a, b) => a.y - b.y)
  for (let i = 1; i < ls.length; i++) ls[i].ly = Math.max(ls[i].ly, ls[i - 1].ly + GAP)
  const over = ls[ls.length - 1].ly - (H - P)
  if (over > 0) { ls[ls.length - 1].ly -= over; for (let i = ls.length - 2; i >= 0; i--) ls[i].ly = Math.min(ls[i].ly, ls[i + 1].ly - GAP) }
  return (
    <div className="an-ladder" style={{ height: H }}>
      {!zones.length && <div className="an-zone" style={{ top: P, height: H - 2 * P, width: TW, background: 'var(--surface-2)' }} />}
      {zones.map((z) => { const t = Math.min(y(z.a), y(z.b)), h = Math.abs(y(z.a) - y(z.b)); return <div key={z.text} className={`an-zone ${z.up ? 'is-good' : 'is-bad'} ${ghost ? 'is-ghost' : ''}`} style={{ top: t + 1.5, height: Math.max(2, h - 3), width: TW }}>{h > 26 ? z.text : ''}</div> })}
      <svg width={LX} height={H} aria-hidden>
        {ls.map((r) => <g key={r.name} stroke={r.tone} fill="none"><path d={`M0 ${r.y}H${TW}`} strokeWidth="2" strokeDasharray={ghost && !r.now ? '5 4' : undefined} /><path d={`M${TW} ${r.y}L${LX - 12} ${r.ly}H${LX - 4}`} strokeWidth="1" opacity="0.6" /></g>)}
        {ls.filter((r) => r.now).map((r) => <circle key="now" cx={TW / 2} cy={r.y} r="6" fill={r.tone} stroke="var(--surface)" strokeWidth="3" />)}
      </svg>
      {ls.map((r) => <div key={r.name} className="an-rung" style={{ top: r.ly, left: LX }}><span>{r.name}{r.hint && <small>{r.hint}</small>}</span><b style={{ color: r.tone }}>{px(r.v)}</b></div>)}
    </div>
  )
}

function Verdict({ r, again }: { r: Result; again: (() => void) | null }) {
  const ai = useNewsAI(), p = r.plan
  const [now, setNow] = useState({ price: r.prices.price, time: r.at })
  useEffect(() => {
    if (!r.t.perp || !r.prices.live) return
    let on = true
    const t = setInterval(() => { if (!document.hidden) livePrice(r.t).then((x) => on && setNow(x), () => {}) }, 10000)
    return () => { on = false; clearInterval(t) }
  }, [r])
  const word = !p ? 'Вне рынка' : p.side > 0 ? 'Лонг' : 'Шорт', col = !p ? 'text-fg' : p.side > 0 ? 'text-good' : 'text-bad'
  const abs = Math.abs(r.score), power = abs >= 65 ? 'сильный' : abs >= 45 ? 'средний' : 'слабый'
  const hit = p && ((now.price - p.sl) * p.side <= 0 ? 'Цена уже дошла до стопа' : (now.price - p.tp) * p.side >= 0 ? 'Цена уже дошла до цели' : null)
  const bt: BtSide = !p ? r.bt.all : p.side > 0 ? r.bt.long : r.bt.short, bars = r.tf === '4h' ? 'свечей по 4 часа' : 'дней'
  const levels = useMemo(() => (p ? { entry: p.entry, sl: p.sl, tp: p.tp } : null), [p])
  const overlays = useMemo(() => [{ name: 'EMA50', data: r.e50, color: 'var(--s1)' }, { name: 'EMA200', data: r.e200, color: 'var(--s2)' }], [r])
  const narrow = typeof window !== 'undefined' && window.innerWidth < 640
  const okN = r.conds.filter((c) => c.ok).length, last = r.e50.length - 1, nowName = r.prices.live ? 'Цена сейчас' : 'Закрытие'
  const nowRung: Rung = { v: now.price, name: r.prices.live ? 'Цена сейчас' : 'Цена закрытия', now: true, tone: 'var(--market)' }, x = p ?? r.brk
  const gap = (v: number) => `цена ${now.price >= v ? 'выше' : 'ниже'} на ${Math.abs((now.price / v - 1) * 100).toFixed(1).replace('.', ',')}%`
  const fromEntry = (v: number) => pct(v / x!.entry - 1) + ' от входа'
  const rungs: Rung[] = x ? [
    { v: x.tp, name: 'Цель (TP)', hint: fromEntry(x.tp), tone: 'var(--good)' }, { v: x.sl, name: 'Стоп (SL)', hint: fromEntry(x.sl), tone: 'var(--bad)' },
    { v: x.entry, name: 'Вход', hint: !p ? 'если свеча закроется выше' : p.kind === 'market' ? 'по текущей цене' : `лимитный, ждать отката (${pct(p.entry / r.prices.price - 1)})`, tone: 'var(--accent)' }, nowRung,
  ] : r.rule === 'old' ? [
    { v: r.up.entry, name: 'Верх 20 свечей', hint: 'выше будет лонг', tone: 'var(--good)' }, { v: r.down.entry, name: 'Низ 20 свечей', hint: 'ниже будет шорт', tone: 'var(--bad)' }, nowRung,
  ] : [
    ...(r.level ? [{ v: r.level, name: 'Максимум 20 свечей', hint: 'нужно закрытие выше', tone: 'var(--fg-2)' }] : []),
    { v: r.e200[last], name: 'EMA200', hint: gap(r.e200[last]), tone: 'var(--s2)' }, { v: r.e50[last], name: 'EMA50', hint: gap(r.e50[last]), tone: 'var(--s1)' }, nowRung,
  ].filter((q) => Number.isFinite(q.v))
  return (
    <div className="an-result grid grid-cols-[minmax(0,1fr)] gap-4">
      <section className={'card an-verdict ' + (!p ? '' : p.side > 0 ? 'is-good' : 'is-bad')}>
        <div className="an-say">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-[17px]">{r.name}<span className="font-normal text-fg-2">, {r.rule === 'new' ? (r.t.crypto ? 'сделка до 5 дней' : 'сделка до 3 месяцев') : r.tf === '4h' ? 'на дни' : 'на недели'}</span></h2>
            <span className="num text-[13px] text-fg-3">посчитано {hm(r.at)}</span>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
            <span className={'an-word ' + col}>{word}</span>
            <span className={'pill ' + (!p ? 'bg-surface-3 text-fg-2' : p.side > 0 ? 'is-good' : 'is-bad')}>{r.rule === 'new' ? `условий ${okN} из ${r.conds.length}` : p ? `сигнал ${power}` : 'сделки нет'}</span>
          </div>
          <p className="mt-3 text-[15px] text-fg-2">{r.rule === 'new' ? (p ? 'Все условия правила выполнены.' : 'Условия входа не выполнены.') : <>Оценка <b className="num font-semibold text-fg">{sg(r.score, 0)}</b> из 100{p ? '.' : `, для сделки нужно от ±${THRESHOLD}.`}</>}</p>
          <dl className="an-trio mt-5">
            <div><dt>{nowName}</dt><dd className="num">{px(now.price)}</dd></div>
            {x && <div><dt>Прибыль к риску</dt><dd className="num">{x.rr} : 1</dd></div>}
            {x && <div><dt>Срок сделки</dt><dd className="num">до {x.hold} <span className="text-[14px] font-normal text-fg-2">{bars}</span></dd></div>}
            {!x && <div><dt>Оценка</dt><dd className="num">{sg(r.score, 0)} <span className="text-[14px] font-normal text-fg-2">из 100</span></dd></div>}
            {!x && <div><dt>Сделок на истории</dt><dd className="num">{r.bt.all.n}</dd></div>}
          </dl>
          {r.rule === 'new' && <ul className="an-conds mt-5">{r.conds.map((c) => <li key={c.text}><span className={'an-tick ' + (c.ok ? 'is-ok' : '')}><Tick ok={c.ok} /><span className="sr-only">{c.ok ? 'выполнено' : 'не выполнено'}</span></span><span className={c.ok ? 'text-fg-2' : 'text-fg'}>{c.text[0].toUpperCase() + c.text.slice(1)}</span></li>)}</ul>}
          {p?.kind === 'limit' && <p className="mt-4 text-[14px] leading-relaxed text-fg-2">Цена ушла далеко от средней, поэтому вход лимитный, на откате. Если за {LIMIT_BARS} {bars} цена туда не вернётся, сценарий отменяется.</p>}
          {!p && r.rule === 'new' && r.brk && <p className="mt-4 text-[14.5px] leading-relaxed text-fg-2">Тренд вверх уже есть. Сделка появится, если 4-часовая свеча закроется выше <b className="num font-semibold text-fg">{px(r.brk.entry)}</b>. Тогда примерно: TP <span className="num text-good">{px(r.brk.tp)}</span>, SL <span className="num text-bad">{px(r.brk.sl)}</span>.</p>}
          {!p && r.rule === 'old' && <div className="mt-4 grid gap-3">
            <p className="text-[14.5px] leading-relaxed text-fg-2">Сигналы противоречат друг другу, ясного направления нет. Уровни, после пробоя которых картина изменится:</p>
            <div className="grid gap-2 sm:grid-cols-2">{[r.up, r.down].map((b) => <div key={b.side} className="num rounded-xl bg-surface-2 px-3.5 py-3 text-[14px] text-fg-2"><div className={'mb-1 font-semibold ' + (b.side > 0 ? 'text-good' : 'text-bad')}>{b.side > 0 ? `Выше ${px(b.entry)}: лонг` : `Ниже ${px(b.entry)}: шорт`}</div>TP {px(b.tp)}, SL {px(b.sl)}</div>)}</div>
            <p className="text-[13px] text-fg-3">Эти уровни: границы последних 20 свечей. На истории они не проверены.</p>
          </div>}
          <div className="mt-5 grid gap-2 empty:hidden">
            {p && r.rule === 'new' && r.newsBg < -0.3 && <Note tone="warn">Новостной фон сейчас плохой. На сигнал он не влияет, но риск выше обычного.</Note>}
            {hit && <Note tone="error">{hit}. Нажми «Анализ» ещё раз, эти уровни больше не действуют.</Note>}
            {r.earnings && <Note tone="warn">Скоро отчёт компании: {r.earnings.split('-').reverse().join('.')}. Цена может перепрыгнуть стоп.</Note>}
            {/^1(0+|M)[A-Z]/.test(r.t.ticker) && <Note>Контракт {r.t.ticker}: это сразу {r.t.ticker.match(/^1(0+|M)/)![0]} монет, цена указана за всю пачку.</Note>}
            {!r.prices.live && <Note tone="warn">Живой цены для этого актива в бесплатных источниках нет. Расчёт по закрытию {hm(r.prices.time).slice(0, 10).split('-').reverse().join('.')}.</Note>}
          </div>
          <div className="mt-auto flex flex-wrap gap-2.5 pt-6">
            {p && r.t.reg && BOOK.has(r.t.id) && p.side > 0 && <a href="#/m/aladdin" onClick={() => save('whatif', { id: r.t.id, side: 'buy' })} className="an-pf btn btn-main">Проверить эту сделку в моём портфеле</a>}
            <button type="button" onClick={() => again?.()} disabled={!again} className="an-re btn">Актуализировать данные</button>
          </div>
        </div>
        <div className="an-rungs"><div>
          <h3 className="mb-3 text-[15.5px]">{p ? 'Уровни сделки' : r.brk ? 'Уровни, если будет пробой' : r.rule === 'old' ? 'Границы диапазона' : 'Где сейчас цена'}</h3>
          <Ladder rungs={rungs} ghost={!p} zones={x ? [{ a: x.entry, b: x.tp, up: true, text: 'прибыль' }, { a: x.entry, b: x.sl, up: false, text: 'риск' }] : []} />
        </div></div>
      </section>

      <div className="an-row">
        <Panel title={`График, ${TF_NAME[r.tf]}`} actions={<Legend items={[{ label: 'EMA50', color: 'var(--s1)' }, { label: 'EMA200', color: 'var(--s2)' }]} />}>
          <CandleChart s={r.series} overlays={overlays} range={130} height={narrow ? 360 : 530} plan={levels} />
        </Panel>
        <Panel title={r.rule === 'new' ? 'Общая картина' : 'Из чего сложилась оценка'} actions={<span className="num text-[15px]"><b className={'text-[20px] font-semibold ' + (r.score > 0 ? 'text-good' : r.score < 0 ? 'text-bad' : 'text-fg')}>{sg(r.score, 0)}</b> <span className="text-fg-3">из 100</span></span>}>
          <div className="an-scale mt-2" role="img" aria-label={`Оценка ${sg(r.score, 0)} на шкале от −100 до +100`}>
            {r.rule === 'old' && [-THRESHOLD, THRESHOLD].map((v) => <u key={v} style={{ left: `${50 + v / 2}%` }} />)}
            <i style={{ left: `${50 + Math.max(-98, Math.min(98, r.score)) / 2}%` }} />
          </div>
          <div className="num mb-4 mt-2 flex justify-between text-[13px] text-fg-3"><span>−100</span>{r.rule === 'old' && <span>сделка от ±{THRESHOLD}</span>}<span>+100</span></div>
          <ul className="an-parts">
            {r.parts.map((q) => (
              <li key={q.key}>
                <div className="flex justify-between gap-3 text-[14.5px]"><span>{q.name}</span><span className={'num font-semibold ' + (q.pts > 0.5 ? 'text-good' : q.pts < -0.5 ? 'text-bad' : 'text-fg-3')}>{sg(q.pts, 0)} <span className="text-[13px] font-normal text-fg-3">из ±{q.max}</span></span></div>
                <div className="an-meter"><span className={q.pts >= 0 ? 'is-up' : 'is-dn'} style={{ left: q.pts >= 0 ? '50%' : `${50 - (Math.abs(q.pts) / q.max) * 50}%`, width: `${(Math.abs(q.pts) / q.max) * 50}%` }} /></div>
                <div className="text-[13px] leading-snug text-fg-3">{q.why}</div>
              </li>
            ))}
          </ul>
          {r.rule === 'new' && <p className="mt-4 border-t border-line pt-3 text-[13px] leading-relaxed text-fg-3">Для справки. Решение о сделке принимают условия выше: новости и funding на истории проверить нельзя, поэтому на сигнал они не влияют.</p>}
        </Panel>
      </div>

      <div className="an-row">
        <Panel title={<>Новости <span className="num font-normal text-fg-3">{r.news.length}</span></>} actions={<a className="btn btn-ghost" target="_blank" rel="noopener noreferrer" href={`https://news.google.com/search?q=${encodeURIComponent(r.query + ' when:4d')}&hl=en-US&gl=US&ceid=US:en`}>Открыть в Google</a>}>
          {!r.googleOk && <div className="mb-2"><Note tone="warn">Источник недоступен: поиск Google не ответил.{r.news.length ? ' Ниже новости Yahoo Finance.' : ''}</Note></div>}
          {!r.news.length && r.googleOk && <p className="text-[14px] text-fg-3">За 4 дня новостей с упоминанием актива в заголовке нет.</p>}
          <ul className="an-news">
            {r.news.map((n) => (
              <li key={n.id}>
                <a href={n.url} target="_blank" rel="noopener noreferrer" title={n.title}>{ai.results[n.id]?.ru || n.title}</a>
                <span className={'an-mood ' + (n.sc.dir > 0 ? 'is-good' : n.sc.dir < 0 ? 'is-bad' : '')} title={n.sc.why}>{n.sc.dir > 0 ? 'хорошая' : n.sc.dir < 0 ? 'плохая' : 'нейтральная'}</span>
                <span className="col-span-2 text-[13px] leading-snug text-fg-3">{ai.results[n.id]?.ru && <span className="block break-words">{n.title}</span>}{n.source}, {timeAgo(n.time)} назад</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title="Проверка на истории" bodyClass="grid gap-3">
          <Equity trades={r.rule === 'new' || !p ? r.bt.trades : r.bt.trades.filter((q) => q.side === p.side)} what={r.rule === 'new' || !p ? 'всех сделок' : p.side > 0 ? 'всех лонгов' : 'всех шортов'} />
          {r.rule === 'new' ? <History2 bt={r.bt} crypto={r.t.crypto} /> : <History bt={bt} all={r.bt} plan={p} />}
        </Panel>
      </div>

      <footer className="an-src num">
        <div>Цена и свечи: {r.prices.source}, {hm(r.prices.time)}{r.prices.live ? ', обновляется каждые 10 секунд' : ''}.{!r.t.crypto && r.prices.live ? ' Это цена контракта на бирже Binance, она может немного отличаться от цены самого актива.' : ''}</div>
        <div>Новости: {r.googleOk ? 'Google Новости (через Jina Reader или rss2json)' : r.news.length ? 'Yahoo Finance (файл сайта)' : 'источник недоступен'}, запрос «{r.query}», получено {hm(r.at)}.</div>
        <div>Это расчёт по правилу, а не индивидуальный совет. Не является инвестиционной рекомендацией.</div>
      </footer>
    </div>
  )
}

/** Те же сделки проверки, сложенные по порядку: итог в суммах риска. */
function Equity({ trades, what }: { trades: Backtest['trades']; what: string }) {
  if (trades.length < 2) return null
  let s = 0
  const my = (t: number) => new Date(t).toLocaleDateString('ru-RU', { month: 'short', year: 'numeric' })
  const v = [0, ...trades.map((t) => (s += t.r))], lo = Math.min(...v), hi = Math.max(...v), y = (q: number) => 4 + (1 - (q - lo) / (hi - lo || 1)) * 92, zero = y(0), end = v[v.length - 1]
  const d = v.map((q, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 300).toFixed(1)} ${y(q).toFixed(1)}`).join(''), col = end >= 0 ? 'var(--good)' : 'var(--bad)'
  return (
    <figure className="m-0 rounded-xl bg-surface-2 px-3.5 pb-3 pt-3">
      <figcaption className="flex items-baseline justify-between gap-3 text-[13px] text-fg-3"><span>Сумма итогов {what}, в суммах риска</span><b className="num text-[17px] font-semibold" style={{ color: col }}>{sg(end, 1)}</b></figcaption>
      <svg viewBox="0 0 300 100" preserveAspectRatio="none" className="mt-2 block h-[104px] w-full" role="img" aria-label={`Сумма итогов ${trades.length} сделок: ${sg(end, 1)}`}>
        <path d={`${d}L300 ${zero}L0 ${zero}Z`} fill={col} opacity="0.12" /><path d={`M0 ${zero}H300`} stroke="var(--ctl)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" /><path d={d} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="num mt-1.5 flex justify-between text-[13px] text-fg-3"><span>{my(trades[0].t)}</span><span>{my(trades[trades.length - 1].t)}</span></div>
    </figure>
  )
}

/** Честная справка: как это же правило отработало на истории именно этого актива. */
function History({ bt, all, plan }: { bt: BtSide; all: Backtest; plan: Plan | null }) {
  const what = !plan ? 'сделок' : plan.side > 0 ? 'лонгов' : 'шортов', since = new Date(all.from).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
  if (!bt.n) return <Note tone="warn">По этому правилу {what} на истории актива не было, проверить его не на чем.</Note>
  const few = bt.n < 30, bad = bt.avg <= -0.1, flat = Math.abs(bt.avg) < 0.1
  return (
    <div className="an-hist"><Note tone={bad ? 'error' : few || flat ? 'warn' : 'info'}>
      <b>{bad ? 'На истории это правило теряло деньги.' : flat ? 'На истории это правило сработало примерно в ноль.' : few ? 'На истории плюс, но сделок слишком мало для вывода.' : 'На истории это правило было в плюсе.'}</b>{' '}
      Период: {since} — сейчас, {what}: {bt.n}. В плюс закрылось {(bt.win * 100).toFixed(0)}%, средний итог сделки {sg(bt.avg, 2)} от суммы риска (с комиссией). Новости и funding в проверку не входят.
      <span className="mt-1 block text-fg-3">Общая проверка 31.12.2026 на сроке «Дни»: 14 активов, 585 сделок, в среднем −0,10 от суммы риска. Устойчивого преимущества у правила нет, уровни помогают ограничить убыток, а не угадать рынок.</span>
    </Note></div>
  )
}

/** Проверка проверенного правила: на этом активе и на всей выборке (числа — прогон 31.12.2026, см. signal.ts). */
function History2({ bt, crypto }: { bt: Backtest; crypto: boolean }) {
  const a = bt.all, bad = a.n > 0 && a.avg <= 0, since = new Date(bt.from).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
  return (
    <div className="an-hist space-y-2">
      <Note tone={bad && a.n >= 30 ? 'error' : a.n < 30 ? 'warn' : 'info'}>
        {a.n ? <><b>На этом активе: {(a.win * 100).toFixed(0)}% сделок в плюс, средний итог {sg(a.avg, 2)} от суммы риска.</b> Сделок: {a.n}, период: {since} — сейчас.{a.n < 30 ? ' Их мало, вывод ненадёжный.' : ''}{bad && a.n >= 30 ? ' Здесь правило теряло деньги.' : ''}</> : 'На истории этого актива сделок по правилу не было.'}
      </Note>
      <details className="an-more" open>
        <summary>Насколько правилу можно верить</summary>
        {crypto ? <ul className="list-disc space-y-1.5 pl-4 leading-relaxed">
          <li>20 монет, 2020–2026: 3116 сделок, 53% в плюс, в среднем +0,10 от суммы риска.</li>
          <li>После 2024 года, на данных вне основного отбора: 52% в плюс, +0,05. Преимущество небольшое и слабеет: в 2026 году около нуля.</li>
          <li>Худший год — 2022: 40% в плюс, −0,11. Падающий рынок правило проигрывает.</li>
          <li>Покупка в любой момент с теми же стопом и целью давала около нуля, то есть условия входа что-то добавляют.</li>
        </ul> : <ul className="list-disc space-y-1.5 pl-4 leading-relaxed">
          <li>22 актива сайта за 9 лет: 1180 сделок, 61% в плюс, в среднем +0,19 от суммы риска.</li>
          <li>48 других акций, которых при выборе правила не было: 2206 сделок, 55% в плюс, +0,06. Это более честная цифра.</li>
          <li>Худший год — 2022: 32% и 43% в плюс, убыток.</li>
          <li>Покупка в любой момент с теми же стопом и целью давала почти то же самое. Прибыль здесь в основном от роста рынка, а не от точного входа.</li>
        </ul>}
        <p className="text-[13px] leading-relaxed text-fg-3">Комиссия учтена (0,15% за сделку){crypto ? ', плата funding — нет, она уменьшит результат' : ''}. Срок сделки до {holdOf(crypto)} {crypto ? 'свечей по 4 часа' : 'дней'}. Прошлое не гарантирует будущего.</p>
      </details>
    </div>
  )
}
