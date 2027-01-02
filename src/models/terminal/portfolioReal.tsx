/**
 * «Риск портфеля» в режиме «Реальные данные»: ковариация, VaR/ES и стресс-тесты по фактической истории цен
 * (Yahoo Finance / Binance). Факторная модель осталась режимом «Модель».
 */
import { useMemo, type CSSProperties } from 'react'
import { assetById } from '../../lib/assets'
import { useSeriesMany, fmtDate, type Series } from '../../lib/marketData'
import { idxOnOrBefore, shiftDate } from '../../lib/ta'
import { Panel, CsvButton, Note, Segmented } from '../../components/ui'
import { LineChartBox } from '../../components/charts'
import { Histogram } from '../../components/CanvasCharts'
import { Surface3D } from '../../components/Surface3D'
import { MetricInfo, ML } from '../../components/MetricInfo'
import { histogram, mean, normInv, normPdf, quantile } from '../../lib/stats'
import { makeRng } from '../../lib/rng'
import { fmt, pct } from '../../lib/format'
import { Bar, Cap, CorrTable, DivBar, serie, Sq, Stats, Wait } from './parts'

export type RealPfParams = { nav: number; horizon: number; conf: number; rf: number; years: number; seed: number; metric: string; a3d: string; b3d: string }
/** Реальные кризисные периоды внутри доступной истории (данные с конца 2016 г.). */
export const REAL_STRESS = [
  { name: 'COVID-обвал', from: '2020-02-19', to: '2020-03-23' },
  { name: 'Инфляция и ставки 2022', from: '2022-01-03', to: '2022-10-12' },
  { name: 'Крипто-зима: крах FTX', from: '2022-11-07', to: '2022-11-21' },
  { name: 'Банковский кризис SVB', from: '2023-03-08', to: '2023-03-17' },
  { name: 'AI-ралли 2023', from: '2023-01-03', to: '2023-07-31' },
  { name: 'Разворот carry-trade, авг. 2024', from: '2024-07-16', to: '2024-08-05' },
  { name: 'Тарифный шок, апр. 2025', from: '2025-04-02', to: '2025-04-08' },
]
const priceOn = (s: Series, d: string) => { const i = idxOnOrBefore(s.t, d); return i < 0 ? NaN : s.c[i] }

export function RealPortfolio({ ids, w0, p, setParam }: { ids: string[]; w0: number[]; p: RealPfParams; setParam: (k: string, v: unknown) => void }) {
  const M = useSeriesMany(ids)
  if (M.loading || !M.data) return <Wait>Загрузка реальных цен {ids.length} активов…</Wait>
  return <Calc ids={ids} w0={w0} data={M.data} p={p} setParam={setParam} />
}

function Calc({ ids, w0, data, p, setParam }: { ids: string[]; w0: number[]; data: Record<string, Series | null>; p: RealPfParams; setParam: (k: string, v: unknown) => void }) {
  // активы с данными и ненулевым весом
  const all = ids.map((id, i) => ({ id, w: w0[i], s: data[id] }))
  const noData = all.filter((x) => !x.s && x.w > 0)
  const used = all.filter((x) => x.s && x.w > 0) as { id: string; w: number; s: Series }[]
  const wSum = used.reduce((a, x) => a + x.w, 0) || 1
  const W = used.map((x) => x.w / wSum)
  const cal = data.spy ?? used.find((x) => !x.s.live)?.s ?? used[0]?.s // календарь торговых дней — биржа США
  const calc = useMemo(() => {
    if (!cal || !used.length) return null
    const end = used.map((x) => x.s.last).concat(cal.last).sort()[0]
    let start = shiftDate(end, 0, 0, -p.years)
    const late = used.filter((x) => x.s.t[0] > start)
    if (late.length) start = late.map((x) => x.s.t[0]).sort().pop()!
    const dates = cal.t.filter((d) => d >= start && d <= end)
    const px = used.map((x) => dates.map((d) => priceOn(x.s, d)))
    const R = px.map((a) => a.slice(1).map((v, k) => v / a[k] - 1)) // простые дневные доходности по календарю США
    const T = dates.length - 1, n = used.length
    const mu = R.map((r) => mean(r) * 252)
    const cov = R.map((a) => R.map((b) => { const ma = mean(a), mb = mean(b); let c = 0; for (let k = 0; k < T; k++) c += (a[k] - ma) * (b[k] - mb); return (c / (T - 1)) * 252 }))
    const port = Array.from({ length: T }, (_, k) => R.reduce((acc, r, i) => acc + W[i] * r[k], 0))
    const Sw = cov.map((row) => row.reduce((acc, v, j) => acc + v * W[j], 0)), varP = W.reduce((acc, wi, i) => acc + wi * Sw[i], 0), vol = Math.sqrt(varP)
    const muP = W.reduce((acc, wi, i) => acc + wi * mu[i], 0)
    const rc = W.map((wi, i) => (wi * Sw[i]) / varP), dr = W.reduce((acc, wi, i) => acc + wi * Math.sqrt(cov[i][i]), 0) / vol
    // исторический VaR/ES на горизонте h: перекрывающиеся h-дневные доходности портфеля
    const h = p.horizon, hr: number[] = []
    for (let k = 0; k + h <= T; k++) { let g = 1; for (let j = k; j < k + h; j++) g *= 1 + port[j]; hr.push(g - 1) }
    const hs = hr.slice().sort((a, b) => a - b), q = 1 - p.conf
    const hVaR = -quantile(hs, q, true), tail = hs.slice(0, Math.max(1, Math.floor(hs.length * q))), hES = -mean(tail)
    const z = normInv(p.conf), sdH = vol * Math.sqrt(h / 252), muH = muP * (h / 252)
    const pVaR = z * sdH - muH, pES = (sdH * normPdf(z)) / (1 - p.conf) - muH
    // бутстреп реальных дней (все активы вместе — сохраняются корреляции и хвосты)
    const rng = makeRng(p.seed), N = 20000, pnl = new Array<number>(N)
    for (let s = 0; s < N; s++) { let g = 1; for (let j = 0; j < h; j++) g *= 1 + port[rng.int(T)]; pnl[s] = (g - 1) * p.nav }
    const ps = pnl.slice().sort((a, b) => a - b), bVaR = -quantile(ps, q, true), bES = -mean(ps.slice(0, Math.max(1, Math.floor(N * q))))
    // кривая капитала и просадка
    let eq = 1, peak = 1, mdd = 0
    const curve: { k: number; eq: number; dd: number }[] = [{ k: 0, eq: 1, dd: 0 }]
    port.forEach((r, k) => { eq *= 1 + r; peak = Math.max(peak, eq); const dd = eq / peak - 1; mdd = Math.min(mdd, dd); if (k % Math.max(1, Math.floor(T / 600)) === 0 || k === T - 1) curve.push({ k: k + 1, eq, dd }) })
    const years = T / 252, cagr = Math.pow(eq, 1 / years) - 1
    // стресс-тесты по фактическим ценам
    const stress = REAL_STRESS.map((sc) => {
      const per = used.map((x) => { const a = priceOn(x.s, sc.from), b = priceOn(x.s, sc.to); return x.s.t[0] > sc.from ? NaN : b / a - 1 })
      const ok = per.map(Number.isFinite), ws = W.reduce((acc, wi, i) => acc + (ok[i] ? wi : 0), 0)
      const pnl2 = ws > 0 ? per.reduce((acc, r, i) => acc + (ok[i] ? (W[i] / ws) * r : 0), 0) : NaN
      return { ...sc, per, pnl: pnl2, missing: used.filter((_, i) => !ok[i]).map((x) => x.id), cover: ws }
    })
    const corr = cov.map((row, i) => row.map((v, j) => v / Math.sqrt(cov[i][i] * cov[j][j])))
    return { dates, start: dates[0], end, late, T, mu, cov, corr, vol, muP, rc, dr, hVaR, hES, pVaR, pES, bVaR, bES, bins: histogram(pnl, 60), curve, mdd, cagr, eq, stress, n }
  }, [cal, used.map((x) => x.id + x.w).join(), p.years, p.horizon, p.conf, p.seed, p.nav]) // eslint-disable-line react-hooks/exhaustive-deps

  // 3D-ландшафт по реальной ковариации
  const ia = used.findIndex((x) => x.id === p.a3d), ib = used.findIndex((x) => x.id === p.b3d)
  const land = useMemo(() => {
    if (!calc || ia < 0 || ib < 0 || ia === ib) return null
    const xs = Array.from({ length: 26 }, (_, i) => (i / 25) * 0.8), rest = W.map((v, i) => (i === ia || i === ib ? 0 : v)), rs = rest.reduce((a, v) => a + v, 0) || 1
    const z = xs.map((y) => xs.map((x) => {
      if (x + y > 1) return NaN
      const ww = rest.map((v) => (v / rs) * (1 - x - y)); ww[ia] = x; ww[ib] = y
      const vv = Math.sqrt(ww.reduce((acc, wi, i) => acc + wi * calc.cov[i].reduce((a2, c, j) => a2 + c * ww[j], 0), 0)), m = ww.reduce((acc, wi, i) => acc + wi * calc.mu[i], 0)
      return p.metric === 'vol' ? vv : p.metric === 'ret' ? m : (m - p.rf) / vv
    }))
    return { xs, z }
  }, [calc, ia, ib, p.metric, p.rf]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!calc) return <Note tone="error">Нет активов с реальными данными и ненулевым весом.</Note>
  const money = (v: number) => (Math.abs(v) >= 1 ? '$' + fmt(v, 3) + 'M' : '$' + fmt(v * 1000, 3) + 'K')
  const sharpe = (calc.muP - p.rf) / calc.vol
  const nm = (id: string) => assetById(id)?.name ?? id, tk = (id: string) => assetById(id)?.ticker.split(' ')[0] ?? id
  const worst = calc.stress.filter((s) => Number.isFinite(s.pnl)).reduce((a, b) => (b.pnl < a.pnl ? b : a))
  const maxS = Math.max(...calc.stress.map((s) => Math.abs(s.pnl || 0)))
  const dt = (k: number) => fmtDate(calc.dates[Math.min(calc.dates.length - 1, Math.round(k))] ?? '')
  const i22 = calc.stress.findIndex((s) => s.name.startsWith('Инфляция'))
  return (
    <>
      <section className="card tm-head">
        <div className="tm-head-row">
          <div>
            <div className="tm-kick">Стоимость портфеля<MetricInfo k="pfMode" /></div>
            <div className="tm-price mt-2">{money(p.nav)}</div>
          </div>
          <dl className="tm-kpis">
            <div><dt>Доход в год, CAGR</dt><dd className={calc.cagr >= 0 ? 'text-good' : 'text-bad'}>{pct(calc.cagr, 1)}</dd></div>
            <div><dt>Позиций с данными</dt><dd>{used.length}</dd></div>
          </dl>
        </div>
        <div className="tm-strip" role="img" aria-label={'Доли: ' + used.map((x, i) => `${tk(x.id)} ${pct(W[i], 0)}`).join(', ')}>{used.map((x, i) => <span key={x.id} style={{ flexGrow: W[i] * 100, '--c': serie(i) } as CSSProperties} />)}</div>
        <div className="tm-keys">{used.map((x, i) => <span key={x.id}><Sq c={serie(i)} />{tk(x.id)}<b>{pct(W[i], 0)}</b></span>)}</div>
        <p className="tm-src mt-4">Реальные дневные цены, период {fmtDate(calc.start)} — {fmtDate(calc.end)} ({calc.T} торговых дней США){calc.late.length ? `, окно сокращено: история ${calc.late.map((x) => tk(x.id)).join(', ')} начинается позже` : ''}. Источники: Yahoo Finance, Binance (крипта). Цены крипты берутся на даты торгов США.</p>
      </section>
      {noData.length > 0 && <Note tone="warn">Нет данных: {noData.map((x) => nm(x.id)).join(', ')} — биржевых котировок нет, позиция исключена, веса остальных пропорционально пересчитаны ({pct(noData.reduce((a, x) => a + x.w, 0) / (wSum + noData.reduce((a, x) => a + x.w, 0)), 1)} капитала).</Note>}
      <Stats items={[
        { label: <ML k="pfVar">VaR {pct(p.conf, 0)}, {p.horizon}д (история)</ML>, value: money(calc.hVaR * p.nav), hint: `${pct(calc.hVaR, 2)} NAV, бутстреп ${money(calc.bVaR)}, норм. ${money(calc.pVaR * p.nav)}` },
        { label: <ML k="cvar">Expected Shortfall</ML>, value: money(calc.hES * p.nav), hint: `бутстреп ${money(calc.bES)}, норм. ${money(calc.pES * p.nav)}` },
        { label: <ML k="pfVol">Волатильность, год</ML>, value: pct(calc.vol, 2), hint: `средняя доходность ${pct(calc.muP, 2)}` },
        { label: <ML k="pfSharpe">Sharpe (история)</ML>, value: fmt(sharpe, 3), tone: sharpe > 0.5 ? 'good' : undefined, hint: `rf = ${pct(p.rf, 1)}` },
        { label: <ML k="mdd">Max drawdown</ML>, value: pct(calc.mdd, 1), tone: 'bad', hint: `CAGR ${pct(calc.cagr, 1)}` },
        { label: <ML k="pfDiv">Диверсификация</ML>, value: '×' + fmt(calc.dr, 3), hint: 'Σwσ / σ портфеля' },
        { label: <ML k="pfStress">Худший стресс</ML>, value: pct(worst.pnl, 1), tone: 'bad', hint: worst.name },
      ]} />
      <Panel title={<Cap k="pfContrib" sub="реальная ковариация">Позиции и вклад в риск</Cap>} actions={<CsvButton rows={() => used.map((x, i) => ({ asset: nm(x.id), weight: W[i], vol: Math.sqrt(calc.cov[i][i]), mean_return: calc.mu[i], risk_contribution: calc.rc[i] }))} />}>
        <div className="tm-scroll">
          <table className="tt">
            <thead><tr>
              <th>Актив</th><th className="r">Вес</th><th className="r">NAV, $M</th><th className="r">σ (факт)</th><th className="r">Доходн. (ср. год)</th><th className="rcb">Вклад в риск</th><th className="r">% риска</th><th className="r">2022 (факт)</th><th className="r">Данные на</th>
            </tr></thead>
            <tbody>{used.map((x, i) => { const v22 = i22 >= 0 ? calc.stress[i22].per[i] : NaN; return (
              <tr key={x.id}>
                <td><Sq c={serie(i)} /><span className="name">{nm(x.id)}</span></td>
                <td className="r">{pct(W[i], 1)}</td><td className="r text-fg-2">{fmt(W[i] * p.nav, 4)}</td>
                <td className="r text-fg-2">{pct(Math.sqrt(calc.cov[i][i]), 1)}</td><td className={'r ' + (calc.mu[i] >= 0 ? 'text-fg-2' : 'text-bad')}>{pct(calc.mu[i], 1)}</td>
                <td className="rcb"><Bar x={calc.rc[i] / Math.max(0.01, ...calc.rc)} c={serie(i)} /></td>
                <td className={'r ' + (calc.rc[i] > W[i] * 1.5 ? 'font-semibold text-accent' : '')}>{pct(calc.rc[i], 1)}</td>
                <td className={'r ' + (!Number.isFinite(v22) ? 'text-fg-3' : v22 < 0 ? 'text-bad' : 'text-good')}>{Number.isFinite(v22) ? pct(v22, 1) : 'нет данных'}</td>
                <td className="r text-fg-3">{fmtDate(x.s.last)}</td>
              </tr>) })}
            </tbody>
          </table>
        </div>
        <div className="tm-note">Синим выделены позиции, чья доля риска в 1,5+ раза больше доли капитала. σ и средняя доходность — по фактическим дневным доходностям за период, в годовом выражении.</div>
      </Panel>
      <div className="tm-2w">
        <Panel title={<Cap k="pfStress" sub="фактические цены">Исторические стресс-тесты</Cap>}>
          <div className="tm-rows">
            {calc.stress.map((s) => (
              <div key={s.name} className="tm-row grid-cols-[minmax(0,1fr)_64px] sm:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_64px]">
                <span className="leading-snug">{s.name}<small className="num block text-[13px] text-fg-3"><span className="sm:whitespace-nowrap">{fmtDate(s.from)} — {fmtDate(s.to)}</span>{s.missing.length > 0 && <span className="block">без {s.missing.map(tk).join(', ')}</span>}</small></span>
                <span className="order-last col-span-full sm:order-none sm:col-span-1"><DivBar x={s.pnl / (maxS || 1)} /></span>
                <span className={'num text-right font-semibold ' + (!Number.isFinite(s.pnl) ? 'text-fg-3' : s.pnl < 0 ? 'text-bad' : 'text-good')}>{Number.isFinite(s.pnl) ? `${pct(s.pnl, 1)}` : 'нет данных'}</span>
              </div>
            ))}
          </div>
          <div className="tm-note">Как изменилась бы стоимость портфеля с текущими весами за реальный период. Кризисы 2000 и 2008 — до начала данных (10 лет истории); они остались в режиме «Модель».</div>
        </Panel>
        <Panel title={<Cap sub={`${fmtDate(calc.start)} — ${fmtDate(calc.end)}`}>Кривая капитала портфеля</Cap>}>
          <LineChartBox data={calc.curve} x="k" height={310} xFmt={dt} logY legend={false} series={[{ key: 'eq', name: 'капитал (=1)', color: 'var(--market)', width: 2 }]} refY={[{ v: 1, label: '' }]} />
          <LineChartBox data={calc.curve} x="k" height={170} xFmt={dt} legend={false} series={[{ key: 'dd', name: 'просадка', color: 'var(--bad)', area: true, width: 1.2 }]} />
        </Panel>
      </div>
      <div className="tm-a">
        {land ? (
          <Panel title={<Cap sub="3D, реальная ковариация">Ландшафт риска</Cap>} actions={<Segmented value={p.metric} options={[{ value: 'sharpe', label: 'Sharpe' }, { value: 'vol', label: 'σ' }, { value: 'ret', label: 'E[r]' }]} onChange={(v) => setParam('metric', v)} />}>
            <Surface3D xs={land.xs} ys={land.xs} z={land.z} height={420} xLabel={`доля ${nm(p.a3d)}`} yLabel={`доля ${nm(p.b3d)}`} zLabel={p.metric === 'sharpe' ? 'Sharpe' : p.metric === 'vol' ? 'волатильность' : 'доходность'}
              xFmt={(v) => pct(v, 0)} yFmt={(v) => pct(v, 0)} zFmt={(v) => (p.metric === 'sharpe' ? fmt(v, 3) : pct(v, 1))} />
          </Panel>
        ) : <Note>3D-ландшафт: выберите в параметрах два разных актива с ненулевым весом и данными.</Note>}
        <Panel title={<Cap sub="бутстреп 20 000 сценариев">P&L за {p.horizon} дн.</Cap>}>
          <Histogram bins={calc.bins} height={370} xLabel="P&L, $M" refLines={[{ v: -calc.bVaR, label: `VaR ${pct(p.conf, 0)}` }, { v: -calc.bES, label: 'ES' }]} />
          <div className="tm-note">20 000 сценариев из реальных дней. Случайно выбираются целые реальные дни (все активы вместе) — сохраняются фактические корреляции и толстые хвосты.</div>
        </Panel>
      </div>
      <Panel title={<Cap k="cmpCorr" sub="фактические дневные доходности">Корреляции</Cap>}>
        <CorrTable names={used.map((x) => tk(x.id))} C={calc.corr} title={(i, j) => `${nm(used[i].id)} / ${nm(used[j].id)}`} />
      </Panel>
    </>
  )
}
