/**
 * «Анализ»: выбрал актив → нажал кнопку → сайт сам берёт живую цену, свечи и новости и только после этого
 * выдаёт оценку и уровни сделки (вход, цель, стоп). Правило и его проверка на истории — в signal.ts.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CandleChart } from '../components/CandleChart'
import { Button, Legend, Note, Panel, Segmented, StatsCard, inputCls } from '../components/ui'
import { loadFundamentals, type Series } from '../lib/marketData'
import { timeAgo, type NewsItem } from '../lib/news'
import { autoEnable, enableNewsAI, newsAIState, requestAnalysis, useNewsAI } from '../lib/newsAI'
import { background, newsId, score, type AIResult, type Scored } from '../lib/newsScore'
import { backtest, breakoutPlan, indicators, makePlan, sideOf, techParts, total, LIMIT_BARS, MAX_HOLD, RR, THRESHOLD, type Backtest, type BtSide, type Part, type Plan } from './signal'
import { BASE_TARGETS, coinName, livePrice, loadFunding, loadNews, loadPrices, loadTargets, newsKw, newsQuery, type Prices, type Target, type Tf } from './sources'

type StepState = { s: 'wait' | 'run' | 'ok' | 'warn' | 'err'; note: string }
const STEPS = ['Цена и график', 'Новости в Google', 'Разбор новостей', 'Проверка на истории', 'Оценка и уровни'] as const
type NewsRow = NewsItem & { id: string; sc: Scored }
type Result = {
  t: Target; name: string; tf: Tf; at: number; prices: Prices; series: Series; e50: number[]; e200: number[]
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
  const [q, setQ] = useState(''), [tf, setTf] = useState<Tf>('4h')
  const [steps, setSteps] = useState<StepState[] | null>(null), [res, setRes] = useState<Result | null>(null), [busy, setBusy] = useState(false)
  const run = useRef(0), skipAI = useRef(false)
  const curTf: Tf = target && !target.perp ? '1d' : tf
  useEffect(() => { run.current++; setSteps(null); setRes(null); setBusy(false) }, [target?.id, curTf])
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
      try { prices = await loadPrices(target, curTf) } catch (e) { await newsP.catch(() => null); step(0, 'err', (e as Error).message); return }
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
      const b = prices.bars, x = indicators(b), i = b.c.length - 1, bt = backtest(b, x)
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
      const sc = Math.round(total(parts)), side = sideOf(sc)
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
      step(4, 'ok', side ? (side > 0 ? 'лонг' : 'шорт') : 'сделки нет')
      setRes({ t: target, name: news.name, tf: curTf, at: Date.now(), prices, series, e50: x.e50, e200: x.e200, parts, score: sc, plan: side ? makePlan(b, x, i, side) : null, up: breakoutPlan(b, x, i, 1), down: breakoutPlan(b, x, i, -1), bt, news: rows, query: newsQuery(target, news.name), aiN, googleOk: news.google, earnings })
    } catch (e) { const k = st.findIndex((x) => x.s === 'run'); step(k < 0 ? 4 : k, 'err', (e as Error).message) } finally { if (live()) setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-[1180px] space-y-4 p-3 md:p-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight md:text-[30px]">Анализ</h1>
        <p className="mt-1 max-w-[680px] text-[13px] text-fg-2">Выбери актив и нажми кнопку. Сайт возьмёт текущую цену, свечи и свежие новости, а потом посчитает оценку и уровни сделки.</p>
      </div>

      <Panel>
        <div className="flex flex-wrap items-end gap-3">
          <div className="relative min-w-[220px] flex-1">
            <input className={inputCls + ' !py-2.5 !text-[13px]'} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) pick(found[0]); if (e.key === 'Escape') setQ('') }}
              placeholder={`Найти монету или акцию${all.length > BASE_TARGETS.length ? ` (${all.length})` : ''}: DOGE, PEPE, INTC…`} aria-label="Поиск актива" />
            {q.trim() && (
              <div className="an-found absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-md border border-line bg-[var(--surface-solid)] py-1 shadow-xl">
                {found.map((t) => <button key={t.id} type="button" onClick={() => pick(t)} className="flex w-full cursor-pointer items-center gap-3 px-3 py-2 text-left text-[13px] hover:bg-surface-2"><span className="num w-20 flex-none truncate text-fg">{t.ticker}</span><span className="truncate text-fg-2">{t.name === t.ticker ? '' : t.name}</span><span className="ml-auto flex-none text-[11px] text-fg-3">{t.crypto ? 'монета' : 'рынок'}</span></button>)}
                {!found.length && <div className="px-3 py-2 text-[12px] text-fg-3">{listErr ? 'Полный список Binance не загрузился, доступны только активы ниже.' : 'Ничего не нашлось. Попробуй тикер.'}</div>}
              </div>
            )}
          </div>
          <Segmented<Tf> value={curTf} onChange={setTf} options={target && !target.perp ? [{ value: '1d', label: 'Недели' }] : [{ value: '4h', label: 'Дни' }, { value: '1d', label: 'Недели' }]} />
          <Button variant="primary" className="an-go !px-6 !py-2.5 !text-[13px]" disabled={!target || busy} onClick={start}>{busy ? 'Анализирую…' : `Анализ ${target?.ticker ?? ''}`}</Button>
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {BASE_TARGETS.slice().sort((a, b) => Number(b.crypto) - Number(a.crypto)).map((t) => <Button key={t.id} active={t.id === target?.id} onClick={() => pick(t)}>{t.reg!.name.replace(/ \(.*/, '')}</Button>)}
        </div>
        {sub && !target && <div className="mt-3"><Note tone="warn">{all.length > BASE_TARGETS.length || listErr ? `Актив «${sub}» не найден.` : 'Загружаю список активов…'}</Note></div>}
      </Panel>

      {steps && <Panel title={`Ход анализа · ${target?.name ?? ''}`} actions={busy && steps[2].s === 'run' ? <Button onClick={() => { skipAI.current = true }}>Не ждать ИИ</Button> : undefined}>
        <ol className="an-steps grid gap-2 sm:grid-cols-5">
          {STEPS.map((n, i) => { const s = steps[i]; return (
            <li key={n} className="flex gap-2 text-[12px] sm:block">
              <span className={'num mr-1.5 inline-block w-4 flex-none text-center ' + (s.s === 'ok' ? 'text-good' : s.s === 'err' ? 'text-bad' : s.s === 'run' ? 'animate-pulse text-accent' : 'text-fg-3')}>{s.s === 'ok' ? '✓' : s.s === 'err' ? '✕' : s.s === 'warn' ? '!' : s.s === 'run' ? '●' : '○'}</span>
              <span className={s.s === 'wait' ? 'text-fg-3' : 'text-fg'}>{n}</span>
              <div className={'ml-auto text-right text-[11px] sm:mt-0.5 sm:text-left ' + (s.s === 'err' ? 'text-bad' : 'text-fg-3')}>{s.note}</div>
            </li>) })}
        </ol>
      </Panel>}

      {res && <Verdict r={res} />}
    </div>
  )
}

function Verdict({ r }: { r: Result }) {
  const ai = useNewsAI(), p = r.plan
  const [now, setNow] = useState({ price: r.prices.price, time: r.at })
  useEffect(() => {
    if (!r.t.perp || !r.prices.live) return
    let on = true
    const t = setInterval(() => { if (!document.hidden) livePrice(r.t).then((x) => on && setNow(x), () => {}) }, 10000)
    return () => { on = false; clearInterval(t) }
  }, [r])
  const word = !p ? 'ВНЕ РЫНКА' : p.side > 0 ? 'ЛОНГ' : 'ШОРТ', col = !p ? 'text-fg' : p.side > 0 ? 'text-good' : 'text-bad'
  const abs = Math.abs(r.score), power = abs >= 65 ? 'сильный' : abs >= 45 ? 'средний' : 'слабый'
  const hit = p && ((now.price - p.sl) * p.side <= 0 ? 'Цена уже дошла до стопа' : (now.price - p.tp) * p.side >= 0 ? 'Цена уже дошла до цели' : null)
  const bt: BtSide = !p ? r.bt.all : p.side > 0 ? r.bt.long : r.bt.short, bars = r.tf === '4h' ? 'свечей по 4 часа' : 'дней'
  const levels = useMemo(() => (p ? { entry: p.entry, sl: p.sl, tp: p.tp } : null), [p])
  const overlays = useMemo(() => [{ name: 'EMA50', data: r.e50, color: 'var(--s1)' }, { name: 'EMA200', data: r.e200, color: 'var(--s3)' }], [r])
  return (
    <div className="an-result space-y-4">
      <Panel title={`${r.name} · ${r.tf === '4h' ? 'на дни' : 'на недели'}`} actions={<span className="num text-[11px] text-fg-3">посчитано {hm(r.at)}</span>}>
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1">
          <span className={'an-word text-[34px] font-semibold leading-none tracking-tight ' + col}>{word}</span>
          <span className="text-[13px] text-fg-2">оценка <b className="num text-fg">{sg(r.score, 0)}</b> из 100{p ? `, сигнал ${power}` : `, для сделки нужно от ±${THRESHOLD}`}</span>
          <span className="num ml-auto text-[13px] text-fg-2">{r.prices.live ? 'сейчас' : 'закрытие'} <b className="text-[18px] text-fg">{px(now.price)}</b></span>
        </div>
        {p ? (
          <div className="mt-4">
            <StatsCard cols={4} items={[
              { label: 'Вход', value: px(p.entry), hint: p.kind === 'market' ? 'по текущей цене' : `лимитный, ждать отката (${pct(p.entry / r.prices.price - 1)})` },
              { label: 'Цель · TP', value: px(p.tp), hint: pct(p.tp / p.entry - 1) + ' от входа', tone: 'good' },
              { label: 'Стоп · SL', value: px(p.sl), hint: pct(p.sl / p.entry - 1) + ' от входа', tone: 'bad' },
              { label: 'Прибыль к риску', value: `${RR} : 1`, hint: `срок до ${MAX_HOLD} ${bars}` },
            ]} />
            {p.kind === 'limit' && <p className="mt-2 text-[12px] text-fg-3">Цена ушла далеко от средней, поэтому вход лимитный, на откате. Если за {LIMIT_BARS} {bars} цена туда не вернётся, сценарий отменяется.</p>}
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            <p className="text-[13px] text-fg-2">Сигналы противоречат друг другу, ясного направления нет. Уровни, после пробоя которых картина изменится:</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {[r.up, r.down].map((x) => <div key={x.side} className="num rounded-md border border-line p-3 text-[12.5px] text-fg-2"><div className={'mb-1 font-semibold ' + (x.side > 0 ? 'text-good' : 'text-bad')}>{x.side > 0 ? `Выше ${px(x.entry)} — лонг` : `Ниже ${px(x.entry)} — шорт`}</div>TP {px(x.tp)} · SL {px(x.sl)}</div>)}
            </div>
            <p className="text-[12px] text-fg-3">Эти уровни — границы последних 20 свечей. На истории они не проверены.</p>
          </div>
        )}
        <div className="mt-3 space-y-2">
          {hit && <Note tone="error">{hit}. Нажми «Анализ» ещё раз, эти уровни больше не действуют.</Note>}
          {r.earnings && <Note tone="warn">Скоро отчёт компании: {r.earnings.split('-').reverse().join('.')}. Цена может перепрыгнуть стоп.</Note>}
          {/^1(0+|M)[A-Z]/.test(r.t.ticker) && <Note>Контракт {r.t.ticker} — это сразу {r.t.ticker.match(/^1(0+|M)/)![0]} монет, цена указана за всю пачку.</Note>}
          {!r.prices.live && <Note tone="warn">Живой цены для этого актива в бесплатных источниках нет. Расчёт по закрытию {hm(r.prices.time).slice(0, 10).split('-').reverse().join('.')}.</Note>}
          <History bt={bt} all={r.bt} plan={p} />
        </div>
      </Panel>

      <Panel title={`График · ${TF_NAME[r.tf]}`}>
        <CandleChart s={r.series} overlays={overlays} range={130} height={400} plan={levels} />
        <div className="mt-2"><Legend items={[{ label: 'EMA50', color: 'var(--s1)' }, { label: 'EMA200', color: 'var(--s3)' }]} /></div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Из чего сложилась оценка">
          <ul className="an-parts space-y-3">
            {r.parts.map((x) => (
              <li key={x.key}>
                <div className="flex justify-between text-[13px]"><span>{x.name}</span><span className={'num ' + (x.pts > 0.5 ? 'text-good' : x.pts < -0.5 ? 'text-bad' : 'text-fg-3')}>{sg(x.pts, 0)} <span className="text-fg-3">из ±{x.max}</span></span></div>
                <div className="relative mt-1 h-1.5 rounded bg-surface-2"><span className="absolute inset-y-0 left-1/2 w-px bg-fg-3" /><span className={'absolute inset-y-0 rounded ' + (x.pts >= 0 ? 'bg-good' : 'bg-bad')} style={{ left: x.pts >= 0 ? '50%' : `${50 - (Math.abs(x.pts) / x.max) * 50}%`, width: `${(Math.abs(x.pts) / x.max) * 50}%` }} /></div>
                <div className="mt-1 text-[11.5px] text-fg-3">{x.why}</div>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={`Новости · ${r.news.length}`} actions={<a className="text-[11px] text-accent hover:underline" target="_blank" rel="noopener noreferrer" href={`https://news.google.com/search?q=${encodeURIComponent(r.query + ' when:4d')}&hl=en-US&gl=US&ceid=US:en`}>открыть в Google</a>}>
          {!r.googleOk && <div className="mb-2"><Note tone="warn">Источник недоступен: поиск Google не ответил.{r.news.length ? ' Ниже новости Yahoo Finance.' : ''}</Note></div>}
          {!r.news.length && r.googleOk && <p className="text-[12.5px] text-fg-3">За 4 дня новостей с упоминанием актива в заголовке нет.</p>}
          <ul className="an-news max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
            {r.news.map((n) => (
              <li key={n.id} className="flex gap-2.5 text-[12.5px]">
                <span className={'num w-4 flex-none text-center ' + (n.sc.dir > 0 ? 'text-good' : n.sc.dir < 0 ? 'text-bad' : 'text-fg-3')} title={n.sc.why}>{n.sc.dir > 0 ? '▲' : n.sc.dir < 0 ? '▼' : '•'}</span>
                <span className="min-w-0"><a href={n.url} target="_blank" rel="noopener noreferrer" className="break-words text-fg hover:text-accent" title={n.title}>{ai.results[n.id]?.ru || n.title}</a>{ai.results[n.id]?.ru && <span className="block break-words text-[11px] text-fg-3">{n.title}</span>}<span className="block text-[11px] text-fg-3">{n.source} · {timeAgo(n.time)} назад</span></span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <footer className="num space-y-1 border-t border-line pt-3 text-[11px] text-fg-3">
        <div>Цена и свечи: {r.prices.source} · {hm(r.prices.time)}{r.prices.live ? ' · обновляется каждые 10 секунд' : ''}{!r.t.crypto && r.prices.live ? ' · это цена контракта на бирже Binance, она может немного отличаться от цены самого актива' : ''}</div>
        <div>Новости: {r.googleOk ? 'Google Новости (через Jina Reader или rss2json)' : r.news.length ? 'Yahoo Finance (файл сайта)' : 'источник недоступен'}, запрос «{r.query}» · получено {hm(r.at)}</div>
        <div>Это расчёт по правилу, а не индивидуальный совет. Не является инвестиционной рекомендацией.</div>
      </footer>
    </div>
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
