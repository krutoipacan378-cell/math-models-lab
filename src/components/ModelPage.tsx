import { useCallback, useMemo, useState, useEffect, type CSSProperties } from 'react'
import type { ModelDef, ParamValue, Params } from '../models/types'
import { defaultParams } from '../models/types'
import { categoryById, TYPE_LABEL } from '../models/categories'
import { load, save } from '../lib/storage'
import { ParamPanel } from './ParamPanel'
import { Panel } from './ui'
import { Preview } from './Preview'
import { RefreshButton } from './RefreshButton'
import { refreshNews } from '../lib/news'
import { assetById } from '../lib/assets'

/** Модели на реальных рыночных данных. */
const REAL = new Set(['asset-analysis', 'backtest', 'compare', 'portfolio-risk', 'aladdin', 'benford', 'garch'])
import { ExplanationBlock } from './Formula'
import { PathNav } from '../pages/Path'

export function ModelPage({ model }: { model: ModelDef<any> }) {
  const defaults = useMemo(() => defaultParams(model.paramsSchema), [model])
  const [params, setParamsState] = useState<Params>(() => ({ ...defaults, ...pick(load<Params>('params:' + model.id, {}), defaults) }))
  const [open, setOpen] = useState(false) // на телефоне параметры свёрнуты, чтобы результат был виден сразу
  useEffect(() => { save('params:' + model.id, params) }, [model.id, params])

  const setParam = useCallback((k: string, v: ParamValue) => setParamsState((p) => ({ ...p, [k]: v })), [])
  const setParams = useCallback((patch: Partial<Params>) => setParamsState((p) => ({ ...p, ...(patch as Params) })), [])
  const cat = categoryById[model.category], term = cat.id === 'terminal'
  const View = model.View
  const real = REAL.has(model.id) && params.mode !== 'demo' && params.mode !== 'model'

  return (
    <div className="page-dense mp" style={{ '--c': cat.color } as CSSProperties}>
      <header className="mp-head">
        <div className="min-w-0">
          <p className="mp-crumb">
            <a href={term ? '#/terminal' : '#/models'}>{term ? 'Терминал' : 'Модели'}</a>
            {!term && <><span aria-hidden>/</span><span className="inline-flex items-center gap-2"><i />{cat.name}</span></>}
          </p>
          <div className="mp-title"><h1>{model.name}</h1><p className="mp-type">Тип: {TYPE_LABEL[model.type]}</p></div>
          <p className="mp-sum">{model.summary}</p>
        </div>
        {real
          ? <div className="mp-fresh"><RefreshButton onRun={() => { const a = model.id === 'asset-analysis' ? assetById(String(params.profile)) : undefined; void refreshNews(a?.id, a?.q) }} /></div>
          : !term && <div className="mp-art" aria-hidden><Preview model={model} className="h-full" /></div>}
      </header>
      <div className="mp-grid">
        <section className={'panel mp-side' + (open ? ' is-open' : '')}>
          <div className="mp-side-h">
            <h3>Параметры</h3>
            <button type="button" className="mp-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? 'Скрыть' : 'Показать'}<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M2.5 4.5 6 8l3.5-3.5" /></svg></button>
          </div>
          <div className="mp-side-b">
            <ParamPanel schema={model.paramsSchema} params={params} onChange={setParam}
              onReset={() => setParamsState({ ...defaults })} presets={model.presets}
              onPreset={(p) => setParamsState({ ...defaults, ...p.params })} />
          </div>
        </section>
        <div className="mp-main">
          <View params={params} setParam={setParam} setParams={setParams} model={model} />
          <Panel title="Объяснение"><ExplanationBlock ex={model.explanation} /></Panel>
          <PathNav id={model.id} />
        </div>
      </div>
    </div>
  )
}

function pick(saved: Params, defaults: Params): Params {
  const out: Params = {}
  for (const k of Object.keys(defaults)) if (k in saved && typeof saved[k] === typeof defaults[k]) out[k] = saved[k]
  return out
}
