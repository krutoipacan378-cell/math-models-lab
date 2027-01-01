import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { Histogram, CanvasPlot } from '../../components/CanvasCharts'
import { Steps } from '../../components/Formula'
import { statistic, type Stat } from './bootstrap.compute'
import { mean, std, tInv } from '../../lib/stats'
import { fmt } from '../../lib/format'

type P = { data: string; stat: string; conf: number; iterations: number; seed: number }
const NAMES: Record<Stat, string> = { mean: 'среднее', median: 'медиана', sd: 'стандартное отклонение', trimmed: 'усечённое среднее (10%)' }

function View({ params: p }: ViewProps<P>) {
  const data = p.data.split(/[\s,;]+/).map((x) => parseFloat(x.replace(',', '.'))).filter(Number.isFinite)
  const stat = p.stat as Stat
  const sim = useSim('bootstrap', { data, stat, seed: p.seed, conf: p.conf }, p.iterations)
  const s = sim.snap
  const n = data.length
  const theta = n ? statistic(data, stat) : NaN
  const tq = n > 1 ? tInv(1 - (1 - p.conf) / 2, n - 1) : NaN
  const tci = n > 1 ? [mean(data) - (tq * std(data)) / Math.sqrt(n), mean(data) + (tq * std(data)) / Math.sqrt(n)] : [NaN, NaN]
  const lo = Math.min(...data), hi = Math.max(...data), padX = (hi - lo) * 0.05 || 1
  if (n < 3) return <Note tone="error">Введите хотя бы 3 числа в поле «Данные».</Note>
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => (s?.hist ?? []).map((b: any) => ({ from: b.x0, to: b.x1, count: b.count }))} />} /></Panel>
      <StatsCard items={[
        { label: `Выборочная ${NAMES[stat]}`, value: fmt(theta, 4), hint: `n = ${n}`, tone: 'accent' },
        { label: `Перцентильный ДИ ${Math.round(p.conf * 100)}%`, value: s ? `${fmt(s.lo, 4)} … ${fmt(s.hi, 4)}` : '—' },
        { label: 'Базовый ДИ', value: s ? `${fmt(s.basicLo, 4)} … ${fmt(s.basicHi, 4)}` : '—', hint: '2θ̂ − квантили' },
        { label: 'Bootstrap SE', value: s ? fmt(s.se, 4) : '—', hint: s ? `смещение ${fmt(s.bias, 3)}` : undefined },
        { label: 't-интервал (для среднего)', value: `${fmt(tci[0], 4)} … ${fmt(tci[1], 4)}`, hint: 'классика, требует ~нормальности' },
      ]} />
      <Panel title="Данные">
        <CanvasPlot view={{ x0: lo - padX, x1: hi + padX, y0: 0, y1: 1 }} height={90} deps={[p.data, s?.lo, s?.hi]}
          draw={(ctx, sc, pal) => {
            if (s) { ctx.fillStyle = pal.s[0]; ctx.globalAlpha = 0.15; ctx.fillRect(sc.sx(s.lo), sc.sy(1), sc.sx(s.hi) - sc.sx(s.lo), sc.sy(0) - sc.sy(1)); ctx.globalAlpha = 1 }
            data.forEach((x, i) => { ctx.fillStyle = pal.fg2; ctx.beginPath(); ctx.arc(sc.sx(x), sc.sy(0.25 + 0.5 * ((i * 0.618) % 1)), 3.5, 0, 7); ctx.fill() })
            ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(sc.sx(theta), sc.sy(0)); ctx.lineTo(sc.sx(theta), sc.sy(1)); ctx.stroke()
          }} />
        <div className="mt-1 text-[13px] text-fg-3">Точки — наблюдения (по вертикали разнесены для наглядности), вертикальная линия — {NAMES[stat]}, закрашенная полоса — bootstrap-ДИ.</div>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Panel title={`Bootstrap-распределение: ${NAMES[stat]}`}>
          <Histogram bins={s?.hist ?? []} height={280} refLines={s ? [{ v: s.lo, label: 'ДИ' }, { v: s.hi }, { v: theta, label: 'θ̂', color: 'var(--s2)' }] : []} shade={s ? (a, b) => b < s.lo || a > s.hi : undefined} />
        </Panel>
        <Panel title="Как это считается">
          <Steps steps={[
            { title: 'Исходная оценка', text: `По выборке из ${n} наблюдений считаем статистику: $\\hat\\theta = ${fmt(theta, 4)}$.` },
            { title: 'Повторные выборки с возвращением', text: `Генерируем ${p.iterations.toLocaleString('ru-RU')} псевдовыборок того же размера $n$, вытягивая наблюдения из данных **с возвращением** — часть точек повторится, часть выпадет.` },
            { title: 'Распределение статистики', text: 'Для каждой псевдовыборки считаем $\\hat\\theta^*_b$. Их разброс имитирует выборочную изменчивость.' },
            { title: 'Доверительный интервал', text: `Перцентильный: квантили $\\hat\\theta^*$ уровней ${fmt((1 - p.conf) / 2, 3)} и ${fmt(1 - (1 - p.conf) / 2, 3)}. Базовый отражает их вокруг $\\hat\\theta$.` },
          ]} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'bootstrap',
  name: 'Bootstrap: доверительный интервал',
  category: 'stats',
  type: 'stochastic',
  View,
  order: 2,
  summary: 'Вставьте свои данные — получите доверительный интервал для среднего, медианы или SD без предположений о распределении.',
  paramsSchema: [
    { key: 'data', label: 'Данные (числа через пробел/запятую)', kind: 'text', multiline: true, default: '12.1 9.8 15.3 11.2 30.5 10.4 13.7 9.1 14.8 12.6 11.9 45.2 10.8 13.3 12.0 9.5 16.1 11.4' },
    { key: 'stat', label: 'Статистика', kind: 'select', default: 'median', options: [{ value: 'mean', label: 'Среднее' }, { value: 'median', label: 'Медиана' }, { value: 'trimmed', label: 'Усечённое среднее' }, { value: 'sd', label: 'Стандартное отклонение' }] },
    { key: 'conf', label: 'Уровень доверия', kind: 'number', min: 0.5, max: 0.999, step: 0.005, default: 0.95 },
    { key: 'iterations', label: 'B — число псевдовыборок', kind: 'number', min: 1000, max: 100000, default: 10000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 15, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Время ответа (выбросы)', params: { data: '12.1 9.8 15.3 11.2 30.5 10.4 13.7 9.1 14.8 12.6 11.9 45.2 10.8 13.3 12.0 9.5 16.1 11.4', stat: 'median' }, note: 'Медиана устойчива к выбросам 30.5 и 45.2' },
    { name: 'Те же данные, среднее', params: { data: '12.1 9.8 15.3 11.2 30.5 10.4 13.7 9.1 14.8 12.6 11.9 45.2 10.8 13.3 12.0 9.5 16.1 11.4', stat: 'mean' }, note: 'Распределение среднего скошено из-за выбросов' },
    { name: 'Рост (симметрично)', params: { data: '172 168 181 175 169 177 183 165 174 171 179 176 170 173 178 167 180 174', stat: 'mean' }, note: 'Bootstrap и t-интервал почти совпадают' },
  ],
  explanation: {
    what: 'Bootstrap (Эфрон, 1979): у нас одна выборка, но мы хотим знать, как сильно оценка менялась бы от выборки к выборке. Идея — использовать сами данные как модель генеральной совокупности и много раз вытягивать из них новые выборки с возвращением.\n\nМетод работает для любой статистики (медиана, квантили, корреляция), где формул для стандартной ошибки нет или они требуют сильных предположений.',
    formulas: [
      { tex: 'X^*_b = (x_{i_1}, \\ldots, x_{i_n}),\\quad i_k \\sim U\\{1..n\\}', caption: 'Выборка с возвращением' },
      { tex: '\\widehat{\\mathrm{SE}} = \\operatorname{sd}\\big(\\hat\\theta^*_1, \\ldots, \\hat\\theta^*_B\\big)' },
      { tex: 'CI_{\\text{perc}} = \\big[\\hat\\theta^*_{(\\alpha/2)},\\; \\hat\\theta^*_{(1-\\alpha/2)}\\big],\\quad CI_{\\text{basic}} = \\big[2\\hat\\theta - \\hat\\theta^*_{(1-\\alpha/2)},\\; 2\\hat\\theta - \\hat\\theta^*_{(\\alpha/2)}\\big]' },
    ],
    watch: 'Для медианы bootstrap-распределение «зубчатое» — медиана принимает лишь значения из данных. Для среднего с выбросами гистограмма скошена вправо, и перцентильный интервал асимметричен — t-интервал этого не видит. При симметричных данных все три интервала близки.',
    applications: 'A/B-тесты с метриками вроде медианы чека или конверсии, ML (оценка неопределённости метрик, bagging и случайный лес), эконометрика, биостатистика при малых выборках, оценка устойчивости любых сложных статистик.',
  },
  preview(ctx, w, h, color, fg) {
    for (let i = 0; i < 30; i++) { const z = -2.5 + (i / 30) * 5, d = Math.exp(-((z - 0.3) ** 2) / 1.4) * (1 + 0.3 * Math.sin(i * 1.7)); ctx.fillStyle = i > 5 && i < 24 ? color : fg; ctx.globalAlpha = 0.85; ctx.fillRect((i / 30) * w + 1, h - 6 - d * (h - 20), w / 30 - 2, d * (h - 20)) }
    ctx.globalAlpha = 1
  },
})
