import { useMemo } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Panel, StatsCard } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { STRATS, playMatch } from './ipd.compute'
import { makeRng } from '../../lib/rng'
import { fmt, pct } from '../../lib/format'

type P = { rounds: number; noise: number; T: number; R: number; Pp: number; S: number; iterations: number; seed: number; demoA: string; demoB: string } & Record<string, any>

function View({ params: p }: ViewProps<P>) {
  const active = STRATS.filter((s) => p['use_' + s.id] !== false)
  const ids = active.map((s) => s.id)
  const pay = { T: p.T, R: p.R, P: p.Pp, S: p.S }
  const sim = useSim('ipd', { ids, rounds: p.rounds, noise: p.noise, seed: p.seed, ...pay }, p.iterations)
  const s = sim.snap
  const totals = s ? s.mat.map((r: number[]) => r.reduce((a, b) => a + b, 0) / r.length) : null
  const order = totals ? totals.map((t: number, i: number) => [t, i]).sort((a: number[], b: number[]) => b[0] - a[0]) : []
  // экологическая динамика (Аксельрод): доли растут пропорционально среднему выигрышу
  const eco = useMemo(() => {
    if (!s) return []
    const n = ids.length
    let x = new Array(n).fill(1 / n)
    const rows: any[] = []
    for (let g = 0; g <= 60; g++) {
      rows.push({ g, ...Object.fromEntries(x.map((v, i) => ['x' + i, v])) })
      const fit = x.map((_, i) => x.reduce((acc, xj, j) => acc + xj * s.mat[i][j], 0))
      const avg = fit.reduce((acc, f, i) => acc + f * x[i], 0)
      x = x.map((v, i) => (v * fit[i]) / avg)
    }
    return rows
  }, [s, ids.length])
  const demo = useMemo(() => playMatch(p.demoA, p.demoB, 40, p.noise, makeRng(p.seed), pay), [p.demoA, p.demoB, p.noise, p.seed, p.T, p.R, p.Pp, p.S])
  const name = (id: string) => STRATS.find((x) => x.id === id)?.name ?? id
  const maxV = Math.max(p.T, p.R, p.Pp, p.S), minV = Math.min(p.T, p.R, p.Pp, p.S)
  const heat = (v: number) => `color-mix(in oklab, var(--s1) ${Math.round(((v - minV) / (maxV - minV || 1)) * 85)}%, var(--surface-2))`
  return (
    <>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => order.map(([t, i]: number[], k: number) => ({ rank: k + 1, strategy: active[i].name, avg_payoff_per_round: t }))} />} /></Panel>
      <StatsCard items={[
        { label: 'Победитель', value: order.length ? active[order[0][1]].name : '—', hint: order.length ? `${fmt(order[0][0], 3)} очка за раунд` : undefined, tone: 'accent' },
        { label: 'Турниров сыграно', value: s ? s.k.toLocaleString('ru-RU') : '—' },
        { label: 'Шум', value: pct(p.noise, 1), hint: 'вероятность ошибки хода' },
        { label: 'Взаимное C / взаимное D', value: `${p.R} / ${p.Pp}`, hint: `T = ${p.T}, S = ${p.S}` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <Panel title="Таблица очков (средний выигрыш за раунд)">
          <table className="w-full text-[12.5px]">
            <tbody>
              {(order.length ? order : active.map((_, i) => [NaN, i])).map(([t, i]: number[], k: number) => (
                <tr key={i} className="border-t border-line first:border-0">
                  <td className="num w-6 py-1.5 text-fg-3">{k + 1}</td>
                  <td className="py-1.5" title={active[i].desc}><span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: `var(--s${(STRATS.indexOf(active[i]) % 8) + 1})` }} />{active[i].name}</td>
                  <td className="w-[40%]"><div className="h-2 rounded-r-sm bg-accent" style={{ width: Number.isFinite(t) ? ((t - minV) / (maxV - minV)) * 100 + '%' : 0 }} /></td>
                  <td className="num w-16 text-right">{fmt(t, 3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
        <Panel title="Кто против кого: выигрыш строки против столбца">
          <div className="overflow-x-auto">
            <table className="num border-separate border-spacing-[2px] text-[11px]">
              <thead><tr><th />{active.map((a) => <th key={a.id} className="px-1 pb-1 text-center text-[10px] font-normal text-fg-3" title={a.name}>{({ tft: 'TFT', alld: 'AllD', allc: 'AllC', random: 'Rnd', grim: 'Grim', pavlov: 'WSLS', tf2t: 'TF2T', gtft: 'GTFT' } as Record<string, string>)[a.id] ?? a.id}</th>)}</tr></thead>
              <tbody>{active.map((a, i) => (
                <tr key={a.id}><th className="whitespace-nowrap pr-2 text-right font-sans font-normal text-fg-2">{a.name}</th>
                  {active.map((b, j) => <td key={b.id} className="h-7 min-w-[3.25rem] rounded-sm px-1.5 text-center text-fg" style={{ background: s ? heat(s.mat[i][j]) : 'var(--surface-2)' }} title={s ? `${a.name} vs ${b.name}: ${fmt(s.mat[i][j], 3)}, сотрудничество ${pct(s.coop[i][j], 0)}` : ''}>{s ? fmt(s.mat[i][j], 2) : ''}</td>)}</tr>
              ))}</tbody>
            </table>
          </div>
        </Panel>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Экологическая эволюция (Аксельрод): доли стратегий">
          <LineChartBox data={eco} x="g" height={260} xLabel="поколение" yDomain={[0, 1]} series={active.map((a, i) => ({ key: 'x' + i, name: a.name, color: `var(--s${(STRATS.indexOf(a) % 8) + 1})` }))} />
        </Panel>
        <Panel title={`Пример матча: ${name(p.demoA)} vs ${name(p.demoB)} (40 раундов)`}>
          {[demo.movesI, demo.movesJ].map((mv, r) => (
            <div key={r} className="mb-2">
              <div className="mb-1 text-[11px] text-fg-3">{r ? name(p.demoB) : name(p.demoA)}</div>
              <div className="flex flex-wrap gap-0.5">{mv.map((m, i) => <span key={i} className="num flex h-5 w-5 items-center justify-center rounded-sm text-[10px]" style={{ background: m ? 'var(--s3)' : 'var(--s8)', color: '#fff' }}>{m ? 'C' : 'D'}</span>)}</div>
            </div>
          ))}
          <div className="text-[11px] text-fg-3">Выигрыш за раунд: {fmt(demo.a, 3)} vs {fmt(demo.b, 3)}. Зелёный — сотрудничество, красный — предательство.</div>
        </Panel>
      </div>
    </>
  )
}

const opts = STRATS.map((s) => ({ value: s.id, label: s.name }))
export const model = defineModel<P>({
  id: 'ipd-tournament',
  name: 'Повторяющаяся дилемма заключённого',
  category: 'games',
  type: 'stochastic',
  View,
  order: 2,
  summary: 'Турнир Аксельрода: Tit-for-Tat, Always Defect, Grim Trigger, Pavlov и другие играют друг с другом с шумом. Кто наберёт больше очков?',
  paramsSchema: [
    { key: 'rounds', label: 'Раундов в матче', kind: 'number', min: 5, max: 1000, step: 5, integer: true, default: 200 },
    { key: 'noise', label: 'Шум (вероятность ошибки)', kind: 'number', min: 0, max: 0.3, step: 0.005, default: 0.02 },
    { key: 'T', label: 'T — соблазн предать', kind: 'number', min: 0, max: 10, step: 0.1, default: 5 },
    { key: 'R', label: 'R — награда за сотрудничество', kind: 'number', min: 0, max: 10, step: 0.1, default: 3 },
    { key: 'Pp', label: 'P — наказание за взаимное D', kind: 'number', min: 0, max: 10, step: 0.1, default: 1 },
    { key: 'S', label: 'S — выигрыш простака', kind: 'number', min: -5, max: 10, step: 0.1, default: 0 },
    ...STRATS.map((s) => ({ key: 'use_' + s.id, label: 'Участвует: ' + s.name, kind: 'boolean' as const, default: !['tf2t', 'gtft'].includes(s.id), hint: undefined })),
    { key: 'demoA', label: 'Пример матча: игрок 1', kind: 'select', options: opts, default: 'tft' },
    { key: 'demoB', label: 'Пример матча: игрок 2', kind: 'select', options: opts, default: 'pavlov' },
    { key: 'iterations', label: 'Турниров', kind: 'number', min: 10, max: 10000, default: 200, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 1984, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Без шума', params: { noise: 0, rounds: 200 }, note: 'TFT и Grim в лидерах — «хорошие» стратегии' },
    { name: 'Шум 5%', params: { noise: 0.05, rounds: 200 }, note: 'Ошибки рушат Grim и TFT (цепочки мести); Pavlov восстанавливает сотрудничество' },
    { name: 'Все 8 стратегий', params: { noise: 0.03, use_tf2t: true, use_gtft: true }, note: 'Прощающие стратегии выигрывают при шуме' },
  ],
  explanation: {
    what: 'В однократной дилемме предательство доминирует. Но если игра повторяется, появляется «тень будущего»: можно наказывать за предательство и поощрять сотрудничество. Роберт Аксельрод (1980) провёл турниры программ — победила простейшая Tit-for-Tat: добрая (не предаёт первой), мстительная, прощающая и понятная.\n\nШум (ошибки исполнения) меняет картину: одна ошибка между двумя TFT запускает бесконечное эхо мести, а Grim Trigger навсегда переходит к предательству. Pavlov (выиграл — повторяй, проиграл — меняй) умеет восстанавливать сотрудничество.',
    formulas: [
      { tex: 'T > R > P > S,\\qquad 2R > T + S', caption: 'Условия дилеммы заключённого' },
      { tex: '\\bar u_i = \\frac{1}{|\\mathcal S|}\\sum_{j\\in\\mathcal S}\\frac1{N}\\sum_{t=1}^N u(a^i_t, a^j_t)' },
      { tex: 'x_i^{(g+1)} = x_i^{(g)}\\,\\frac{f_i}{\\bar f},\\quad f_i = \\sum_j x_j\\,u_{ij}', caption: 'Экологическая динамика долей' },
    ],
    watch: 'В таблице «кто против кого» видно, что Always Defect выигрывает у каждого лично (или играет вничью), но проигрывает турнир: против других «злых» стратегий он получает лишь P. В экологической эволюции эксплуататоры сначала растут за счёт Always Cooperate, а потом вымирают, когда добыча кончается. Включите шум и сравните TFT и Pavlov.',
    applications: 'Эволюция кооперации в биологии, ценовые сговоры и картели, международные отношения и гонка вооружений, репутационные системы маркетплейсов, протоколы в P2P-сетях (BitTorrent использует вариант TFT).',
  },
  preview(ctx, w, h, color, fg) {
    let a = 2; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    for (let row = 0; row < 2; row++) for (let i = 0; i < 16; i++) { const c = r() > 0.25; ctx.fillStyle = c ? color : fg; ctx.globalAlpha = c ? 0.9 : 0.6; ctx.fillRect(14 + i * ((w - 28) / 16), h / 2 - 22 + row * 26, (w - 28) / 16 - 3, 18) }
    ctx.globalAlpha = 1
  },
})
