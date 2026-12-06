import { defineModel, type ViewProps } from '../types'
import { useSim } from '../../hooks/useWorker'
import { RunControls } from '../../components/RunControls'
import { CsvButton, Note, Panel, StatsCard } from '../../components/ui'
import { ConvergenceChart } from '../../components/charts'
import { Histogram } from '../../components/CanvasCharts'
import { Tex } from '../../components/Formula'
import { cholesky } from '../../lib/linalg'
import { normInv, normPdf } from '../../lib/stats'
import { fmt, pct } from '../../lib/format'

type P = Record<string, number | string | boolean> & { assets: string; alpha: number; days: number; V: number; dist: string; iterations: number; seed: number }
const idx = [1, 2, 3]

function View({ params: p }: ViewProps<P>) {
  const m = p.assets === '3' ? 3 : 2
  const raw = idx.slice(0, m).map((i) => Number(p['w' + i]))
  const sw = raw.reduce((a, b) => a + b, 0) || 1
  const w = raw.map((x) => x / sw)
  const mu = idx.slice(0, m).map((i) => Number(p['mu' + i]))
  const sigma = idx.slice(0, m).map((i) => Number(p['s' + i]))
  const rho = (i: number, j: number) => (i === j ? 1 : Number(p['r' + Math.min(i, j) + Math.max(i, j)]))
  const corr = Array.from({ length: m }, (_, i) => Array.from({ length: m }, (_, j) => rho(i + 1, j + 1)))
  let L: number[][] | null = null, err: string | null = null
  try { L = cholesky(corr) } catch (e) { err = (e as Error).message }
  const h = p.days / 252
  const muP = w.reduce((s, wi, i) => s + wi * mu[i], 0) * h
  const cov = corr.map((row, i) => row.map((c, j) => c * sigma[i] * sigma[j] * h))
  const varP = w.reduce((s, wi, i) => s + w.reduce((t, wj, j) => t + wi * wj * cov[i][j], 0), 0)
  const sdP = Math.sqrt(varP)
  const z = normInv(p.alpha)
  const pVaR = p.V * (-muP + z * sdP)
  const pCVaR = p.V * (-muP + (sdP * normPdf(z)) / (1 - p.alpha))
  const sim = useSim('var', { w, mu, sigma, corr, h, alpha: p.alpha, dist: p.dist, df: 4, V: p.V, seed: p.seed, center: -muP * p.V, scale: sdP * p.V }, p.iterations)
  const s = err ? null : sim.snap
  const comp = w.map((wi, i) => (wi * cov[i].reduce((t, c, j) => t + c * w[j], 0)) / sdP)
  return (
    <>
      {err && <Note tone="error">Корреляционная матрица не положительно определена ({err}). Такие корреляции невозможны одновременно — измените ρ.</Note>}
      <Panel><RunControls sim={sim} disabled={!!err} extra={<CsvButton rows={() => (s?.hist ?? []).map((b: any) => ({ loss_from: b.x0, loss_to: b.x1, count: b.count }))} />} /></Panel>
      <StatsCard items={[
        { label: `VaR ${pct(p.alpha, 1)} — МК`, value: s ? fmt(s.VaR, 2) : '—', tone: 'accent' },
        { label: 'VaR — параметрический', value: fmt(pVaR, 2), hint: 'нормальное приближение' },
        { label: `CVaR (ES) — МК`, value: s ? fmt(s.CVaR, 2) : '—', tone: 'accent' },
        { label: 'CVaR — параметрический', value: fmt(pCVaR, 2) },
        { label: 'σ портфеля за период', value: fmt(sdP * p.V, 2), hint: `${pct(sdP)} от стоимости` },
      ]} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Panel title="Распределение убытков портфеля">
          <Histogram bins={s?.hist ?? []} height={300} xLabel="убыток (положительный = потеря)" shade={(x0) => s && x0 >= s.VaR}
            refLines={s ? [{ v: s.VaR, label: 'VaR' }, { v: s.CVaR, label: 'CVaR', color: 'var(--bad)' }] : []} />
          <div className="mt-1 text-[11px] text-fg-3">Оранжевым — хвост за VaR; CVaR — средний убыток в этом хвосте.</div>
        </Panel>
        <Panel title="Сходимость VaR (МК)"><ConvergenceChart history={s?.history ?? []} exact={p.dist === 'normal' ? pVaR : null} label="VaR" height={276} /></Panel>
      </div>
      <Panel title="Корреляции, Холецкий и вклад в риск">
        <div className="grid gap-4 lg:grid-cols-3">
          <div><div className="mb-1 text-[11px] text-fg-3">Корреляционная матрица R</div><Tex display tex={`R = \\begin{pmatrix}${corr.map((r) => r.map((c) => c.toFixed(2)).join('&')).join('\\\\')}\\end{pmatrix}`} /></div>
          <div><div className="mb-1 text-[11px] text-fg-3">Разложение Холецкого R = LLᵀ</div>{L ? <Tex display tex={`L = \\begin{pmatrix}${L.map((r) => r.map((c) => c.toFixed(3)).join('&')).join('\\\\')}\\end{pmatrix}`} /> : '—'}</div>
          <div>
            <div className="mb-1 text-[11px] text-fg-3">Вклад активов в σ портфеля (Эйлер)</div>
            {comp.map((c, i) => (
              <div key={i} className="mb-1 grid grid-cols-[60px_1fr_60px] items-center gap-2 text-[12px]">
                <span className="text-fg-2">Актив {i + 1}</span>
                <div className="h-2.5 rounded-r-sm" style={{ width: Math.max(0, (c / sdP) * 100) + '%', background: `var(--s${i + 1})` }} />
                <span className="num text-right">{pct(c / sdP, 1)}</span>
              </div>
            ))}
            <div className="mt-1 text-[11px] text-fg-3">Веса после нормировки: {w.map((x) => pct(x, 0)).join(' / ')}</div>
          </div>
        </div>
      </Panel>
    </>
  )
}

const asset = (i: number, mu: number, s: number, w: number) => [
  { key: 'w' + i, label: `Актив ${i}: вес`, kind: 'number' as const, min: 0, max: 1, step: 0.05, default: w, ...(i === 3 ? { showIf: (p: any) => p.assets === '3' } : {}) },
  { key: 'mu' + i, label: `Актив ${i}: доходность μ (год.)`, kind: 'number' as const, min: -0.3, max: 0.5, step: 0.01, default: mu, ...(i === 3 ? { showIf: (p: any) => p.assets === '3' } : {}) },
  { key: 's' + i, label: `Актив ${i}: волатильность σ (год.)`, kind: 'number' as const, min: 0.01, max: 1, step: 0.01, default: s, ...(i === 3 ? { showIf: (p: any) => p.assets === '3' } : {}) },
]

export const model = defineModel<P>({
  id: 'var-cvar',
  name: 'VaR и CVaR портфеля',
  category: 'finance',
  type: 'stochastic',
  View,
  order: 5,
  summary: 'Риск портфеля из 2–3 коррелированных активов: коррелированные шоки через разложение Холецкого, Value-at-Risk и Expected Shortfall.',
  paramsSchema: [
    { key: 'assets', label: 'Число активов', kind: 'select', default: '3', options: [{ value: '2', label: '2 актива' }, { value: '3', label: '3 актива' }] },
    ...asset(1, 0.08, 0.2, 0.5), ...asset(2, 0.04, 0.08, 0.3), ...asset(3, 0.12, 0.35, 0.2),
    { key: 'r12', label: 'ρ₁₂', kind: 'number', min: -0.99, max: 0.99, step: 0.01, default: 0.3 },
    { key: 'r13', label: 'ρ₁₃', kind: 'number', min: -0.99, max: 0.99, step: 0.01, default: 0.6, showIf: (p) => p.assets === '3' },
    { key: 'r23', label: 'ρ₂₃', kind: 'number', min: -0.99, max: 0.99, step: 0.01, default: 0.1, showIf: (p) => p.assets === '3' },
    { key: 'days', label: 'Горизонт (торг. дней)', kind: 'number', min: 1, max: 252, step: 1, integer: true, default: 10 },
    { key: 'alpha', label: 'Уровень доверия', kind: 'number', min: 0.9, max: 0.999, step: 0.001, default: 0.99 },
    { key: 'V', label: 'Стоимость портфеля', kind: 'number', min: 1000, max: 10000000, step: 1000, default: 1000000 },
    { key: 'dist', label: 'Распределение шоков', kind: 'select', default: 'normal', options: [{ value: 'normal', label: 'Нормальное' }, { value: 't', label: 'Стьюдент (ν=4), тяжёлые хвосты' }] },
    { key: 'iterations', label: 'Сценариев', kind: 'number', min: 1000, max: 1000000, default: 200000, log: true, integer: true },
    { key: 'seed', label: 'Seed ГПСЧ', kind: 'number', min: 1, max: 9999, default: 99, integer: true, step: 1 },
  ],
  presets: [
    { name: 'Сбалансированный', params: { assets: '3', dist: 'normal', r12: 0.3, r13: 0.6, r23: 0.1 } },
    { name: 'Тяжёлые хвосты', params: { assets: '3', dist: 't' }, note: 'VaR 99% почти такой же, а CVaR заметно больше нормального' },
    { name: 'Хедж (ρ < 0)', params: { assets: '2', w1: 0.5, w2: 0.5, s1: 0.2, s2: 0.2, r12: -0.8, dist: 'normal' } },
  ],
  explanation: {
    what: 'VaR (Value-at-Risk) — убыток, который не будет превышен с вероятностью $\\alpha$ за горизонт $h$. CVaR (Expected Shortfall) — средний убыток в худших $1-\\alpha$ случаях; он учитывает форму хвоста и является когерентной мерой риска.\n\nЧтобы смоделировать коррелированные доходности, берём независимые $Z\\sim\\mathcal N(0,I)$ и умножаем на $L$ из разложения Холецкого $R = LL^\\top$: тогда $\\operatorname{Cov}(LZ) = R$.',
    formulas: [
      { tex: '\\mathrm{VaR}_\\alpha = \\inf\\{\\ell : P(L > \\ell) \\le 1-\\alpha\\},\\qquad \\mathrm{CVaR}_\\alpha = \\mathbb E[L \\mid L \\ge \\mathrm{VaR}_\\alpha]' },
      { tex: 'X = LZ,\; R = LL^\\top \\Rightarrow \\operatorname{Cov}(X) = L\\,I\\,L^\\top = R' },
      { tex: '\\mathrm{VaR}^{\\mathcal N} = V(-\\mu_p + z_\\alpha\\sigma_p),\\quad \\mathrm{CVaR}^{\\mathcal N} = V\\!\\left(-\\mu_p + \\sigma_p\\frac{\\varphi(z_\\alpha)}{1-\\alpha}\\right)' },
      { tex: '\\sigma_p^2 = w^\\top \\Sigma w,\\qquad \\Sigma_{ij} = \\rho_{ij}\\sigma_i\\sigma_j h' },
    ],
    watch: 'При нормальных шоках МК совпадает с параметрической формулой. Переключитесь на Стьюдента: дисперсия та же, но хвосты толще — CVaR растёт заметнее VaR. Пресет «Хедж» показывает, как отрицательная корреляция уменьшает риск. Попробуйте задать ρ₁₂ = 0.9, ρ₁₃ = 0.9, ρ₂₃ = −0.9 — такая матрица невозможна, и Холецкий это обнаружит.',
    applications: 'Банковское регулирование (Базель III/FRTB перешёл с VaR на Expected Shortfall), лимиты риска трейдеров, страхование (Solvency II), стресс-тестирование портфелей, клиринговые маржинальные требования.',
  },
  preview(ctx, w, h, color, fg) {
    for (let i = 0; i < 40; i++) {
      const x = -3 + (i / 40) * 6, d = Math.exp(-x * x / 2)
      ctx.fillStyle = x > 1.8 ? color : fg; ctx.globalAlpha = x > 1.8 ? 0.9 : 0.5
      ctx.fillRect((i / 40) * w + 1, h - 6 - d * (h - 14), w / 40 - 2, d * (h - 14))
    }
    ctx.globalAlpha = 1
  },
})
