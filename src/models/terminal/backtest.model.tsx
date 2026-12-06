import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { REGISTRY, assetById } from '../../lib/assets'
import { useSeries, srcLine, fmtDate, type Series } from '../../lib/marketData'
import { sma, rsi as rsiF, idxOnOrBefore, shiftDate, periodsPerYear } from '../../lib/ta'
import { D } from '../../details/common'
import { Panel, StatsCard, CsvButton, Note } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { CandleChart } from '../../components/CandleChart'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { mean, std } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { asset: string; strategy: string; years: number; fee: number; slip: number; capital: number; fast: number; slow: number; rsiLow: number; rsiHigh: number }
type Trade = { inI: number; outI: number | null; inPx: number; outPx: number | null; ret: number | null }
type Result = { equity: number[]; trades: Trade[]; inPos: boolean[] }

/** Активы, по которым есть реальные цены. */
export const DATA_ASSETS = REGISTRY.filter((a) => a.yf || a.binance || a.id === 'ton')
export const assetOptions = () => DATA_ASSETS.map((a) => ({ value: a.id, label: `${a.ticker.split(' ')[0]} · ${a.name}` }))

/**
 * Симуляция «всё или ничего» без заглядывания в будущее: сигнал считается по закрытию дня i
 * (индикаторы используют только цены ≤ i) и исполняется по тому же закрытию с проскальзыванием.
 * Комиссия берётся с суммы каждой сделки (вход и выход). Свободные деньги лежат без процентов.
 */
export function simulate(c: number[], i0: number, want: (i: number, inPos: boolean) => boolean, fee: number, slip: number, capital: number, forceStart = false): Result {
  let cash = capital, units = 0
  const equity: number[] = [], trades: Trade[] = [], inPos: boolean[] = []
  for (let i = i0; i < c.length; i++) {
    const pos = units > 0
    const w = forceStart && i === i0 ? true : want(i, pos)
    if (w && !pos) {
      const px = c[i] * (1 + slip); units = (cash * (1 - fee)) / px; trades.push({ inI: i, outI: null, inPx: px, outPx: null, ret: null }); cash = 0
    } else if (!w && pos) {
      const px = c[i] * (1 - slip); cash = units * px * (1 - fee); units = 0
      const t = trades[trades.length - 1]; t.outI = i; t.outPx = px; t.ret = (px * (1 - fee)) / (t.inPx / (1 - fee)) - 1
    }
    equity.push(cash + units * c[i]); inPos.push(units > 0)
  }
  const t = trades[trades.length - 1]
  if (t && t.outI === null) t.ret = (c[c.length - 1] * (1 - fee)) / (t.inPx / (1 - fee)) - 1 // открытая позиция — по последней цене
  return { equity, trades, inPos }
}
export function stats(eq0: number[], ppy: number, capital: number, rf = 0) {
  const eq = [capital, ...eq0] // от стартового капитала: издержки первой покупки учитываются
  const r = eq.slice(1).map((v, i) => Math.log(v / eq[i]))
  let peak = eq[0], mdd = 0
  for (const v of eq) { peak = Math.max(peak, v); mdd = Math.min(mdd, v / peak - 1) }
  const years = r.length / ppy, total = eq[eq.length - 1] / eq[0] - 1, sd = std(r) * Math.sqrt(ppy)
  const arith = mean(r) * ppy + (std(r) ** 2 * ppy) / 2
  return { total, cagr: Math.pow(1 + total, 1 / years) - 1, sharpe: sd > 0 ? (arith - rf) / sd : NaN, mdd, vol: sd, years }
}

const STRATS = [{ value: 'sma', label: 'Пересечение SMA 50/200' }, { value: 'rsi', label: 'RSI: покупка < 30, продажа > 70' }, { value: 'bh', label: 'Buy & hold (купить и держать)' }]
const COLORS: Record<string, string> = { sma: 'var(--s1)', rsi: 'var(--s3)', bh: 'var(--fg-3)' }

function View({ params: p }: ViewProps<P>) {
  const a = assetById(p.asset) ?? assetById('spy')!
  const S = useSeries(a.id)
  if (S.loading) return <Panel><div className="py-8 text-center text-[13px] text-fg-3">Загрузка реальных цен…</div></Panel>
  if (!S.data) return <Panel title="Нет данных"><div className="py-4 text-[14px]"><b>{a.name}</b>: нет данных для бэктеста. {a.note ?? ''}</div></Panel>
  return <Run s={S.data} p={p} name={a.name} ticker={a.ticker.split(' ')[0]} />
}

function Run({ s, p, name, ticker }: { s: Series; p: P; name: string; ticker: string }) {
  const c = s.c, n = c.length
  const i0 = Math.max(0, idxOnOrBefore(s.t, shiftDate(s.t[n - 1], 0, 0, -p.years)))
  const ppy = periodsPerYear(s)
  const R = useMemo(() => {
    const fast = sma(c, p.fast), slow = sma(c, p.slow), rs = rsiF(c, 14)
    const fee = p.fee / 100, slip = p.slip / 100
    const res: Record<string, Result> = {
      bh: simulate(c, i0, () => true, fee, slip, p.capital, true),
      sma: simulate(c, i0, (i) => Number.isFinite(slow[i]) && fast[i] > slow[i], fee, slip, p.capital),
      rsi: simulate(c, i0, (i, pos) => (!Number.isFinite(rs[i]) ? pos : pos ? !(rs[i] > p.rsiHigh) : rs[i] < p.rsiLow), fee, slip, p.capital),
    }
    const raw = simulate(c, i0, () => true, 0, 0, p.capital, true) // buy&hold без издержек — для сверки
    return { res, raw, fast, slow, rs }
  }, [c, i0, p.fast, p.slow, p.fee, p.slip, p.capital, p.rsiLow, p.rsiHigh])
  const st = Object.fromEntries(Object.entries(R.res).map(([k, r]) => [k, stats(r.equity, ppy, p.capital)])) as Record<string, ReturnType<typeof stats>>
  const cur = R.res[p.strategy] ?? R.res.sma, cs = st[p.strategy] ?? st.sma
  const closed = cur.trades.filter((t) => t.ret !== null), wins = closed.filter((t) => t.ret! > 0).length
  const exposure = cur.inPos.filter(Boolean).length / cur.inPos.length
  const priceRet = c[n - 1] / c[i0] - 1, rawRet = R.raw.equity[R.raw.equity.length - 1] / p.capital - 1
  const step = Math.max(1, Math.floor((n - i0) / 700))
  const chart = useMemo(() => {
    const out: Record<string, number>[] = []
    for (let k = 0; k < n - i0; k += step) out.push({ k, sma: R.res.sma.equity[k], rsi: R.res.rsi.equity[k], bh: R.res.bh.equity[k] })
    const last = n - i0 - 1; if (out[out.length - 1].k !== last) out.push({ k: last, sma: R.res.sma.equity[last], rsi: R.res.rsi.equity[last], bh: R.res.bh.equity[last] })
    return out
  }, [R, n, i0, step])
  const ddChart = useMemo(() => chart.map((x) => ({ k: x.k })), [chart])
  const dd = useMemo(() => {
    const out: { k: number; s: number; b: number }[] = []; let ps = 0, pb = 0
    const es = cur.equity, eb = R.res.bh.equity
    for (let k = 0; k < es.length; k++) { ps = Math.max(ps, es[k]); pb = Math.max(pb, eb[k]); if (k % step === 0 || k === es.length - 1) out.push({ k, s: es[k] / ps - 1, b: eb[k] / pb - 1 }) }
    return out
  }, [cur, R, step])
  void ddChart
  const dt = (k: number) => fmtDate(s.t[i0 + Math.round(k)] ?? '')
  const sl: Series = useMemo(() => ({ ...s, t: s.t.slice(i0), o: s.o.slice(i0), h: s.h.slice(i0), l: s.l.slice(i0), c: s.c.slice(i0), v: s.v.slice(i0) }), [s, i0])
  const markers = cur.trades.flatMap((t) => [{ i: t.inI - i0, kind: 'golden' as const, label: 'покупка' }, ...(t.outI !== null ? [{ i: t.outI - i0, kind: 'death' as const, label: 'продажа' }] : [])])
  const overlays = p.strategy === 'sma' ? [{ name: `SMA${p.fast}`, data: R.fast.slice(i0), color: 'var(--s1)' }, { name: `SMA${p.slow}`, data: R.slow.slice(i0), color: 'var(--s3)', width: 1.8 }] : []
  const vsBH = cs.total - st.bh.total
  return (
    <>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-1 rounded-[6px] border border-line bg-surface px-5 py-3">
        <div><div className="eyebrow text-fg-3">{ticker} · {STRATS.find((x) => x.value === p.strategy)?.label}<MetricInfo k="btStrat" /></div><div className="font-display text-[28px] leading-none">{name}</div></div>
        <div className="num text-[12px] text-fg-2">{dt(0)} — {dt(n - i0 - 1)} · {n - i0} дн. · капитал ${p.capital.toLocaleString('ru-RU')}</div>
        <div className="num ml-auto text-[11px] text-good">● {srcLine(s)}</div>
      </div>
      <StatsCard items={[
        { label: <ML k="cagr">CAGR</ML>, value: pct(cs.cagr, 1), tone: cs.cagr >= 0 ? 'good' : 'bad', hint: `итого ${pct(cs.total, 1)}` },
        { label: <ML k="sharpe">Sharpe</ML>, value: fmt(cs.sharpe, 2), tone: 'accent', hint: `B&H ${fmt(st.bh.sharpe, 2)}` },
        { label: <ML k="mdd">Max drawdown</ML>, value: pct(cs.mdd, 1), tone: 'bad', hint: `B&H ${pct(st.bh.mdd, 1)}` },
        { label: <ML k="btTrades">Сделок</ML>, value: String(cur.trades.length), hint: cur.trades.some((t) => t.outI === null) ? 'последняя открыта' : 'все закрыты' },
        { label: <ML k="btWin">% прибыльных</ML>, value: closed.length ? pct(wins / closed.length, 0) : '—', hint: `${wins} из ${closed.length}` },
        { label: <ML k="btExposure">Время в рынке</ML>, value: pct(exposure, 0) },
        { label: <ML k="btVsBH">vs Buy & hold</ML>, value: (vsBH >= 0 ? '+' : '') + (vsBH * 100).toFixed(1) + ' п.п.', tone: vsBH >= 0 ? 'good' : 'bad', hint: `B&H итого ${pct(st.bh.total, 1)}` },
      ]} />
      <Panel title={<span>Кривая капитала, $<MetricInfo k="btEquity" /></span>} actions={<CsvButton rows={() => chart.map((x) => ({ date: s.t[i0 + x.k], ...x }))} />}>
        <LineChartBox data={chart} x="k" height={300} logY xFmt={dt} refY={[{ v: p.capital, label: 'старт' }]}
          series={STRATS.map((x) => ({ key: x.value, name: x.label, color: COLORS[x.value], width: x.value === p.strategy ? 2.6 : 1.4, dash: x.value === 'bh' }))} />
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title={<span>Просадки: стратегия vs buy & hold<MetricInfo k="dd" /></span>}>
          <LineChartBox data={dd} x="k" height={200} xFmt={dt} series={[{ key: 's', name: 'стратегия', color: COLORS[p.strategy] ?? 'var(--s1)', area: true, width: 1.5 }, { key: 'b', name: 'buy & hold', color: 'var(--fg-3)', width: 1.2, dash: true }]} />
        </Panel>
        <Panel title="Сравнение всех стратегий">
          <table className="w-full text-[12.5px] [&_td+td]:pl-3 [&_th+th]:pl-3">
            <thead><tr className="text-[10px] uppercase tracking-[0.1em] text-fg-3"><th className="py-1 text-left font-medium">Стратегия</th><th className="text-right font-medium">Итого</th><th className="text-right font-medium">CAGR</th><th className="text-right font-medium">Sharpe</th><th className="text-right font-medium">Max DD</th><th className="text-right font-medium">Сделок</th></tr></thead>
            <tbody>{STRATS.map((x) => (
              <tr key={x.value} className={'border-t border-line ' + (x.value === p.strategy ? 'font-semibold' : '')}><td className="py-1.5"><span style={{ color: COLORS[x.value] }}>■</span> {x.label}</td>
                <td className={'num text-right ' + (st[x.value].total >= 0 ? 'text-good' : 'text-bad')}>{pct(st[x.value].total, 1)}</td><td className="num text-right">{pct(st[x.value].cagr, 1)}</td>
                <td className="num text-right">{fmt(st[x.value].sharpe, 2)}</td><td className="num text-right text-bad">{pct(st[x.value].mdd, 1)}</td><td className="num text-right">{R.res[x.value].trades.length}</td></tr>
            ))}</tbody>
          </table>
          <div className="mt-3 rounded-[4px] border border-line bg-surface-2 px-3 py-2 text-[11.5px] text-fg-2" data-testid="bh-check">
            Сверка: изменение цены {ticker} за период <b className="num">{pct(priceRet, 2)}</b> = buy & hold без издержек <b className="num">{pct(rawRet, 2)}</b>; с комиссией {p.fee}% и проскальзыванием {p.slip}% — <b className="num">{pct(st.bh.total, 2)}</b>.
          </div>
        </Panel>
      </div>
      <Panel title="Сделки на графике цены (▲ покупка · ▼ продажа)">
        <CandleChart s={sl} overlays={overlays} markers={markers} range={99999} style="line" logY rsi={p.strategy === 'rsi' ? R.rs.slice(i0) : null} height={p.strategy === 'rsi' ? 420 : 340} />
        <Src s={s} />
      </Panel>
      <Panel title={`Последние сделки (${Math.min(15, cur.trades.length)} из ${cur.trades.length})`}>
        {cur.trades.length ? (
          <table className="w-full text-[12px]"><thead><tr className="text-[10px] uppercase tracking-[0.1em] text-fg-3"><th className="py-1 text-left font-medium">Вход</th><th className="text-right font-medium">Цена входа</th><th className="text-left pl-4 font-medium">Выход</th><th className="text-right font-medium">Цена выхода</th><th className="text-right font-medium">Результат</th></tr></thead>
            <tbody>{cur.trades.slice(-15).reverse().map((t, i) => (
              <tr key={i} className="num border-t border-line"><td className="py-1">{fmtDate(s.t[t.inI])}</td><td className="text-right">{fmt(t.inPx, 2)}</td><td className="pl-4">{t.outI !== null ? fmtDate(s.t[t.outI]) : <span className="text-fg-3">открыта</span>}</td><td className="text-right">{t.outPx !== null ? fmt(t.outPx, 2) : '—'}</td>
                <td className={'text-right ' + (t.ret! >= 0 ? 'text-good' : 'text-bad')}>{pct(t.ret!, 1)}</td></tr>
            ))}</tbody></table>
        ) : <Note>За период стратегия не открыла ни одной сделки.</Note>}
        <div className="mt-2 text-[10.5px] text-fg-3">Прошлые результаты не гарантируют будущих. Не является инвестиционной рекомендацией.</div>
      </Panel>
    </>
  )
}
const Src = ({ s }: { s: Series }) => <div className="num mt-2 text-[10.5px] text-fg-3">Источник: {srcLine(s)}</div>

export const model = defineModel<P>({
  id: 'backtest',
  name: 'Бэктест стратегий',
  category: 'terminal',
  type: 'stochastic',
  View,
  order: 4,
  summary: 'Проверка торговых стратегий на реальных ценах (Yahoo Finance / Binance): buy & hold, пересечение SMA 50/200 и RSI 30/70 с комиссией и проскальзыванием. Кривая капитала, CAGR, Sharpe, просадка, число сделок, % прибыльных и сравнение с «купить и держать».',
  paramsSchema: [
    { key: 'asset', label: 'Актив', kind: 'select', default: 'spy', options: assetOptions(),
      details: D('На каком активе проверять стратегию. Берутся реальные дневные цены закрытия (акции — скорректированные на сплиты и дивиденды).', 'Не число.', 'Не число.', 'Индексы (SPY, QQQ) — классика бэктестов; крипта — высокая волатильность и много сигналов.', 'SPY за 10 лет — эталон «купить и держать».') },
    { key: 'strategy', label: 'Стратегия', kind: 'select', default: 'sma', options: STRATS,
      details: D('Правило входа и выхода. Buy & hold — купить в первый день и держать до конца. SMA 50/200 — держать, пока быстрая средняя выше медленной. RSI — купить, когда RSI(14) ниже 30, продать, когда выше 70.', 'Не число.', 'Не число.', 'Сравнивайте любую стратегию с buy & hold — он всегда показан на графике пунктиром.', 'SMA 50/200 на S&P 500 исторически снижала просадки 2008 и 2022, но часто отставала по доходности.') },
    { key: 'years', label: 'Период, лет', kind: 'number', min: 1, max: 10, step: 1, default: 10,
      details: D('Сколько последних лет истории тестировать. Индикаторы считаются по всей доступной истории, поэтому с первого дня периода они уже «прогреты».', 'Больше рыночных режимов (кризисы, бычьи рынки) — выводы надёжнее.', 'Результат сильнее зависит от одного удачного или неудачного года.', '5–10 лет; меньше 3 — статистически слабо.', '10 лет SPY ≈ 2 500 торговых дней и включает 2020 и 2022.', 'T = \\hl{Y}') },
    { key: 'fee', label: 'Комиссия, %', kind: 'number', min: 0, max: 1, step: 0.01, default: 0.05,
      details: D('Комиссия брокера или биржи в процентах от суммы каждой сделки — берётся и при покупке, и при продаже.', 'Частые сделки теряют всё больше: RSI-стратегия страдает сильнее трендовой.', 'Ближе к идеальному миру без издержек.', '0–0,05% у брокеров США, 0,1% на Binance спот, до 0,3% у части российских брокеров.', 'При 0,1% и 20 сделках в год теряется ≈ 4% в год только на комиссиях.', 'V \\leftarrow V\\,(1 - \\hl{f})') },
    { key: 'slip', label: 'Проскальзывание, %', kind: 'number', min: 0, max: 1, step: 0.01, default: 0.05,
      details: D('Насколько реальная цена исполнения хуже цены сигнала (закрытия): спред и движение цены при входе.', 'Стратегия исполняется хуже — проверка на устойчивость.', 'Ближе к идеальному исполнению.', 'Ликвидные акции и индексы 0,02–0,05%; альткоины 0,1–0,5%.', 'Покупка по сигналу при цене 100 и проскальзывании 0,1% → фактически по 100,10.', 'P_{\\text{исп}} = P_{\\text{close}}(1 \\pm \\hl{s})') },
    { key: 'capital', label: 'Начальный капитал, $', kind: 'number', min: 1000, max: 1000000, step: 1000, default: 10000,
      details: D('Стартовая сумма на счёте. На проценты не влияет — только масштаб кривой капитала.', 'Масштаб графика больше.', 'Масштаб меньше.', 'Любое значение.', '$10 000 → итоговая сумма сразу читается как «во сколько раз выросли деньги».') },
    { key: 'fast', label: 'Быстрая SMA, дней', kind: 'number', min: 5, max: 100, step: 1, default: 50, showIf: (q) => q.strategy === 'sma',
      details: D('Период быстрой скользящей средней в стратегии пересечения.', 'Меньше сигналов, позже вход и выход.', 'Больше сигналов и ложных пересечений, выше издержки.', '20–50.', 'Классика — 50/200 («золотой крест»).', 'SMA_{\\hl{n}} > SMA_{m}') },
    { key: 'slow', label: 'Медленная SMA, дней', kind: 'number', min: 50, max: 300, step: 5, default: 200, showIf: (q) => q.strategy === 'sma',
      details: D('Период медленной средней — «долгосрочный тренд».', 'Стратегия реже меняет позицию, дольше держит.', 'Быстрее реагирует, но чаще ошибается.', '100–200.', 'SMA200 — самый популярный фильтр долгосрочного тренда у фондов.', 'SMA_{n} > SMA_{\\hl{m}}') },
    { key: 'rsiLow', label: 'RSI: покупать ниже', kind: 'number', min: 10, max: 50, step: 1, default: 30, showIf: (q) => q.strategy === 'rsi',
      details: D('Порог перепроданности: стратегия покупает, когда RSI(14) опускается ниже этого уровня.', 'Покупки чаще, но и «ловля падающих ножей» тоже.', 'Покупки реже — только на сильных распродажах.', '20–35.', 'Классика: 30. На крипте часто используют 25.', 'RSI_t < \\hl{L}') },
    { key: 'rsiHigh', label: 'RSI: продавать выше', kind: 'number', min: 50, max: 90, step: 1, default: 70, showIf: (q) => q.strategy === 'rsi',
      details: D('Порог перекупленности: позиция закрывается, когда RSI(14) поднимается выше этого уровня.', 'Держит позицию дольше, ловит больший рост, но может отдать прибыль.', 'Фиксирует прибыль раньше.', '65–80.', 'Классика: 70. В сильном тренде RSI может долго держаться выше 70.', 'RSI_t > \\hl{H}') },
  ],
  presets: [
    { name: 'SPY · SMA 50/200', params: { asset: 'spy', strategy: 'sma', years: 10 }, note: 'Трендовый фильтр на индексе S&P 500' },
    { name: 'BTC · RSI 30/70', params: { asset: 'btc', strategy: 'rsi', years: 8, fee: 0.1, slip: 0.05 }, note: 'Контртрендовая стратегия на биткоине, комиссия Binance' },
    { name: 'NVDA · Buy & hold', params: { asset: 'nvda', strategy: 'bh', years: 10 }, note: 'Проверка: равно реальной доходности акции за период' },
  ],
  explanation: {
    what: 'Бэктест — проверка правила торговли на исторических ценах. Здесь используются реальные дневные цены закрытия из Yahoo Finance (акции, индексы, сырьё) или Binance (крипта). Сигнал считается по закрытию дня и исполняется по той же цене с проскальзыванием — без заглядывания в будущее. С каждой сделки берётся комиссия.',
    formulas: [
      { tex: 'V_{t} = \\text{деньги}_t + \\text{кол-во}_t \\cdot P_t', caption: 'Стоимость счёта' },
      { tex: 'CAGR = (V_T / V_0)^{1/T} - 1,\\quad \\text{Sharpe} = \\frac{\\bar r - r_f}{\\sigma}' },
      { tex: 'MDD = \\min_t \\left(\\frac{V_t}{\\max_{s\\le t}V_s} - 1\\right)' },
    ],
    watch: 'Сравните SMA 50/200 с buy & hold на SPY: доходность обычно ниже, но просадки 2020 и 2022 мельче. Увеличьте комиссию до 0,3% на RSI-стратегии — выигрыш быстро тает. Сверка внизу таблицы показывает, что buy & hold без издержек в точности равен изменению цены актива.',
    applications: 'Проверка торговых идей до запуска, оценка влияния издержек, обучение — почему «простые правила» редко стабильно обгоняют рынок.',
  },
  preview(ctx, w, h, color, fg) {
    ctx.lineWidth = 1.5
    let y1 = h * 0.75, y2 = h * 0.75
    const p1: number[][] = [], p2: number[][] = []
    for (let x = 0; x <= w; x += 4) { const z = Math.sin(x * 0.07) + Math.sin(x * 0.023) * 1.6; y1 -= 0.35 + z * 0.9; y2 -= 0.3 + Math.max(0, z) * 0.9; p1.push([x, y1]); p2.push([x, y2]) }
    for (const [pts, c] of [[p1, fg], [p2, color]] as const) { ctx.strokeStyle = c; ctx.beginPath(); pts.forEach(([x, yy], i) => (i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy))); ctx.stroke() }
  },
})
