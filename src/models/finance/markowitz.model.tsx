import { FONT } from '../../lib/font'
import { useMemo, useRef } from 'react'
import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { Button, CsvButton, Note, Panel, StatsCard, inputCls } from '../../components/ui'
import { CanvasPlot } from '../../components/CanvasCharts'
import { haloText } from '../../hooks/useCanvas'
import { covOf, frontierUnconstrained, maxSharpeLongOnly, minVarLongOnly, parseAssets, parseCorr, portStats, type Asset } from './markowitz.compute'
import { cholesky } from '../../lib/linalg'
import { linspace } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = { assets: string; corr: string; rf: number; shorts: boolean; iterations: number; seed: number }

function Editor({ assets, corr, onChange }: { assets: Asset[]; corr: number[][]; onChange: (a: Asset[], c: number[][]) => void }) {
  const n = assets.length
  const setA = (i: number, k: keyof Asset, v: string) => { const a = assets.map((x) => ({ ...x })); (a[i] as any)[k] = k === 'name' ? v : parseFloat(v) || 0; onChange(a, corr) }
  const setC = (i: number, j: number, v: string) => { const c = corr.map((r) => r.slice()); const x = Math.max(-0.99, Math.min(0.99, parseFloat(v) || 0)); c[i][j] = c[j][i] = x; onChange(assets, c) }
  const cell = inputCls + ' !w-16 text-center'
  return (
    <div className="overflow-x-auto">
      <table className="text-[13px]">
        <thead><tr className="text-[13px] text-fg-3"><th className="pb-1 pr-2 text-left font-normal">Актив</th><th className="font-normal">μ</th><th className="font-normal">σ</th>{assets.map((a, j) => <th key={j} className="font-normal">ρ · {j + 1}</th>)}</tr></thead>
        <tbody>
          {assets.map((a, i) => (
            <tr key={i}>
              <td className="pr-2"><span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: `var(--s${i + 1})` }} /><input key={a.name} defaultValue={a.name} className={inputCls + ' !inline !w-28 font-sans'} onBlur={(e) => setA(i, 'name', e.target.value)} /></td>
              <td className="p-0.5"><input key={'m' + a.mu} defaultValue={a.mu} className={cell} onBlur={(e) => setA(i, 'mu', e.target.value)} /></td>
              <td className="p-0.5"><input key={'s' + a.sigma} defaultValue={a.sigma} className={cell} onBlur={(e) => setA(i, 'sigma', e.target.value)} /></td>
              {Array.from({ length: n }, (_, j) => (
                <td key={j} className="p-0.5">{i === j ? <span className="num block w-16 text-center text-fg-3">1</span> : j > i ? <input key={'c' + corr[i][j]} defaultValue={corr[i][j]} className={cell} onBlur={(e) => setC(i, j, e.target.value)} /> : <span className="num block w-16 text-center text-fg-3">{corr[i][j]}</span>}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function View({ params: p, setParams }: ViewProps<P>) {
  const assets = parseAssets(p.assets).slice(0, 5)
  const n = assets.length
  const corr = parseCorr(p.corr, n)
  const save = (a: Asset[], c: number[][]) => setParams({ assets: a.map((x) => `${x.name};${x.mu};${x.sigma}`).join('\n'), corr: c.map((r) => r.join(' ')).join('\n') })
  let err: string | null = n < 2 ? 'Нужно минимум 2 актива' : null
  if (!err) try { cholesky(corr) } catch { err = 'Корреляционная матрица не положительно определена' }
  const mu = assets.map((a) => a.mu)
  const cov = covOf(assets, corr)
  const res = useMemo(() => {
    if (err) return null
    const gmv = minVarLongOnly(mu, cov, null)!
    const tan = maxSharpeLongOnly(mu, cov, p.rf)
    const muMin = portStats(gmv, mu, cov).mu, muMax = Math.max(...mu)
    const eff = linspace(muMin, muMax, 60).map((t) => { const w = minVarLongOnly(mu, cov, t); return w ? { ...portStats(w, mu, cov), w } : null }).filter(Boolean) as { mu: number; sigma: number; w: number[] }[]
    const ineff = linspace(Math.min(...mu), muMin, 30).map((t) => { const w = minVarLongOnly(mu, cov, t); return w ? portStats(w, mu, cov) : null }).filter(Boolean) as { mu: number; sigma: number }[]
    const lo = Math.min(...mu) - 0.05, hi = Math.max(...mu) + 0.08
    const ts = linspace(lo, hi, 80), un = frontierUnconstrained(mu, cov, ts)
    return { gmv, tan, eff, ineff, unc: ts.map((t, i) => ({ mu: t, sigma: un[i] })) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.assets, p.corr, p.rf, err])
  const pts = useRef<number[]>([])
  const sim = useSim('markowitz', { mu, cov, rf: p.rf, seed: p.seed }, p.iterations, (s: any) => pts.current.push(...s.pts))
  if (sim.status === 'idle' && pts.current.length) pts.current = []
  const s = sim.snap
  if (err || !res) return <><Panel title="Активы"><Editor assets={assets} corr={corr} onChange={save} /></Panel><Note tone="error">{err}</Note></>
  const tanSt = res.tan ? portStats(res.tan, mu, cov) : null
  const gmvSt = portStats(res.gmv, mu, cov)
  const sharpe = tanSt ? (tanSt.mu - p.rf) / tanSt.sigma : NaN
  const xMax = Math.max(...assets.map((a) => a.sigma)) * 1.15, yMin = Math.min(p.rf, ...mu) - 0.02, yMax = Math.max(...mu) * 1.15 + 0.01
  const Weights = ({ w, title }: { w: number[]; title: string }) => (
    <div>
      <div className="mb-1 text-[13px] text-fg-3">{title}</div>
      {w.map((x, i) => (
        <div key={i} className="mb-1 grid grid-cols-[90px_1fr_48px] items-center gap-2 text-[13px]">
          <span className="truncate text-fg-2">{assets[i].name}</span>
          <div className="h-2.5 " style={{ width: x * 100 + '%', background: `var(--s${i + 1})` }} />
          <span className="num text-right">{pct(x, 1)}</span>
        </div>
      ))}
    </div>
  )
  return (
    <>
      <Panel title="Активы: ожидаемая доходность, волатильность, корреляции" actions={
        <Button onClick={() => n < 5 && save([...assets, { name: 'Актив ' + (n + 1), mu: 0.06, sigma: 0.15 }], [...corr.map((r) => [...r, 0.2]), [...corr.map(() => 0.2), 1]])} disabled={n >= 5}>+ актив</Button>}>
        <Editor assets={assets} corr={corr} onChange={save} />
        {n > 2 && <button className="mt-2 cursor-pointer text-[13px] text-fg-3 hover:text-bad" onClick={() => save(assets.slice(0, -1), corr.slice(0, -1).map((r) => r.slice(0, -1)))}>− удалить последний актив</button>}
      </Panel>
      <Panel><RunControls sim={sim} extra={<CsvButton rows={() => res.eff.map((e) => ({ sigma: e.sigma, mu: e.mu, ...Object.fromEntries(e.w.map((x, i) => [assets[i].name, x])) }))} label="CSV границы" />} /></Panel>
      <StatsCard items={[
        { label: 'Max Sharpe', value: fmt(sharpe, 3), tone: 'accent', hint: tanSt ? `μ ${pct(tanSt.mu)} · σ ${pct(tanSt.sigma)}` : undefined },
        { label: 'Мин. дисперсия', value: pct(gmvSt.sigma), hint: `μ ${pct(gmvSt.mu)}` },
        { label: 'Лучший Шарп среди случайных', value: s ? fmt(s.bestSharpe, 3) : '—', hint: s ? `${s.n.toLocaleString('ru-RU')} портфелей` : undefined },
        { label: 'Безрисковая ставка', value: pct(p.rf) },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel title="Риск–доходность">
          <CanvasPlot view={{ x0: 0, x1: xMax, y0: yMin, y1: yMax }} height={380} xLabel="σ (волатильность)" yLabel="μ (доходность)" deps={[sim.done, res, p.shorts]}
            onPointer={(x, y) => [`σ = ${pct(x)}`, `μ = ${pct(y)}`, `Шарп = ${fmt((y - p.rf) / x, 3)}`]}
            draw={(ctx, sc, pal) => {
              const P = pts.current
              const shMax = Math.max(sharpe, 0.01)
              for (let i = 0; i < P.length; i += 3) {
                const t = Math.max(0, Math.min(1, P[i + 2] / shMax))
                ctx.fillStyle = pal.s[0]; ctx.globalAlpha = 0.12 + 0.6 * t
                ctx.fillRect(sc.sx(P[i]) - 1.2, sc.sy(P[i + 1]) - 1.2, 2.4, 2.4)
              }
              ctx.globalAlpha = 1
              if (p.shorts) { ctx.strokeStyle = pal.fg3; ctx.setLineDash([2, 3]); ctx.lineWidth = 1.5; ctx.beginPath(); res.unc.forEach((q, i) => (i ? ctx.lineTo(sc.sx(q.sigma), sc.sy(q.mu)) : ctx.moveTo(sc.sx(q.sigma), sc.sy(q.mu)))); ctx.stroke(); ctx.setLineDash([]) }
              ctx.strokeStyle = pal.fg2; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.beginPath(); res.ineff.forEach((q, i) => (i ? ctx.lineTo(sc.sx(q.sigma), sc.sy(q.mu)) : ctx.moveTo(sc.sx(q.sigma), sc.sy(q.mu)))); ctx.stroke(); ctx.setLineDash([])
              ctx.strokeStyle = pal.fg; ctx.lineWidth = 2.5; ctx.beginPath(); res.eff.forEach((q, i) => (i ? ctx.lineTo(sc.sx(q.sigma), sc.sy(q.mu)) : ctx.moveTo(sc.sx(q.sigma), sc.sy(q.mu)))); ctx.stroke()
              if (tanSt) { ctx.strokeStyle = pal.s[1]; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(sc.sx(0), sc.sy(p.rf)); ctx.lineTo(sc.sx(xMax), sc.sy(p.rf + sharpe * xMax)); ctx.stroke() }
              const dot = (x: number, y: number, c: string, label: string, r = 6) => { ctx.fillStyle = c; ctx.strokeStyle = pal.surface; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sc.sx(x), sc.sy(y), r, 0, 7); ctx.fill(); ctx.stroke(); ctx.fillStyle = pal.fg2; ctx.font = '13px ' + FONT; ctx.textAlign = 'left'; haloText(ctx, label, sc.sx(x) + 9, sc.sy(y) + 4, pal.surface) }
              assets.forEach((a, i) => dot(a.sigma, a.mu, pal.s[i], a.name, 5))
              dot(gmvSt.sigma, gmvSt.mu, pal.fg, 'мин. дисперсия')
              if (tanSt) dot(tanSt.sigma, tanSt.mu, pal.s[1], 'max Sharpe', 7)
            }} />
          <div className="mt-1 flex flex-wrap gap-x-4 text-[13px] text-fg-2"><span>━ эффективная граница (без шортов)</span><span>╍ неэффективная часть</span>{p.shorts && <span className="text-fg-3">┈ граница с шортами</span>}<span style={{ color: 'var(--s2)' }}>━ линия рынка капитала</span><span style={{ color: 'var(--s1)' }}>· случайные портфели (ярче = выше Шарп)</span></div>
        </Panel>
        <Panel title="Состав оптимальных портфелей">
          <div className="space-y-4">
            {res.tan && <Weights w={res.tan} title="Max Sharpe (касательный)" />}
            <Weights w={res.gmv} title="Минимальная дисперсия" />
          </div>
        </Panel>
      </div>
    </>
  )
}

export const model = defineModel<P>({
  id: 'markowitz',
  name: 'Портфель Марковица',
  category: 'finance',
  type: 'stochastic',
  View,
  order: 6,
  summary: 'Эффективная граница для 3–5 активов: облако случайных портфелей, точная граница без коротких позиций и портфель с максимальным Шарпом.',
  paramsSchema: [
    { key: 'assets', label: 'Активы', kind: 'text', hidden: true, default: 'Акции;0.09;0.18\nОблигации;0.035;0.06\nЗолото;0.05;0.15\nНедвижимость;0.07;0.14' },
    { key: 'corr', label: 'Корреляции', kind: 'text', hidden: true, default: '1 0.1 0.05 0.5\n0.1 1 0.2 0.2\n0.05 0.2 1 0.1\n0.5 0.2 0.1 1' },
    { key: 'rf', label: 'Безрисковая ставка', kind: 'number', min: 0, max: 0.1, step: 0.005, default: 0.02 },
    { key: 'shorts', label: 'Показать границу с шортами', kind: 'boolean', default: true },
    { key: 'iterations', label: 'Случайных портфелей', kind: 'number', min: 1000, max: 1000000, default: 20000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 4, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Классика 4 актива', params: { assets: 'Акции;0.09;0.18\nОблигации;0.035;0.06\nЗолото;0.05;0.15\nНедвижимость;0.07;0.14', corr: '1 0.1 0.05 0.5\n0.1 1 0.2 0.2\n0.05 0.2 1 0.1\n0.5 0.2 0.1 1' } },
    { name: 'Технологии (выс. корр.)', params: { assets: 'Tech A;0.14;0.30\nTech B;0.12;0.28\nTech C;0.16;0.38', corr: '1 0.8 0.75\n0.8 1 0.7\n0.75 0.7 1' }, note: 'Высокая корреляция — диверсификация почти не помогает' },
    { name: '5 некоррелированных', params: { assets: 'A;0.06;0.10\nB;0.08;0.15\nC;0.10;0.20\nD;0.12;0.25\nE;0.05;0.08', corr: '1 0 0 0 0\n0 1 0 0 0\n0 0 1 0 0\n0 0 0 1 0\n0 0 0 0 1' }, note: 'Сильный эффект диверсификации' },
  ],
  explanation: {
    what: 'Марковиц (1952) предложил выбирать портфель не по доходности, а по паре «доходность — риск». Портфели, у которых при данной доходности минимальна дисперсия, образуют **эффективную границу**. Из-за корреляций меньше 1 риск портфеля меньше среднего риска активов — это и есть диверсификация.\n\nГраница здесь считается точно: для каждой целевой доходности решается задача квадратичного программирования (перебором множеств активов с ненулевыми весами). Касательный портфель максимизирует коэффициент Шарпа — наклон линии из безрисковой ставки.',
    formulas: [
      { tex: '\\min_w\\; w^\\top\\Sigma w \\quad \\text{s.t.}\\; \\mathbf 1^\\top w = 1,\\; \\mu^\\top w = \\mu^*,\\; w \\ge 0' },
      { tex: '\\text{Sharpe}(w) = \\frac{\\mu^\\top w - r_f}{\\sqrt{w^\\top \\Sigma w}},\\qquad w_{\\tan} \\propto \\Sigma^{-1}(\\mu - r_f\\mathbf 1)' },
      { tex: '\\sigma_p^2 = \\sum_i\\sum_j w_i w_j \\rho_{ij}\\sigma_i\\sigma_j' },
    ],
    watch: 'Случайные портфели заполняют область «под» границей — ни один не выходит за неё. Касательный портфель лежит там, где линия из $r_f$ касается границы. Сравните пресеты: при высоких корреляциях облако узкое, при нулевых — граница сильно выгнута влево. Граница с шортами (пунктир) всегда левее: снятие ограничений не может ухудшить оптимум.',
    applications: 'Распределение активов в пенсионных фондах и робо-эдвайзерах, CAPM и бета, риск-паритет, оптимизация рекламных и продуктовых портфелей. На практике оценки $\\mu$ очень шумные, поэтому используют модели Блэка–Литтермана и регуляризацию.',
  },
  preview(ctx, w, h, color, fg) {
    let a = 21; const r = () => ((a = (a * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 500; i++) { const t = r(), u = r(); const x = 0.25 + t * 0.6 + u * 0.25, y = 0.15 + t * 0.7 - u * 0.3 * (1 - t); ctx.fillStyle = color; ctx.globalAlpha = 0.4; ctx.fillRect(x * w * 0.9, h - y * h, 1.6, 1.6) }
    ctx.globalAlpha = 1; ctx.strokeStyle = fg; ctx.lineWidth = 2; ctx.beginPath()
    for (let i = 0; i <= 40; i++) { const t = i / 40; const X = (0.25 + 0.6 * t * t * 0.5 + 0.02) * w * 0.9 + 4, Y = h - (0.15 + t * 0.7) * h; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) }
    ctx.stroke()
  },
})
