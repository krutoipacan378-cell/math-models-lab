import { ModelCard } from '../components/Preview'
import { MODELS } from '../models/registry'
import { plural } from './Home'
import { CorrMap, RiskTable, useRisk } from './RiskMap'

/** Терминал: связи рынка и риск каждого актива сразу на входе, ниже модули. */
export function TerminalHome() {
  const items = MODELS.filter((m) => m.category === 'terminal'), { risk, loading } = useRisk()
  return (
    <div className="page-dense grid gap-4">
      <section className="card risk-top">
        <div className="risk-text">
          <h1 className="text-[30px] leading-tight md:text-[34px]">Терминал</h1>
          <p className="mt-3 max-w-[48ch] text-[15.5px] leading-relaxed text-fg-2">{plural(items.length, 'модуль', 'модуля', 'модулей')} на реальных ценах Yahoo Finance и Binance. Где расчёт идёт на синтетике или допущениях, это подписано.</p>
          <p className="mt-5 flex flex-wrap gap-2.5"><a className="btn btn-main px-5!" href="#/m/aladdin">Собрать портфель</a><a className="btn" href="#/m/backtest">Бэктест</a></p>
          {risk && <dl className="risk-facts">{risk.facts.map(([a, b]) => <div key={a + b}><dt>{a}</dt><dd>{b}</dd></div>)}</dl>}
        </div>
        <div className="risk-map"><h2 className="mb-1 text-[15.5px]">Кто с кем ходит за последний год</h2>{risk ? <CorrMap k={risk} /> : <p className="grid min-h-[420px] place-items-center text-fg-2" role="status">{loading ? 'Загружаем цены всех активов.' : 'Нет данных: цены не загрузились.'}</p>}</div>
      </section>
      <div className="mgrid is-big">{items.map((m) => <ModelCard key={m.id} m={m} big />)}</div>
      {risk && <RiskTable k={risk} />}
    </div>
  )
}
