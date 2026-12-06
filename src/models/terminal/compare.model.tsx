import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { assetById } from '../../lib/assets'
import { useSeriesMany, fmtDate, type Series } from '../../lib/marketData'
import { rsi as rsiF, periodReturns, alignedReturns, riskMetrics, periodsPerYear, shiftDate } from '../../lib/ta'
import { cmapCss } from '../../lib/colormaps'
import { D } from '../../details/common'
import { assetOptions } from './backtest.model'
import { Panel, CsvButton, Note } from '../../components/ui'
import { LineChartBox, seriesColor } from '../../components/charts'
import { MetricInfo } from '../../components/MetricInfo'
import { mean, std } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { a1: string; a2: string; a3: string; a4: string; a5: string; years: number; logY: boolean; rf: number }
const KEYS = ['a1', 'a2', 'a3', 'a4', 'a5'] as const

function View({ params: p }: ViewProps<P>) {
  const ids = useMemo(() => [...new Set(KEYS.map((k) => p[k]).filter((x) => x && x !== 'none'))], [p.a1, p.a2, p.a3, p.a4, p.a5]) // eslint-disable-line react-hooks/exhaustive-deps
  const M = useSeriesMany(ids)
  if (ids.length < 2) return <Note tone="warn">Выберите минимум 2 актива (до 5) в параметрах.</Note>
  if (M.loading || !M.data) return <Panel><div className="py-8 text-center text-[13px] text-fg-3">Загрузка реальных цен: {ids.join(', ').toUpperCase()}…</div></Panel>
  const ok = ids.filter((i) => M.data![i]), missing = ids.filter((i) => !M.data![i])
  return (
    <>
      {missing.length > 0 && <Note tone="warn">Нет данных: {missing.map((i) => assetById(i)?.name ?? i).join(', ')} — исключены из сравнения.</Note>}
      {ok.length >= 2 ? <Body ids={ok} data={M.data as Record<string, Series>} p={p} /> : <Note tone="error">Для сравнения нужно минимум 2 актива с данными.</Note>}
    </>
  )
}

function Body({ ids, data, p }: { ids: string[]; data: Record<string, Series>; p: P }) {
  const lastDate = ids.map((i) => data[i].last).sort()[0] // общий конец — самая ранняя из последних дат
  const from = [shiftDate(lastDate, 0, 0, -p.years), ...ids.map((i) => data[i].t[0])].sort().pop()!
  // нормированные цены: объединение дат, пропуски (выходные у акций) заполняются последней ценой
  const norm = useMemo(() => {
    const dates = [...new Set(ids.flatMap((i) => data[i].t.filter((d) => d >= from && d <= lastDate)))].sort()
    const ptr: Record<string, number> = {}, base: Record<string, number> = {}, last: Record<string, number> = {}
    for (const i of ids) { ptr[i] = 0; const s = data[i]; let k = 0; while (k < s.t.length && s.t[k] < from) k++; ptr[i] = k; base[i] = s.c[Math.max(0, k - (s.t[k] === from ? 0 : 1))] ?? s.c[k] }
    const rows: Record<string, number | string>[] = []
    const step = Math.max(1, Math.floor(dates.length / 700))
    dates.forEach((d, n) => {
      for (const i of ids) { const s = data[i]; while (ptr[i] < s.t.length && s.t[ptr[i]] <= d) { last[i] = s.c[ptr[i]]; ptr[i]++ } }
      if (n % step === 0 || n === dates.length - 1) rows.push({ n, date: d, ...Object.fromEntries(ids.map((i) => [i, last[i] !== undefined ? (last[i] / base[i]) * 100 : NaN])) })
    })
    return rows
  }, [ids, data, from, lastDate])
  const metrics = useMemo(() => ids.map((i) => {
    const s = data[i], own = alignedReturns(s, null, from), m = riskMetrics(own.r, null, p.rf, periodsPerYear(s)), rs = rsiF(s.c, 14), pr = periodReturns(s)
    return { id: i, s, m, rsi: rs[rs.length - 1], pr }
  }), [ids, data, from, p.rf])
  const corr = useMemo(() => {
    // доходности по общим датам всех выбранных активов
    const common = ids.map((i) => new Set(data[i].t.filter((d) => d >= from)))
    const dates = [...common[0]].filter((d) => common.every((s) => s.has(d))).sort()
    const R = ids.map((i) => { const s = data[i], idx = new Map(s.t.map((d, k) => [d, k])); return dates.slice(1).map((d, k) => Math.log(s.c[idx.get(d)!] / s.c[idx.get(dates[k])!])) })
    const C = R.map((a) => R.map((b) => { const ma = mean(a), mb = mean(b); let c = 0; for (let k = 0; k < a.length; k++) c += (a[k] - ma) * (b[k] - mb); return c / (a.length - 1) / (std(a) * std(b)) }))
    return { C, n: dates.length - 1 }
  }, [ids, data, from])
  const name = (i: string) => assetById(i)?.ticker.split(' ')[0] ?? i
  const fmtP = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString('ru-RU', { maximumFractionDigits: 0 }) : v >= 10 ? v.toFixed(2) : v.toPrecision(4))
  const rows: { k: string; label: string; info: string; get: (x: (typeof metrics)[number]) => number; f: (v: number) => string; better?: 1 | -1 }[] = [
    { k: 'ret', label: 'Итого за период', info: 'total', get: (x) => x.m.total, f: (v) => pct(v, 1), better: 1 },
    { k: 'cagr', label: 'CAGR', info: 'cagr', get: (x) => x.m.cagr, f: (v) => pct(v, 1), better: 1 },
    { k: 'vol', label: 'Волатильность', info: 'vol', get: (x) => x.m.vol, f: (v) => pct(v, 1), better: -1 },
    { k: 'sharpe', label: 'Sharpe', info: 'sharpe', get: (x) => x.m.sharpe, f: (v) => fmt(v, 2), better: 1 },
    { k: 'sortino', label: 'Sortino', info: 'sortino', get: (x) => x.m.sortino, f: (v) => fmt(v, 2), better: 1 },
    { k: 'mdd', label: 'Max drawdown', info: 'mdd', get: (x) => x.m.mdd, f: (v) => pct(v, 1), better: 1 },
    { k: 'var', label: 'VaR 1д 95%', info: 'var', get: (x) => x.m.var95, f: (v) => pct(v, 2), better: -1 },
    { k: '1m', label: 'Доходность 1M', info: 'ret', get: (x) => x.pr['1M'], f: (v) => pct(v, 1), better: 1 },
    { k: '3m', label: 'Доходность 3M', info: 'ret', get: (x) => x.pr['3M'], f: (v) => pct(v, 1), better: 1 },
    { k: '1y', label: 'Доходность 1Y', info: 'ret', get: (x) => x.pr['1Y'], f: (v) => pct(v, 1), better: 1 },
    { k: 'rsi', label: 'RSI(14) сейчас', info: 'rsi', get: (x) => x.rsi, f: (v) => v.toFixed(0) },
  ]
  return (
    <>
      <Panel title={<span>Нормированные цены (=100 на {fmtDate(from)})<MetricInfo k="cmpNorm" /></span>} actions={<CsvButton rows={() => norm} />}>
        <LineChartBox data={norm} x="n" height={340} logY={p.logY} xFmt={(v) => fmtDate(String(norm.find((r) => Number(r.n) >= v)?.date ?? ''))} refY={[{ v: 100, label: '' }]}
          series={ids.map((i, k) => ({ key: i, name: name(i), color: seriesColor(k), width: 1.8 }))} />
        <div className="num mt-2 text-[10.5px] text-fg-3">Источники: {ids.map((i) => `${name(i)} — ${data[i].source.split(' (')[0]}, на ${fmtDate(data[i].last)}`).join(' · ')} · пропуски выходных у акций заполнены последней ценой.</div>
      </Panel>
      <Panel title={`Метрики · ${fmtDate(from)} — ${fmtDate(lastDate)}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12.5px]">
            <thead><tr className="text-[10px] uppercase tracking-[0.1em] text-fg-3"><th className="py-1 text-left font-medium">Метрика</th>{metrics.map((x, k) => <th key={x.id} className="px-2 text-right font-medium"><span style={{ color: seriesColor(k) }}>■</span> {name(x.id)}</th>)}</tr></thead>
            <tbody>
              <tr className="border-t border-line"><td className="py-1.5">Цена<MetricInfo k="price" /></td>{metrics.map((x) => <td key={x.id} className="num px-2 text-right">{fmtP(x.s.c[x.s.c.length - 1])}</td>)}</tr>
              {rows.map((r) => {
                const vals = metrics.map(r.get), fin = vals.filter(Number.isFinite)
                const best = r.better ? (r.better > 0 ? Math.max(...fin) : Math.min(...fin)) : NaN
                return (
                  <tr key={r.k} className="border-t border-line"><td className="py-1.5">{r.label}<MetricInfo k={r.info} /></td>
                    {vals.map((v, k) => <td key={k} className={'num px-2 text-right ' + (v === best && fin.length > 1 ? 'font-semibold text-accent' : '')}>{Number.isFinite(v) ? r.f(v) : 'нет данных'}</td>)}</tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <div className="mt-2 text-[10.5px] text-fg-3">Лучшее значение в строке выделено. Крипта торгуется 365 дней в году, акции ~252 — годовые метрики пересчитаны для каждого актива отдельно. rf = {pct(p.rf, 2)}.</div>
      </Panel>
      <Panel title={<span>Матрица корреляций дневных доходностей<MetricInfo k="cmpCorr" /></span>}>
        <div className="overflow-x-auto">
          <table className="mx-auto text-[12.5px]">
            <thead><tr><th />{ids.map((i) => <th key={i} className="num px-2 pb-1 text-center text-[11px] font-medium text-fg-2">{name(i)}</th>)}</tr></thead>
            <tbody>{ids.map((a, r) => (
              <tr key={a}><td className="num pr-3 text-right text-[11px] text-fg-2">{name(a)}</td>
                {ids.map((b, c) => { const v = corr.C[r][c]; return <td key={b} className="p-0.5"><div className="num flex h-12 w-16 items-center justify-center rounded-[3px] text-[13px] font-semibold text-black/80" style={{ background: cmapCss('rainbow', (v + 1) / 2, 0.85) }} title={`${name(a)} × ${name(b)}: ${v.toFixed(3)}`}>{v.toFixed(2)}</div></td> })}</tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mx-auto mt-3 flex max-w-[360px] items-center gap-2 text-[10.5px] text-fg-3"><span>−1</span><div className="h-2 flex-1 rounded-full" style={{ background: `linear-gradient(90deg, ${Array.from({ length: 11 }, (_, i) => cmapCss('rainbow', i / 10)).join(',')})` }} /><span>+1</span></div>
        <div className="mt-2 text-center text-[10.5px] text-fg-3">По {corr.n} общим торговым дням (у крипты и акций общие — только будни).</div>
      </Panel>
    </>
  )
}

const none = { value: 'none', label: '— не выбран —' }
const A = (key: (typeof KEYS)[number], n: number, def: string) => ({
  key, label: `Актив ${n}`, kind: 'select' as const, default: def, options: n <= 2 ? assetOptions() : [none, ...assetOptions()],
  details: D(`Актив №${n} для сравнения (из общего реестра, реальные цены Yahoo Finance / Binance).${n > 2 ? ' «Не выбран» — убрать из сравнения.' : ''}`, 'Не число.', 'Не число.', 'Сравнивайте похожие активы (NVDA vs AMD) или разные классы (акции vs золото vs BTC) — для диверсификации.', 'NVDA, AMD и AVGO — проверить, кто сильнее в полупроводниках.'),
})

export const model = defineModel<P>({
  id: 'compare',
  name: 'Сравнение активов',
  category: 'terminal',
  type: 'stochastic',
  View,
  order: 5,
  summary: 'От 2 до 5 активов из реестра на реальных данных: нормированные цены на одном графике, таблица метрик бок о бок (доходность, волатильность, Sharpe, Sortino, просадка, VaR, RSI) и матрица корреляций фактических дневных доходностей.',
  paramsSchema: [
    A('a1', 1, 'nvda'), A('a2', 2, 'aapl'), A('a3', 3, 'btc'), A('a4', 4, 'gold'), A('a5', 5, 'spy'),
    { key: 'years', label: 'Период, лет', kind: 'number', min: 1, max: 10, step: 1, default: 3,
      details: D('За сколько последних лет сравнивать. Если у какого-то актива история короче (например, PLTR с 2020), период начинается с его первой даты.', 'Длинные периоды включают больше кризисов — метрики устойчивее.', 'Видно недавнее поведение, но выводы шумнее.', '1–5 лет; 3 года — хороший баланс.', 'За 3 года в периоде окажутся и рост, и коррекции.', 'T = \\hl{Y}') },
    { key: 'logY', label: 'Логарифмическая шкала', kind: 'boolean', default: true,
      details: D('Отображать нормированные цены в логарифмическом масштабе.', 'Включено: одинаковые относительные движения (×2) выглядят одинаково на любом уровне — честно для больших ростов.', 'Выключено: обычная шкала, большие росты визуально доминируют.', 'Для периодов > 1 года и крипты — включать.', 'Рост 100 → 200 и 200 → 400 на лог-шкале — отрезки одной высоты.') },
    { key: 'rf', label: 'Безрисковая ставка', kind: 'number', min: 0, max: 0.08, step: 0.0025, default: 0.04,
      details: D('Доходность «без риска» (казначейские векселя США) — вычитается при расчёте Sharpe и Sortino.', 'Sharpe и Sortino всех активов снижаются.', 'Sharpe растут.', '0,03–0,05 в 2023–2026.', 'При rf = 4% актив с доходностью 4% имеет Sharpe 0.', '\\text{Sharpe} = \\frac{\\bar r - \\hl{r_f}}{\\sigma}') },
  ],
  presets: [
    { name: 'Мегакапы vs BTC/золото', params: { a1: 'nvda', a2: 'aapl', a3: 'btc', a4: 'gold', a5: 'spy', years: 3 } },
    { name: 'Полупроводники', params: { a1: 'nvda', a2: 'amd', a3: 'avgo', a4: 'qqq', a5: 'none', years: 5 } },
    { name: 'Крипта', params: { a1: 'btc', a2: 'eth', a3: 'sol', a4: 'xrp', a5: 'none', years: 3 } },
    { name: 'Защитные', params: { a1: 'ko', a2: 'mcd', a3: 'brk', a4: 'gold', a5: 'ust', years: 5 } },
  ],
  explanation: {
    what: 'Сравнение нескольких активов на одних и тех же реальных данных: все цены приводятся к 100 в начале периода, метрики считаются по фактическим дневным доходностям, корреляции — по общим торговым дням.',
    formulas: [
      { tex: '\\tilde P_t = 100\\cdot \\frac{P_t}{P_{t_0}}', caption: 'Нормированная цена' },
      { tex: '\\rho_{ij} = \\frac{\\operatorname{Cov}(r_i, r_j)}{\\sigma_i\\sigma_j}', caption: 'Корреляция доходностей' },
    ],
    watch: 'Сравните корреляцию BTC с NVDA и с золотом; посмотрите, насколько выше просадка и волатильность у крипты при сопоставимом Sharpe. Переключите период на 1 год — лидеры часто меняются.',
    applications: 'Выбор между похожими активами, проверка диверсификации портфеля, обзор сектора.',
  },
  preview(ctx, w, h, _c, fg) {
    const cols = ['#4f8cff', '#2bd49a', '#f5b301', fg]
    cols.forEach((c, k) => { ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.beginPath(); let y = h * 0.6; for (let x = 0; x <= w; x += 4) { y -= (0.15 + k * 0.08) + Math.sin(x * (0.05 + k * 0.02) + k) * 1.5; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y) } ctx.stroke() })
  },
})
