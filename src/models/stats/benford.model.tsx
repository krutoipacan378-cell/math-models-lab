import { useMemo, useState } from 'react'
import { defineModel, type ViewProps } from '../types'
import { assetById, REGISTRY } from '../../lib/assets'
import { fmtDate, useSeriesMany, type Series } from '../../lib/marketData'
import { histogram } from '../../lib/stats'
import { Histogram, Marks } from '../../components/CanvasCharts'
import { Button, CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { assetOptions } from '../terminal/backtest.model'
import { Wait } from '../terminal/parts'
import { fmt, int, pct } from '../../lib/format'
import { benford, fake, GRADE, type Ben } from './benfordCalc'

type P = { asset: string; metric: string; pos: string; fake: number }
const IDS = REGISTRY.map((a) => a.id), SIZE: Record<string, number> = { 'GC=F': 100, 'SI=F': 5000 }
/** Объём как в источнике или оборот в долларах. У монет объём уже в долларах, у фьючерсов нужен размер контракта. */
const values = (s: Series, metric: string) => (metric === 'usd' && assetById(s.id)?.group !== 'crypto' ? s.v.map((v, i) => v * s.c[i] * (SIZE[s.symbol] ?? 1)) : s.v)

function Digits({ b, pos }: { b: Ben; pos: 1 | 2 }) {
  const [on, setOn] = useState<number | null>(null), top = Math.max(...b.share, ...b.law) * 1.12, d0 = pos === 1 ? 1 : 0
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <Marks items={[{ label: 'в данных', color: 'var(--market)', kind: 'bar' }, { label: 'закон Бенфорда', color: 'var(--accent)' }]} />
        <p className="num mb-2 min-h-[21px] text-[14px] text-fg-2" aria-live="polite">{on !== null && <>Цифра {on + d0}: {int(b.count[on])} раз, {pct(b.share[on], 1)}. По закону {pct(b.law[on], 1)}</>}</p>
      </div>
      <div className="bf" style={{ gridTemplateColumns: `repeat(${b.law.length}, minmax(0, 1fr))` }} onMouseLeave={() => setOn(null)}>
        {b.share.map((s, i) => <div key={i} className="bf-c" onMouseEnter={() => setOn(i)} onClick={() => setOn(i)} title={`Цифра ${i + d0}: ${pct(s, 1)}, по закону ${pct(b.law[i], 1)}`}>
          <div className="bf-p"><i style={{ height: (s / top) * 100 + '%' }} /><u style={{ bottom: (b.law[i] / top) * 100 + '%' }} /></div><b className="num">{i + d0}</b></div>)}
      </div>
    </div>
  )
}

function View({ params: p }: ViewProps<P>) {
  const [table, setTable] = useState(false), all = p.asset === 'all', pos = p.pos === '2' ? 2 : 1
  const ids = useMemo(() => (all || table ? IDS : [p.asset]), [all, table, p.asset]), M = useSeriesMany(ids)
  const x = useMemo(() => { const d = M.data; if (!d) return null; const s = (all ? IDS : [p.asset]).flatMap((i) => (d[i] ? [d[i]!] : [])); return s.length ? { s, v: s.flatMap((q) => values(q, p.metric)).filter((v) => v > 0) } : null }, [M.data, all, p.asset, p.metric])
  const b = useMemo(() => (x ? benford(fake(x.v, p.fake), pos) : null), [x, p.fake, pos])
  const hist = useMemo(() => (x ? histogram(fake(x.v, p.fake).map(Math.log10), 44) : []), [x, p.fake])
  const rows = useMemo(() => (table && M.data ? IDS.flatMap((id) => { const s = M.data![id], r = s && benford(values(s, p.metric), pos); return r ? [{ id, r }] : [] }).sort((a, c) => a.r.mad - c.r.mad) : []), [table, M.data, p.metric, pos])
  if (!b && M.loading) return <Wait>Загрузка реальных объёмов торгов</Wait>
  if (!x || !b) return <Note tone="error">Нет данных: у актива нет объёмов торгов или меньше 100 дней истории.</Note>
  const name = all ? `Все активы, ${x.s.length}` : assetById(p.asset)!.name, from = x.s.map((s) => s.t[0]).sort()[0], to = x.s.map((s) => s.last).sort().pop()!
  return (
    <div className="tm">
      {p.fake > 0 && <Note tone="warn">{pct(p.fake, 0)} чисел заменены выдуманными: порядок величины тот же, но первая цифра равновероятна. Это опыт, а не данные рынка.</Note>}
      <StatsCard items={[
        { label: 'Средняя ошибка долей', value: pct(b.mad, 2), hint: GRADE[b.grade], tone: b.grade < 2 ? 'good' : b.grade === 3 ? 'bad' : undefined },
        { label: 'χ²', value: fmt(b.chi2, 1), hint: `степеней свободы ${b.df}` },
        { label: 'p-значение', value: b.p < 0.0001 ? '< 0.0001' : fmt(b.p, 4), hint: 'если бы дни были независимы' },
        { label: 'Размах', value: b.span < 4 ? '×' + int(10 ** b.span) : <>10<sup>{b.span.toFixed(1)}</sup></>, hint: 'раз, без 1 % крайних с каждой стороны' },
        { label: 'Чисел', value: int(b.n), hint: 'дневных объёмов' },
      ]} />
      <Panel title={`${name}: ${pos === 1 ? 'первая' : 'вторая'} цифра`} actions={<CsvButton rows={() => b.share.map((s, i) => ({ digit: i + (pos === 1 ? 1 : 0), count: b.count[i], share: s, benford: b.law[i] }))} />}>
        <Digits b={b} pos={pos} />
        <p className="mt-4 max-w-[80ch] text-[14.5px] leading-relaxed text-fg-2">{b.grade < 2 ? `Цифры распределены почти по закону: в среднем доля отличается на ${pct(b.mad, 2)}.` : b.span < 1.5 ? 'Закон не выполняется, и это нормально: объёмы держатся в узком диапазоне, поэтому часть первых цифр почти не встречается. Это не признак подделки.' : 'Отклонение заметное. Само по себе это не признак подделки: закон точен, когда числа охватывают много порядков.'}</p>
      </Panel>
      <Panel title="Десятичный логарифм объёма"><Histogram bins={hist} height={230} color="var(--market)" density={false} xLabel={p.metric === 'usd' ? 'log₁₀ оборота в долларах' : 'log₁₀ объёма'} /></Panel>
      <Panel title="Сравнить все активы" actions={!table && <Button onClick={() => setTable(true)}>Посчитать</Button>}>
        {!table ? <p className="text-[14.5px] text-fg-2">Посчитает все {IDS.length} активов с теми же настройками, без выдуманных чисел.</p> : rows.length < 2 ? <Wait>Загрузка объёмов</Wait> : (
          <div className="tm-scroll"><table className="tt">
            <thead><tr><th>Актив</th><th className="r">Дней</th><th className="r">Размах</th><th className="r">Ошибка долей</th><th>Вывод</th></tr></thead>
            <tbody>{rows.map(({ id, r }) => <tr key={id} className={id === p.asset ? 'is-on' : undefined}><td>{assetById(id)!.name}</td><td className="r">{int(r.n)}</td><td className="r">×{int(10 ** r.span)}</td><td className="r">{pct(r.mad, 2)}</td><td>{GRADE[r.grade]}</td></tr>)}</tbody>
          </table></div>)}
      </Panel>
      <p className="tm-src">Источники: {[...new Set(x.s.map((s) => s.source.split(' (')[0]))].join(', ')}, {fmtDate(from)} – {fmtDate(to).replace(/\.$/, '')}. {p.metric === 'usd' ? 'Оборот приблизительный: объём умножен на цену закрытия с поправкой на дивиденды.' : 'У монет объём в долларах, у акций в штуках, у металлов в контрактах.'}</p>
    </div>
  )
}

export const model = defineModel<P>({
  id: 'benford', name: 'Закон Бенфорда', category: 'stats', type: 'analytic', View, order: 6,
  summary: 'В настоящих данных числа чаще начинаются с единицы, чем с девятки. Проверка на реальных объёмах торгов: где закон работает, а где нет и почему.',
  paramsSchema: [
    { key: 'asset', label: 'Актив', kind: 'select', default: 'all', options: [{ value: 'all', label: 'Все активы вместе' }, ...assetOptions()] },
    { key: 'metric', label: 'Что проверяем', kind: 'select', default: 'vol', options: [{ value: 'vol', label: 'Объём как в источнике' }, { value: 'usd', label: 'Оборот в долларах' }] },
    { key: 'pos', label: 'Цифра', kind: 'select', default: '1', options: [{ value: '1', label: 'Первая' }, { value: '2', label: 'Вторая' }] },
    { key: 'fake', label: 'Доля выдуманных чисел', kind: 'number', min: 0, max: 1, step: 0.05, default: 0 },
  ],
  presets: [
    { name: 'Все активы', params: {}, note: 'Много порядков величины: закон должен быть виден' },
    { name: 'Один Bitcoin', params: { asset: 'btc' }, note: 'Объём одной монеты за 10 лет' },
    { name: 'Одна Coca-Cola', params: { asset: 'ko' }, note: 'Узкий диапазон, закон ломается' },
    { name: 'Половина выдумана', params: { fake: 0.5 }, note: 'Как подделка сдвигает первую цифру' },
  ],
  explanation: {
    what: 'Если числа охватывают много порядков величины, их логарифмы размазаны почти равномерно. Тогда с единицы начинается около 30 % чисел, а с девятки меньше 5 %. Аудиторы ищут так подозрительные отчёты.',
    formulas: [
      { tex: 'P(d) = \\log_{10}\\!\\left(1 + \\frac{1}{d}\\right),\\quad d = 1,\\dots,9', caption: 'доля чисел с первой цифрой d' },
      { tex: 'P_2(d) = \\sum_{k=1}^{9} \\log_{10}\\!\\left(1 + \\frac{1}{10k + d}\\right)', caption: 'доля чисел со второй цифрой d' },
      { tex: '\\mathrm{MAD} = \\frac{1}{K}\\sum_d \\left|\\hat p_d - P(d)\\right|', caption: 'средняя ошибка долей, K: число цифр' },
    ],
    watch: 'Насколько столбики совпадают с голубыми отметками и какой размах у данных. Объёмы соседних дней похожи, поэтому p-значение строже, чем нужно: смотрите прежде всего на среднюю ошибку.',
    applications: 'Поиск накрученных объёмов на биржах, проверка отчётности и расходов. Отклонение означает «посмотреть внимательнее», а не «обман».',
  },
  preview(ctx, w, h, color, fg) {
    const L = Array.from({ length: 9 }, (_, i) => Math.log10(1 + 1 / (i + 1))), b = (w * 0.88) / 9
    L.forEach((v, i) => { const x = w * 0.06 + i * b, y = h * 0.9 - (v / 0.32) * h * 0.75; ctx.globalAlpha = 0.75; ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x + 3, y, b - 6, h * 0.9 - y, [4, 4, 0, 0]); ctx.fill() })
    ctx.globalAlpha = 1; ctx.strokeStyle = fg; ctx.lineWidth = 1.5; ctx.beginPath(); L.forEach((v, i) => ctx.lineTo(w * 0.06 + (i + 0.5) * b, h * 0.9 - (v / 0.32) * h * 0.75 - 6)); ctx.stroke()
  },
})
