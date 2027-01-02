import { lazy, Suspense } from 'react'
import { ModelCard } from '../components/Preview'
import { MODELS } from '../models/registry'
import { useChoice } from '../quant/ui'
import { useHist } from '../quant/data'
import { useForecast } from '../quant/useForecast'
import { plural } from './Home'

const Terrain3D = lazy(() => import('../components/Terrain3D'))

export function TerminalHome() {
  const items = MODELS.filter((m) => m.category === 'terminal'), c = useChoice(), { data: h } = useHist(c.a.id)
  const { f } = useForecast(c.ready ? h : null, { model: c.model, H: c.H, N: 4096, W: 560, R: 320, back: 48 })
  return (
    <div className="page-dense">
      <section className="card hero is-short">
        <div className="hero-text">
          <h1 className="display-1">Весь риск портфеля на одном экране</h1>
          <p className="mt-5 max-w-[52ch] text-[16px] leading-relaxed text-fg-2">{plural(items.length, 'модуль', 'модуля', 'модулей')} на реальных ценах Yahoo Finance и Binance. Где расчёт идёт на синтетике или допущениях, это подписано.</p>
          <p className="mt-7 flex flex-wrap gap-2.5"><a className="btn btn-main px-5!" href="#/m/aladdin">Открыть Мини-Aladdin</a><a className="btn" href="#/m/backtest">Бэктест стратегий</a></p>
        </div>
        <div className="hero-art">{f && <Suspense fallback={null}><Terrain3D f={f} className="absolute inset-0 min-[1360px]:-left-24" /></Suspense>}{f && <p className="hero-cap">Куда может уйти {c.a.name}: рельеф посчитанных путей.</p>}</div>
      </section>
      <div className="mgrid is-big mt-4">{items.map((m) => <ModelCard key={m.id} m={m} big />)}</div>
    </div>
  )
}
