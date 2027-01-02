import { FONT } from '../../lib/font'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { fmt, pct } from '../../lib/format'
import { propCI } from '../../lib/stats'

type P = { doors: number; opened: number; iterations: number; seed: number }

export const exactMonty = (n: number, k: number) => ({ stay: 1 / n, sw: (n - 1) / (n * (n - k - 1)) })

function Doors({ last, doors }: { last: any; doors: number }) {
  if (!last) return <div className="grid min-h-[150px] place-items-center rounded-xl bg-surface-2 px-4 text-center text-[14px] text-fg-3">Здесь появится последняя сыгранная партия</div>
  return (
    <div className="flex min-h-[150px] flex-wrap items-center justify-center gap-3 rounded-xl bg-surface-2 px-3 py-4">
      {Array.from({ length: doors }, (_, d) => {
        const open = last.opened.includes(d)
        const isCar = d === last.car
        const border = d === last.pick ? 'var(--s1)' : d === last.switchTo ? 'var(--s2)' : 'var(--line)', big = doors <= 4
        return (
          <div key={d} className={'flex flex-col items-center ' + (big ? 'w-[68px]' : 'w-12')}>
            <div className={'flex w-full items-center justify-center rounded-t-[14px] rounded-b-md border-2 ' + (big ? 'h-[92px]' : 'h-16')} style={{ borderColor: border, borderStyle: d === last.switchTo && d !== last.pick ? 'dashed' : 'solid', background: open ? 'transparent' : isCar ? 'var(--good-soft)' : 'var(--surface)' }}>
              {open ? <span className="text-[14px] text-fg-3">коза</span> : isCar ? <span className="text-[14px] font-semibold text-good">авто</span> : <span className="num text-[15px] text-fg-2">{d + 1}</span>}
            </div>
            <div className="mt-1.5 h-5 text-[13px] text-fg-2">{d === last.pick ? 'выбор' : d === last.switchTo ? 'смена' : open ? 'открыта' : ''}</div>
          </div>
        )
      })}
    </div>
  )
}

function View({ params: p }: ViewProps<P>) {
  const opened = Math.min(p.opened, p.doors - 2)
  const sim = useSim('montyhall', { doors: p.doors, opened, seed: p.seed }, p.iterations)
  const s = sim.snap
  const ex = exactMonty(p.doors, opened)
  const data = (s?.histS ?? []).map((h: any, i: number) => ({ n: h.n, stay: h.est, sw: s.histW[i]?.est }))
  const cS = s ? propCI(s.stay, s.n) : null, cW = s ? propCI(s.sw, s.n) : null
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => data.map((d: any) => ({ n: d.n, p_stay: d.stay, p_switch: d.sw, exact_stay: ex.stay, exact_switch: ex.sw }))} />} /></Panel>
      <StatsCard items={[
        { label: 'P(выигрыш) — менять', value: cW ? pct(cW.p) : '—', hint: cW ? `ДИ ${pct(cW.lo)} … ${pct(cW.hi)}` : undefined, tone: 'accent' },
        { label: 'Точно — менять', value: pct(ex.sw), hint: fmt(ex.sw, 5) },
        { label: 'P(выигрыш) — не менять', value: cS ? pct(cS.p) : '—', hint: cS ? `ДИ ${pct(cS.lo)} … ${pct(cS.hi)}` : undefined },
        { label: 'Точно — не менять', value: pct(ex.stay), hint: fmt(ex.stay, 5) },
        { label: 'Выигрыш от смены', value: cW && cS ? `×${fmt(cW.p / Math.max(cS.p, 1e-9), 3)}` : '—', hint: `точно ×${fmt(ex.sw / ex.stay, 3)}` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <Panel title="Последняя партия">
          <Doors last={s?.last} doors={p.doors} />
          <div className="cap">Сплошная рамка — первоначальный выбор, пунктирная — дверь при смене. Ведущий знает, где машина, и открывает {opened} {opened === 1 ? 'пустую дверь' : 'пустые двери'}.</div>
        </Panel>
        <Panel title="Сходимость частоты выигрыша">
          <LineChartBox data={data} x="n" logX height={260} xLabel="число игр (лог.)" yDomain={[0, 1]}
            series={[{ key: 'sw', name: 'менять' }, { key: 'stay', name: 'не менять' }]}
            refY={[{ v: ex.sw, label: 'точно: ' + fmt(ex.sw, 4), color: 'var(--s1)' }, { v: ex.stay, label: 'точно: ' + fmt(ex.stay, 4), color: 'var(--s2)' }]} />
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'monty-hall',
  name: 'Парадокс Монти Холла',
  category: 'montecarlo',
  type: 'stochastic',
  View,
  order: 3,
  summary: 'Три двери, за одной — машина. Ведущий открывает пустую. Менять выбор или нет? Симуляция против интуиции.',
  paramsSchema: [
    { key: 'doors', label: 'Число дверей', kind: 'number', min: 3, max: 10, step: 1, integer: true, default: 3 },
    { key: 'opened', label: 'Ведущий открывает дверей', kind: 'number', min: 1, max: 8, step: 1, integer: true, default: 1, hint: 'Не больше (двери − 2)' },
    { key: 'iterations', label: 'Игр', kind: 'number', min: 1000, max: 1000000, default: 100000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 7, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Классика', params: { doors: 3, opened: 1 }, note: 'Менять: 2/3, не менять: 1/3' },
    { name: '10 дверей, открыть 8', params: { doors: 10, opened: 8 }, note: 'Интуиция проясняется: смена даёт 9/10' },
    { name: '10 дверей, открыть 1', params: { doors: 10, opened: 1 }, note: 'Менять всё ещё выгоднее: 9/80 > 1/10' },
  ],
  exactAnswer: (p) => exactMonty(p.doors, Math.min(p.opened, p.doors - 2)).sw,
  explanation: {
    what: 'Игрок выбирает одну из $n$ дверей. Ведущий, зная, где приз, открывает $k$ пустых дверей из оставшихся и предлагает сменить выбор на одну из закрытых. Ключ: ведущий **никогда** не открывает машину, поэтому его действие несёт информацию.\n\nПервоначальный выбор верен с вероятностью $1/n$ и это не меняется. Остальные $(n-1)/n$ «перетекают» на оставшиеся закрытые двери.',
    formulas: [
      { tex: 'P(\\text{не менять}) = \\frac1n' },
      { tex: 'P(\\text{менять}) = \\frac{n-1}{n}\\cdot\\frac{1}{n-k-1}', caption: 'k — сколько дверей открывает ведущий' },
      { tex: 'n=3,\\;k=1:\\quad P(\\text{менять}) = \\tfrac23' },
    ],
    watch: 'Обе кривые быстро сходятся к своим точным значениям (пунктир). Для классики отношение выигрышей — ровно ×2. В пресете «10 дверей, открыть 8» становится очевидно, почему менять выгодно: ведущий по сути показывает, где машина.',
    applications: 'Условная вероятность и формула Байеса: медицинские тесты, A/B-тесты с «подглядыванием», задачи принятия решений при асимметричной информации, проверка интуиции симуляцией.',
  },
  preview(ctx, w, h, color, fg) {
    const dw = 34, gap = 14, x0 = w / 2 - (3 * dw + 2 * gap) / 2
    for (let i = 0; i < 3; i++) { ctx.strokeStyle = i === 0 ? color : fg; ctx.lineWidth = 2; ctx.strokeRect(x0 + i * (dw + gap), h / 2 - 28, dw, 52) }
    ctx.fillStyle = color; ctx.font = '13px ' + FONT; ctx.textAlign = 'center'; ctx.fillText('2/3', x0 + 2 * (dw + gap) + dw / 2, h / 2 + 3)
    ctx.fillStyle = fg; ctx.fillText('1/3', x0 + dw / 2, h / 2 + 3); ctx.fillText('коза', x0 + dw + gap + dw / 2, h / 2 + 3)
  },
})
