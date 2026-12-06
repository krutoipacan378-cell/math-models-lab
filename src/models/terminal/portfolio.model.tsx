import { useEffect, useMemo, useState } from 'react'
import { REGISTRY, assetById } from '../../lib/assets'
import { defineModel, type Params, type ParamSpec, type ViewProps } from '../types'
import { Surface3D } from '../../components/Surface3D'
import { CsvButton, Panel, Segmented, StatsCard } from '../../components/ui'
import { Histogram } from '../../components/CanvasCharts'
import { cholesky } from '../../lib/linalg'
import { histogram, normInv, normPdf, quantile } from '../../lib/stats'
import { makeRng } from '../../lib/rng'
import { fmt, pct } from '../../lib/format'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { RealPortfolio } from './portfolioReal'

// ── Иллюстративная факторная модель (годовые величины) ─────────────────────────
export const FACTORS = ['Рынок', 'Ставки', 'Кредит', 'Сырьё', 'USD', 'Крипто', 'AI/рост'] as const
const NF = FACTORS.length
const FVOL = [0.16, 0.06, 0.05, 0.18, 0.08, 0.55, 0.25]
const FCORR = [
  [1, -0.2, 0.6, 0.3, -0.3, 0.35, 0.5],
  [-0.2, 1, 0.2, -0.2, 0.1, -0.1, -0.25],
  [0.6, 0.2, 1, 0.2, -0.2, 0.25, 0.3],
  [0.3, -0.2, 0.2, 1, -0.4, 0.1, 0.05],
  [-0.3, 0.1, -0.2, -0.4, 1, -0.2, -0.1],
  [0.35, -0.1, 0.25, 0.1, -0.2, 1, 0.3],
  [0.5, -0.25, 0.3, 0.05, -0.1, 0.3, 1],
]
// Нагрузки откалиброваны так, чтобы годовая волатильность и беты были близки к историческим (≈2019–2024).
export const ASSETS = [
  { id: 'nvda', name: 'NVIDIA', cls: 'Акции', B: [1.7, 0, 0, 0, 0, 0, 1.3], mu: 0.25, idio: 0.25, w: 12 },
  { id: 'ko', name: 'Coca-Cola', cls: 'Акции', B: [0.55, 0.3, 0, 0, 0, 0, 0], mu: 0.07, idio: 0.13, w: 8 },
  { id: 'mcd', name: "McDonald's", cls: 'Акции', B: [0.65, 0.2, 0, 0, 0, 0, 0], mu: 0.08, idio: 0.14, w: 8 },
  { id: 'tsla', name: 'Tesla', cls: 'Акции', B: [1.9, 0, 0, 0, 0, 0, 0.6], mu: 0.2, idio: 0.45, w: 6 },
  { id: 'pltr', name: 'Palantir', cls: 'Акции', B: [1.8, 0, 0, 0, 0, 0, 1.2], mu: 0.2, idio: 0.45, w: 5 },
  { id: 'spcx', name: 'SpaceX (private)', cls: 'Частные', B: [0.8, 0, 0, 0, 0, 0, 0.3], mu: 0.18, idio: 0.3, w: 3 },
  { id: 'btc', name: 'Bitcoin', cls: 'Крипто', B: [0.3, 0, 0, 0, 0, 1, 0], mu: 0.3, idio: 0.2, w: 6 },
  { id: 'eth', name: 'Ethereum', cls: 'Крипто', B: [0.3, 0, 0, 0, 0, 1.25, 0.1], mu: 0.3, idio: 0.3, w: 3 },
  { id: 'sol', name: 'Solana', cls: 'Крипто', B: [0.35, 0, 0, 0, 0, 1.5, 0.2], mu: 0.35, idio: 0.55, w: 2 },
  { id: 'ust', name: 'UST 10Y', cls: 'Облигации', B: [0, 1.3, 0, 0, 0, 0, 0], mu: 0.04, idio: 0.01, w: 30 },
  { id: 'ig', name: 'IG Credit', cls: 'Облигации', B: [0, 0.9, 0.8, 0, 0, 0, 0], mu: 0.05, idio: 0.015, w: 10 },
  { id: 'gold', name: 'Gold', cls: 'Сырьё', B: [0, 0.3, 0, 0.5, -0.6, 0, 0], mu: 0.045, idio: 0.12, w: 7 },
  { id: 'silver', name: 'Silver', cls: 'Сырьё', B: [0.3, 0.2, 0, 0.9, -0.5, 0, 0], mu: 0.04, idio: 0.2, w: 0 },
  { id: 'aapl', name: 'Apple', cls: 'Акции', B: [1.15, 0, 0, 0, 0, 0, 0.5], mu: 0.14, idio: 0.2, w: 0 },
  { id: 'msft', name: 'Microsoft', cls: 'Акции', B: [1.1, 0, 0, 0, 0, 0, 0.6], mu: 0.15, idio: 0.17, w: 0 },
  { id: 'ton', name: 'Toncoin', cls: 'Крипто', B: [0.3, 0, 0, 0, 0, 1.2, 0], mu: 0.15, idio: 0.6, w: 0 },
]
export const SCENARIOS = [
  { name: 'Кризис 2008 (GFC)', shock: [-0.4, 0.12, -0.15, -0.35, 0.1, -0.5, -0.45] },
  { name: 'COVID, март 2020', shock: [-0.3, 0.06, -0.1, -0.25, 0.05, -0.5, -0.3] },
  { name: 'Инфляционный шок 2022', shock: [-0.2, -0.15, -0.05, 0.2, 0.12, -0.65, -0.5] },
  { name: 'Крипто-зима (FTX, ноябрь 2022)', shock: [-0.05, 0, -0.02, 0, 0.02, -0.7, -0.1] },
  { name: 'AI-бум 2023', shock: [0.2, 0, 0.03, 0, -0.03, 0.5, 0.9] },
  { name: 'Пузырь доткомов 2000–02', shock: [-0.45, 0.15, -0.05, 0, -0.05, -0.5, -0.7] },
  { name: 'Ставки +200 б.п.', shock: [-0.08, -0.12, -0.03, 0, 0.03, -0.2, -0.15] },
]

type Asset = (typeof ASSETS)[number]
export function covariance(list: readonly Asset[] = ASSETS) {
  const Om = FCORR.map((r, i) => r.map((c, j) => c * FVOL[i] * FVOL[j]))
  return list.map((a) => list.map((b) => {
    let s = 0
    for (let k = 0; k < NF; k++) for (let l = 0; l < NF; l++) s += a.B[k] * Om[k][l] * b.B[l]
    return s + (a === b ? a.idio ** 2 : 0)
  }))
}
const SIGMA = covariance()
const OMEGA = FCORR.map((r, i) => r.map((c, j) => c * FVOL[i] * FVOL[j]))

export function analyze(w: number[], list: readonly Asset[] = ASSETS, sigma: number[][] = SIGMA) {
  const Sw = sigma.map((row) => row.reduce((s, v, j) => s + v * w[j], 0))
  const varP = w.reduce((s, wi, i) => s + wi * Sw[i], 0), vol = Math.sqrt(varP)
  const mu = w.reduce((s, wi, i) => s + wi * list[i].mu, 0)
  const rc = w.map((wi, i) => (wi * Sw[i]) / varP) // доли вклада в дисперсию (сумма = 1)
  const expo = FACTORS.map((_, k) => w.reduce((s, wi, i) => s + wi * list[i].B[k], 0))
  const Oe = OMEGA.map((row) => row.reduce((s, v, l) => s + v * expo[l], 0))
  const fc = expo.map((e, k) => (e * Oe[k]) / varP)
  const idio = w.reduce((s, wi, i) => s + wi * wi * list[i].idio ** 2, 0) / varP
  const dr = w.reduce((s, wi, i) => s + wi * Math.sqrt(sigma[i][i]), 0) / vol
  return { vol, mu, rc, expo, fc, idio, dr }
}

type P = Params & { mode: string; years: number; nav: number; horizon: number; conf: number; rf: number; tails: string; a3d: string; b3d: string; metric: string; seed: number }
const weightsOf = (p: P, extra: Record<string, number> = {}) => { const raw = [...ASSETS.map((a) => Math.max(0, Number(p['w_' + a.id]) || 0)), ...Object.values(extra).map((v) => Math.max(0, v))]; const s = raw.reduce((x, y) => x + y, 0) || 1; return raw.map((v) => v / s) }

function Bar({ v, max, color }: { v: number; max: number; color: string }) {
  const w = Math.min(50, (Math.abs(v) / (max || 1)) * 50)
  return (
    <div className="relative h-3 w-full">
      <div className="absolute inset-y-0 left-1/2 w-px bg-line" />
      <div className="absolute inset-y-0.5 rounded-[1px]" style={{ background: color, width: w + '%', left: v >= 0 ? '50%' : 50 - w + '%' }} />
    </div>
  )
}

type Extra = { extra: Record<string, number>; setExtra: (f: (e: Record<string, number>) => Record<string, number>) => void }
function View(props: ViewProps<P>) {
  const { params: p, setParam } = props
  // Дополнительные активы из общего реестра (кнопка «+ Добавить актив»). Без них расчёт совпадает с исходным.
  const [extra, setExtra] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem('mml:portfolio-extra') || '{}') } catch { return {} } })
  useEffect(() => { localStorage.setItem('mml:portfolio-extra', JSON.stringify(extra)) }, [extra])
  if (p.mode === 'model') return <ModelView {...props} extra={extra} setExtra={setExtra} />
  const ids = [...ASSETS.map((a) => a.id), ...Object.keys(extra)]
  return (
    <>
      <RealPortfolio ids={ids} w0={weightsOf(p, extra)} p={p} setParam={setParam as (k: string, v: unknown) => void} />
      <AddAssets extra={extra} setExtra={setExtra} />
    </>
  )
}

/** Прежний режим — 7-факторная модель (без изменений). */
function ModelView({ params: p, setParam, extra, setExtra }: ViewProps<P> & Extra) {
  const U = useMemo<readonly Asset[]>(() => {
    const ids = Object.keys(extra)
    return ids.length ? [...ASSETS, ...ids.map((id) => { const r = assetById(id)!; return { id, name: r.name, cls: ({ stock: 'Акции', crypto: 'Крипто', commodity: 'Сырьё', index: 'Акции', bond: 'Облигации' } as const)[r.group], B: r.factor.B, mu: r.factor.mu, idio: r.factor.idio, w: 0 } as unknown as Asset })] : ASSETS
  }, [extra])
  const S = useMemo(() => (U === ASSETS ? SIGMA : covariance(U)), [U])
  const w = useMemo(() => weightsOf(p, extra), [p, extra])
  const R = useMemo(() => analyze(w, U, S), [w, U, S])
  const h = p.horizon / 252, z = normInv(p.conf)
  const sdH = R.vol * Math.sqrt(h), muH = R.mu * h
  const varP = (z * sdH - muH) * p.nav, esP = ((sdH * normPdf(z)) / (1 - p.conf) - muH) * p.nav
  const sharpe = (R.mu - p.rf) / R.vol
  // Монте-Карло P&L на горизонте
  const mc = useMemo(() => {
    const L = cholesky(S.map((r) => r.map((v) => v * h)))
    const rng = makeRng(p.seed), N = 20000, nu = 5, pnl: number[] = new Array(N)
    for (let k = 0; k < N; k++) {
      const e = U.map(() => rng.normal())
      let scale = 1
      if (p.tails === 't') { let c = 0; for (let q = 0; q < nu; q++) { const g = rng.normal(); c += g * g } scale = Math.sqrt((nu - 2) / c) }
      let r = 0
      for (let i = 0; i < U.length; i++) { let x = 0; for (let j = 0; j <= i; j++) x += L[i][j] * e[j]; r += w[i] * (x * scale + U[i].mu * h) }
      pnl[k] = r * p.nav
    }
    const sorted = pnl.slice().sort((a, b) => a - b)
    const v = -quantile(sorted, 1 - p.conf), tail = sorted.slice(0, Math.max(1, Math.floor(N * (1 - p.conf))))
    return { bins: histogram(pnl, 60), v, es: -tail.reduce((s, x) => s + x, 0) / tail.length }
  }, [w, h, p.seed, p.tails, p.nav, p.conf, S, U])
  const stress = SCENARIOS.map((s) => {
    const per = U.map((a) => a.B.reduce((acc, b, k) => acc + b * s.shock[k], 0))
    return { ...s, per, pnl: per.reduce((acc, r, i) => acc + r * w[i], 0) }
  })
  // 3D: ландшафт риска по долям двух активов
  const ia = U.findIndex((a) => a.id === p.a3d), ib = U.findIndex((a) => a.id === p.b3d)
  const land = useMemo(() => {
    const xs = Array.from({ length: 26 }, (_, i) => i / 25 * 0.8), ys = xs.slice()
    const rest = w.map((v, i) => (i === ia || i === ib ? 0 : v)), rs = rest.reduce((s, v) => s + v, 0) || 1
    const z = ys.map((y) => xs.map((x) => {
      if (ia === ib || x + y > 1) return NaN
      const ww = rest.map((v) => (v / rs) * (1 - x - y)); ww[ia] = x; ww[ib] = y
      const r = analyze(ww, U, S)
      return p.metric === 'vol' ? r.vol : p.metric === 'ret' ? r.mu : (r.mu - p.rf) / r.vol
    }))
    return { xs, ys, z }
  }, [w, ia, ib, p.metric, p.rf, U, S])
  const corr = useMemo(() => U.map((_, i) => U.map((__, j) => S[i][j] / Math.sqrt(S[i][i] * S[j][j]))), [U, S])
  const curZ = p.metric === 'vol' ? R.vol : p.metric === 'ret' ? R.mu : sharpe
  const money = (v: number) => (Math.abs(v) >= 1 ? '$' + fmt(v, 3) + 'M' : '$' + fmt(v * 1000, 3) + 'K')
  const maxStress = Math.max(...stress.map((s) => Math.abs(s.pnl)))
  const assetColor = (i: number) => `var(--s${(i % 8) + 1})`

  return (
    <>
      <StatsCard items={[
        { label: <ML k="pfVar">VaR {pct(p.conf, 0)} · {p.horizon}д</ML>, value: money(varP), hint: `${pct(varP / p.nav, 2)} NAV · МК ${money(mc.v)}`, tone: 'accent' },
        { label: <ML k="cvar">Expected Shortfall</ML>, value: money(esP), hint: `МК ${money(mc.es)}${p.tails === 't' ? ' (тяжёлые хвосты)' : ''}` },
        { label: <ML k="pfVol">Волатильность · год</ML>, value: pct(R.vol, 2), hint: `ожид. доходность ${pct(R.mu, 2)}` },
        { label: <ML k="sharpe">Sharpe</ML>, value: fmt(sharpe, 3), tone: sharpe > 0.5 ? 'good' : undefined, hint: `rf = ${pct(p.rf, 1)}` },
        { label: <ML k="pfDiv">Диверсификация</ML>, value: '×' + fmt(R.dr, 3), hint: 'Σwσ / σ портфеля' },
        { label: <ML k="pfStressModel">Худший стресс</ML>, value: pct(Math.min(...stress.map((s) => s.pnl)), 1), tone: 'bad', hint: stress.reduce((a, b) => (b.pnl < a.pnl ? b : a)).name },
      ]} />
      <Panel title={<span>Позиции и декомпозиция риска<MetricInfo k="pfContrib" /></span>} bodyClass="p-0" actions={<CsvButton rows={() => U.map((a, i) => ({ asset: a.name, weight: w[i], vol: Math.sqrt(S[i][i]), risk_contribution: R.rc[i], exp_return: a.mu }))} />}>
        <div className="overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead className="eyebrow text-left text-fg-3"><tr className="[&>th]:px-3 [&>th]:py-2.5 [&>th]:font-normal">
              <th>Актив</th><th>Класс</th><th className="text-right">Вес</th><th className="text-right">NAV, $M</th><th className="text-right">σ</th><th className="text-right">E[r]</th><th className="w-[22%]">Вклад в риск</th><th className="text-right">% риска</th><th className="text-right">Шок 2022</th>
            </tr></thead>
            <tbody>{U.map((a, i) => (
              <tr key={a.id} className="border-t border-line hover:bg-surface-2/60 [&>td]:px-3 [&>td]:py-2">
                <td><span className="mr-2 inline-block h-2 w-2 rounded-[1px]" style={{ background: assetColor(i) }} />{a.name}</td>
                <td className="text-fg-3">{a.cls}</td>
                <td className="num text-right">{pct(w[i], 1)}</td>
                <td className="num text-right text-fg-2">{fmt(w[i] * p.nav, 4)}</td>
                <td className="num text-right text-fg-2">{pct(Math.sqrt(S[i][i]), 1)}</td>
                <td className="num text-right text-fg-2">{pct(a.mu, 1)}</td>
                <td><div className="h-2 rounded-[1px] bg-surface-2"><div className="h-2 rounded-[1px]" style={{ width: Math.max(0, R.rc[i]) * 100 + '%', background: assetColor(i) }} /></div></td>
                <td className={'num text-right ' + (R.rc[i] > w[i] * 1.5 ? 'text-accent' : '')}>{pct(R.rc[i], 1)}</td>
                <td className={'num text-right ' + (stress[2].per[i] < 0 ? 'text-bad' : 'text-good')}>{pct(stress[2].per[i], 1)}</td>
              </tr>))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line px-3 py-2 text-[11px] text-fg-3">Золотым выделены позиции, чья доля риска в 1.5+ раза больше доли капитала — главные «потребители» риск-бюджета.</div>
      </Panel>
      <AddAssets extra={extra} setExtra={setExtra} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <Panel title="Ландшафт риска · 3D" actions={<Segmented value={p.metric} options={[{ value: 'sharpe', label: 'Sharpe' }, { value: 'vol', label: 'σ' }, { value: 'ret', label: 'E[r]' }]} onChange={(v) => setParam('metric', v)} />}>
          <Surface3D xs={land.xs} ys={land.ys} z={land.z} height={440} xLabel={`доля ${U[ia]?.name}`} yLabel={`доля ${U[ib]?.name}`}
            zLabel={p.metric === 'sharpe' ? 'Sharpe' : p.metric === 'vol' ? 'волатильность' : 'доходность'} xFmt={(v) => pct(v, 0)} yFmt={(v) => pct(v, 0)} zFmt={(v) => (p.metric === 'sharpe' ? fmt(v, 3) : pct(v, 1))}
            markers={ia >= 0 && ib >= 0 && w[ia] <= 0.8 && w[ib] <= 0.8 ? [{ x: w[ia], y: w[ib], z: curZ, label: 'текущий портфель' }] : []} />
          <div className="mt-1 text-[11px] text-fg-3">Остальные позиции масштабируются пропорционально. Активы для осей меняются в параметрах.</div>
        </Panel>
        <div className="space-y-4">
          <Panel title={<span>Факторные экспозиции и вклад в риск<MetricInfo k="pfFactors" /></span>}>
            <div className="space-y-2">
              {FACTORS.map((f, k) => (
                <div key={f} className="grid grid-cols-[64px_1fr_56px_56px] items-center gap-2 text-[12px]">
                  <span className="text-fg-2">{f}</span><Bar v={R.expo[k]} max={Math.max(1, ...R.expo.map(Math.abs))} color="var(--s1)" />
                  <span className="num text-right">{fmt(R.expo[k], 2)}β</span><span className="num text-right text-accent">{pct(R.fc[k], 0)}</span>
                </div>
              ))}
              <div className="grid grid-cols-[64px_1fr_56px_56px] items-center gap-2 border-t border-line pt-2 text-[12px]">
                <span className="text-fg-2">Специф.</span><div /><span /><span className="num text-right text-accent">{pct(R.idio, 0)}</span>
              </div>
            </div>
            <div className="mt-2 text-[11px] text-fg-3">β — чувствительность портфеля к фактору; справа — доля дисперсии портфеля.</div>
          </Panel>
          <Panel title={<span>Стресс-тесты (мгновенный шок факторов)<MetricInfo k="pfStressModel" /></span>}>
            <div className="space-y-1.5">
              {stress.map((s) => (
                <div key={s.name} className="grid grid-cols-[1fr_110px_84px] items-center gap-2 text-[12px]">
                  <span className="truncate text-fg-2">{s.name}</span>
                  <Bar v={s.pnl} max={maxStress} color={s.pnl < 0 ? 'var(--bad)' : 'var(--good)'} />
                  <span className={'num text-right ' + (s.pnl < 0 ? 'text-bad' : 'text-good')}>{money(s.pnl * p.nav)}</span>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title={`Распределение P&L · ${p.horizon} торг. дней · 20 000 сценариев`}>
          <Histogram bins={mc.bins} height={240} color="var(--s1)" xLabel="P&L, $M" refLines={[{ v: -mc.v, label: `VaR ${pct(p.conf, 0)}` }, { v: -mc.es, label: 'ES' }]} />
        </Panel>
        <Panel title="Корреляции активов · 3D">
          <Surface3D xs={U.map((_, i) => i)} ys={U.map((_, i) => i)} z={corr} height={360} xLabel="актив" yLabel="актив" zLabel="корреляция" zDomain={[-0.4, 1]}
            xFmt={(v) => U[Math.round(v)]?.id.toUpperCase() ?? ''} yFmt={(v) => U[Math.round(v)]?.id.toUpperCase() ?? ''} zFmt={(v) => fmt(v, 2)} />
        </Panel>
        <Panel title="Корреляции активов">
          <div className="overflow-x-auto">
            <table className="num w-full border-separate border-spacing-[2px] text-[10.5px]">
              <thead><tr><th />{U.map((a) => <th key={a.id} className="px-1 font-normal text-fg-3">{a.id.toUpperCase()}</th>)}</tr></thead>
              <tbody>{U.map((a, i) => (
                <tr key={a.id}><th className="pr-2 text-right font-normal text-fg-3">{a.id.toUpperCase()}</th>
                  {U.map((b, j) => { const c = S[i][j] / Math.sqrt(S[i][i] * S[j][j]); return (
                    <td key={b.id} className="h-7 rounded-[2px] text-center" title={`${a.name} / ${b.name}`}
                      style={{ background: `color-mix(in oklab, ${c >= 0 ? 'var(--s1)' : 'var(--s2)'} ${Math.round(Math.abs(c) * 80)}%, var(--surface-2))`, color: Math.abs(c) > 0.55 ? '#fff' : 'var(--fg-2)' }}>{fmt(c, 2)}</td>) })}
                </tr>))}</tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  )
}

/** «+ Добавить актив»: любые активы общего реестра сверх 16 стандартных, со своими весами. */
function AddAssets({ extra, setExtra }: { extra: Record<string, number>; setExtra: (f: (e: Record<string, number>) => Record<string, number>) => void }) {
  const [pick, setPick] = useState('')
  const free = REGISTRY.filter((a) => !ASSETS.some((b) => b.id === a.id) && !(a.id in extra))
  const ids = Object.keys(extra)
  return (
    <div className="rounded-[6px] border border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="eyebrow text-fg-3">Дополнительные активы</span>
        <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Актив из реестра" className="num rounded-[4px] border border-line bg-bg px-2 py-1 text-[12px]">
          <option value="">— выберите из реестра ({free.length}) —</option>
          {free.map((a) => <option key={a.id} value={a.id}>{a.ticker.split(' ')[0]} · {a.name}</option>)}
        </select>
        <button type="button" disabled={!pick} onClick={() => { setExtra((e) => ({ ...e, [pick]: 5 })); setPick('') }}
          className="cursor-pointer rounded-[4px] border border-accent px-2.5 py-1 text-[12px] text-fg hover:bg-accent/15 disabled:cursor-default disabled:opacity-40">+ Добавить актив</button>
        {!ids.length && <span className="text-[11.5px] text-fg-3">Портфель считается по 16 стандартным активам. Добавленные получают свой вес и попадают во все расчёты.</span>}
      </div>
      {ids.length > 0 && (
        <div className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
          {ids.map((id) => (
            <div key={id} className="flex items-center gap-2 text-[12px]">
              <span className="w-28 truncate text-fg-2">{assetById(id)?.name}</span>
              <input type="range" min={0} max={100} step={1} value={extra[id]} aria-label={'Вес ' + assetById(id)?.name} className="flex-1" onChange={(e) => { const v = Number(e.target.value); setExtra((x) => ({ ...x, [id]: v })) }} />
              <span className="num w-10 text-right">{extra[id]}%</span>
              <button type="button" title="Убрать" onClick={() => setExtra((x) => { const y = { ...x }; delete y[id]; return y })} className="cursor-pointer px-1 text-fg-3 hover:text-bad">×</button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const opts = ASSETS.map((a) => ({ value: a.id, label: a.name }))
void REGISTRY
export const model = defineModel<P>({
  id: 'portfolio-risk',
  name: 'Риск портфеля · Aladdin-lite',
  category: 'terminal',
  type: 'analytic',
  View,
  order: 2,
  summary: 'NVIDIA, Tesla, Palantir, Coca-Cola, McDonald\'s, SpaceX, BTC, ETH, SOL, облигации и золото в 7-факторной модели: VaR/ES, вклад позиций и факторов в риск, стресс-сценарии 2008/2020/2022 и 3D-ландшафт Sharpe.',
  paramsSchema: [
    { key: 'mode', label: 'Режим', kind: 'select', default: 'real', options: [{ value: 'real', label: 'Реальные данные (история цен)' }, { value: 'model', label: 'Модель (7 факторов, как раньше)' }] },
    { key: 'years', label: 'Окно истории, лет', kind: 'number', min: 1, max: 9, step: 1, default: 5, showIf: (q) => q.mode !== 'model' },
    { key: 'nav', label: 'NAV портфеля, $M', kind: 'number', min: 1, max: 10000, step: 1, default: 100, log: true },
    ...ASSETS.map((a): ParamSpec => ({ key: 'w_' + a.id, label: `Вес: ${a.name}`, kind: 'number', min: 0, max: 100, step: 1, default: a.w, unit: '%' })),
    { key: 'horizon', label: 'Горизонт, торговых дней', kind: 'number', min: 1, max: 252, step: 1, default: 10 },
    { key: 'conf', label: 'Уровень доверия', kind: 'number', min: 0.9, max: 0.999, step: 0.001, default: 0.99 },
    { key: 'rf', label: 'Безрисковая ставка', kind: 'number', min: 0, max: 0.08, step: 0.0025, default: 0.04 },
    { key: 'tails', label: 'Хвосты в Монте-Карло', kind: 'select', default: 'normal', showIf: (q) => q.mode === 'model', options: [{ value: 'normal', label: 'нормальные' }, { value: 't', label: 'тяжёлые (Стьюдент, ν=5)' }] },
    { key: 'a3d', label: '3D: ось X', kind: 'select', default: 'nvda', options: opts },
    { key: 'b3d', label: '3D: ось Y', kind: 'select', default: 'btc', options: opts },
    { key: 'metric', label: '3D: метрика', kind: 'select', default: 'sharpe', options: [{ value: 'sharpe', label: 'Sharpe' }, { value: 'vol', label: 'волатильность' }, { value: 'ret', label: 'доходность' }] },
    { key: 'seed', label: 'Seed', kind: 'number', min: 1, max: 9999, step: 1, default: 11 },
  ],
  presets: [
    { name: 'Сбалансированный', params: { w_nvda: 12, w_ko: 8, w_mcd: 8, w_tsla: 6, w_pltr: 5, w_spcx: 3, w_btc: 6, w_eth: 3, w_sol: 2, w_ust: 30, w_ig: 10, w_gold: 7 }, note: '35% облигаций, но риск почти целиком в техе и крипте' },
    { name: 'Защитный', params: { w_nvda: 3, w_ko: 18, w_mcd: 17, w_tsla: 0, w_pltr: 0, w_spcx: 0, w_btc: 2, w_eth: 0, w_sol: 0, w_ust: 35, w_ig: 15, w_gold: 10 }, note: 'Консьюмер-стейплс, облигации и золото' },
    { name: 'AI + крипто', params: { w_nvda: 25, w_ko: 0, w_mcd: 0, w_tsla: 15, w_pltr: 15, w_spcx: 5, w_btc: 20, w_eth: 12, w_sol: 8, w_ust: 0, w_ig: 0, w_gold: 0 }, note: 'Ставка на AI и крипту: волатильность ≈45–50%' },
  ],
  explanation: {
    what: '**Два режима.** «Реальные данные» (по умолчанию): ковариация, VaR/ES (исторический, бутстреп реальных дней и нормальный) и стресс-тесты 2020–2025 считаются по фактическим дневным ценам Yahoo Finance и Binance. «Модель» — описанная ниже факторная модель (прежний режим).\n\nТак устроены институциональные риск-системы (BlackRock Aladdin, MSCI Barra): доходность каждого актива раскладывается на общие **факторы** (рынок акций, ставки, кредит, сырьё, доллар, крипто-рынок, AI/рост) и специфическую часть. Ковариация активов собирается из ковариации факторов — это устойчивее, чем оценивать сотни корреляций напрямую.\n\nДальше риск портфеля раскладывается по позициям и факторам, считаются VaR и Expected Shortfall, а стресс-тесты показывают потери в исторических кризисах. Нагрузки и волатильности откалиброваны по историческому поведению активов (≈2019–2024) приблизительно; SpaceX — частная компания без биржевой цены, её риск оценён по сделкам на вторичном рынке и аналогам.',
    formulas: [
      { tex: 'r = B f + \\varepsilon,\\qquad \\Sigma = B\\,\\Omega\\,B^\\top + D', caption: 'Факторная модель ковариации' },
      { tex: '\\sigma_p = \\sqrt{w^\\top \\Sigma w},\\qquad RC_i = \\frac{w_i(\\Sigma w)_i}{\\sigma_p^2}', caption: 'Вклад позиции в риск (сумма = 100%)' },
      { tex: '\\mathrm{VaR}_\\alpha = z_\\alpha\\,\\sigma_p\\sqrt h - \\mu_p h,\\quad \\mathrm{ES}_\\alpha = \\frac{\\varphi(z_\\alpha)}{1-\\alpha}\\sigma_p\\sqrt h - \\mu_p h' },
      { tex: '\\Delta V_{\\text{стресс}} = \\sum_i w_i\\,B_i^\\top \\Delta f', caption: 'Стресс-тест: шок факторов' },
    ],
    watch: 'В «Сбалансированном» пресете NVIDIA и крипта занимают ~25% капитала, но дают больше половины риска — главный инсайт риск-бюджетирования. Включите тяжёлые хвосты: VaR Монте-Карло почти не меняется, а ES растёт. В 3D-ландшафте найдите хребет максимального Sharpe и сравните с положением текущего портфеля.',
    applications: 'Риск-менеджмент фондов и банков, лимиты VaR, отчётность регулятору (Basel, UCITS), построение портфелей risk parity, стресс-тестирование ЦБ, ALM страховых компаний.',
  },
  preview(ctx, w, h, color, fg) {
    const vals = [0.48, 0.22, 0.07, 0.08, 0.05, 0.04, 0.03, 0.03]
    let x = 8
    vals.forEach((v, i) => { const bw = v * (w - 16); ctx.fillStyle = i === 0 ? color : fg; ctx.globalAlpha = i === 0 ? 0.9 : 0.25 + 0.08 * i; ctx.fillRect(x, h * 0.3, bw - 2, h * 0.16); x += bw })
    ctx.globalAlpha = 1; ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath()
    for (let i = 0; i <= 40; i++) { const t = i / 40, X = 8 + t * (w - 16), Y = h * 0.88 - Math.exp(-((t - 0.55) ** 2) / 0.02) * h * 0.32; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y) } ctx.stroke()
  },
})
