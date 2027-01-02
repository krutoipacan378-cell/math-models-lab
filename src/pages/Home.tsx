import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { ModelCard } from '../components/Preview'
import { Panel, StatsCard } from '../components/ui'
import { GROUP_LABEL, REGISTRY, type AssetGroup, type RegistryAsset } from '../lib/assets'
import { NEWS_TARGETS, timeAgo, useNews } from '../lib/news'
import { CATEGORIES } from '../models/categories'
import { MODELS } from '../models/registry'
import { change, hName, loadHist, MODEL_NAME, modeOf, money, NoForecast, pc, setAsset, spc, useHist, when, type Hist } from '../quant/data'
import type { ModelId } from '../quant/engine'
import { Fan } from '../quant/Fan'
import { AssetPicker, horizonItems, hstat, Seg, strength, useChoice, useSeen } from '../quant/ui'
import { cut, forecast, useForecast } from '../quant/useForecast'
import { matchQuery } from '../shell/Side'
import { Market } from './Market'

const Terrain3D = lazy(() => import('../components/Terrain3D'))

/** «1 модель», «3 модели», «25 моделей». */
export const plural = (n: number, a: string, b: string, c: string) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c}`

function Hero() {
  const c = useChoice(), { a, mode, H, model, stat } = c, { data: h, error, loading, reload } = useHist(a.id, 15000)
  const { f, error: ferr, busy } = useForecast(c.ready ? h : null, { model, H, N: 4096, W: 560, R: 320, back: mode.kind === 'crypto' ? 48 : 60 })
  const ch = h ? change(h) : 0, p = f?.sum.pUp ?? 0.5, up = p >= 0.5, px = (x: number) => money(h!.c[h!.c.length - 1] * Math.exp(x)), ms = hstat(stat, H)?.m[model]
  return (
    <section className="card hero">
      <div className="hero-text">
        <h1 className="sr-only">ERGODIC: обзор платформы</h1>
        <div className="flex flex-wrap items-center gap-3"><AssetPicker className="text-[17px]" />{mode.horizons.length > 1 && <Seg label="Срок" value={H} set={c.setH} items={horizonItems(a)} />}</div>
        {h ? <>
          <p className="hero-num mt-6">{money(h.price)}<small> $</small></p>
          <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px] text-fg-2"><span className={'pill ' + (ch >= 0 ? 'is-good' : 'is-bad')}>{spc(ch)}</span>{mode.kind === 'crypto' ? 'за сутки' : `за день, закрытие ${when(mode, h.t[h.t.length - 1])}`}</p>
        </> : <p className="mt-8 text-[17px] text-fg-2">{error || (loading ? 'Загружаем цену.' : 'Нет данных.')}</p>}
        {(error && !h || ferr) && <p className="mt-4 text-[15px] text-fg-2">{ferr} <button type="button" className="btn mt-2" onClick={reload}>Загрузить заново</button></p>}
        {f && h && <div className={'mt-8 transition-opacity ' + (busy ? 'opacity-60' : '')}>
          <p className="text-[26px] font-semibold leading-tight tracking-[-0.02em]">{up ? 'Вверх' : 'Вниз'} с вероятностью {pc(up ? p : 1 - p, 0)}</p>
          <p className="mt-1.5 text-[15px] text-fg-2">{strength(p)} Срок {hName(mode, H)}, модель {MODEL_NAME[model]}.</p>
          <div className="odds mt-4" role="img" aria-label={`Вверх ${pc(p, 0)}, вниз ${pc(1 - p, 0)}`}><span style={{ flexGrow: 1 - p }} /><span style={{ flexGrow: p }} /></div>
          <p className="mt-4 text-[15px] leading-relaxed text-fg-2">В восьми случаях из десяти цена окажется между <b className="font-semibold text-fg">{px(f.sum.q[1])}</b> и <b className="font-semibold text-fg">{px(f.sum.q[5])}</b>.{ms ? ` На истории такой интервал сбывался в ${pc(ms.cov[1].k, 0)} случаев.` : ''}</p>
          <p className="mt-6 flex flex-wrap gap-2.5"><a className="btn btn-main px-5!" href="#/forecast">Открыть прогноз</a><a className="btn" href={'#/analyze/' + a.id}>Анализ {a.ticker}</a></p>
        </div>}
      </div>
      <div className="hero-art">
        {f && <Suspense fallback={null}><Terrain3D f={f} className="absolute inset-0 min-[1360px]:-left-24" /></Suspense>}
        {f && <p className="hero-cap">По ширине цена, вглубь время. Чем выше рельеф, тем больше из {f.sum.N.toLocaleString('ru-RU')} посчитанных путей проходит рядом.</p>}
      </div>
    </section>
  )
}

function News() {
  const news = useNews(), label = (a: string) => NEWS_TARGETS.find((t) => t.asset === a)?.label ?? a
  return (
    <Panel title="Новости" className="newsbox" bodyClass="newsbox-b" actions={<span className="text-[13px] text-fg-3">{news.running ? `${news.done} из ${news.total}` : news.items.length || ''}</span>}>
      {news.items.length ? <ul>{news.items.slice(0, 40).map((n, i) => (
        <li key={n.asset + n.url + i}><a href={n.url} target="_blank" rel="noopener noreferrer" className="news">
          <span className="text-[13px] text-fg-3"><b className="font-semibold text-accent">{label(n.asset)}</b> {n.source}, {timeAgo(n.time)}</span><span className="text-[14.5px] leading-snug">{n.title}</span></a></li>
      ))}</ul> : <p className="text-[14px] text-fg-3">{news.running ? 'Источники ещё отвечают.' : 'Нет данных: источники новостей не ответили.'}</p>}
    </Panel>
  )
}

/** Прошлый прогноз, который уже закончился: считаем заново по данным того момента и кладём поверх случившееся. */
function LastClosed({ h, model, H }: { h: Hist; model: ModelId; H: number }) {
  const past = useMemo(() => cut(h, H), [h.id, h.t[h.t.length - 1], H]) // eslint-disable-line react-hooks/exhaustive-deps
  const { f } = useForecast(past, { model, H, N: 4096, W: 560, R: 320, back: 24 })
  if (!f) return <p className="text-fg-2">Считаем пути.</p>
  const n = h.c.length, act = h.c.slice(n - H), s0 = f.h.c[f.h.c.length - 1], x = Math.log(act[H - 1] / s0), q = f.sum.q, up = f.sum.pUp >= 0.5
  const where = x >= q[2] && x <= q[4] ? 'в середину веера, где ждали половину путей' : x >= q[1] && x <= q[5] ? 'внутрь интервала 80 %' : x >= q[0] && x <= q[6] ? 'в край веера: за пределы 80 %, но внутри 95 %' : 'за пределы интервала 95 %. Такое бывает в одном случае из двадцати'
  return <>
    <p className="max-w-[72ch] text-[16px] leading-relaxed">{when(h.mode, h.t[n - 1 - H])} модель ставила на {up ? 'рост' : 'падение'} с вероятностью {pc(up ? f.sum.pUp : 1 - f.sum.pUp, 0)}. Цена {x >= 0 ? 'выросла' : 'упала'} на {pc(Math.abs(Math.expm1(x)), 2)} и попала {where}.</p>
    <Fan f={f} actual={act} compact share={0.6} className="is-compact mt-4" />
  </>
}
function Past() {
  const { a, H, model, stat } = useChoice(), { data: h } = useHist(a.id, 15000), hs = hstat(stat, H), ms = hs?.m[model]
  if (!h || h.c.length <= H + 120) return null
  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
      <Panel title={`Прошлый прогноз: ${a.name}`}><LastClosed h={h} model={model} H={H} /></Panel>
      <div className="grid gap-4">
        {ms ? <StatsCard cols={1} items={[
          { label: 'Угадано направление', value: pc(ms.hit), hint: 'монетка угадывает 50 %' },
          { label: 'Попаданий в интервал 80 %', value: pc(ms.cov[1].k), hint: 'чем ближе к 80, тем честнее интервал' },
          { label: 'Прогнозов на истории', value: hs!.n.toLocaleString('ru-RU'), hint: `${a.name}, ${hName(h.mode, H)}` },
        ]} /> : <Panel title="Проверка на истории"><p className="text-[14.5px] text-fg-2">Нет данных: {stat?.skip ?? 'для этого актива проверки нет'}.</p></Panel>}
        <a className="btn" href="#/check">Насколько этому верить</a>
      </div>
    </div>
  )
}

/** Все модели одной сеткой с фильтром по разделам. gone: пришли по ссылке на удалённую модель. */
export function Catalog({ gone, inside }: { gone?: boolean; inside?: boolean }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState('all'), lab = MODELS.filter((m) => m.category !== 'terminal' || !inside), H2 = inside ? 'h2' : 'h1'
  const found = lab.filter((m) => (cat === 'all' || m.category === cat) && (!q.trim() || matchQuery(m, q)))
  return (
    <section>
      {gone && <p role="status" className="mb-5 rounded-xl border border-line bg-surface px-4 py-3">Этой модели больше нет. Ниже всё, что осталось.</p>}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><H2 className="text-[26px] leading-tight md:text-[30px]">{plural(lab.length, 'модель', 'модели', 'моделей')} с ползунками</H2><p className="mt-1.5 max-w-[64ch] text-[15px] text-fg-2">Меняй параметры и смотри, что получится. Считается в браузере, результат сверяется с точной формулой.</p></div>
        <div className="flex w-full flex-wrap gap-2.5 sm:w-auto"><a className="btn" href="#/path">Пройти по порядку</a><input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Поиск модели" placeholder="Найти: опцион, VaR, Марков" className="field w-full sm:w-[300px]" /></div>
      </div>
      <div className="mb-4 mt-5 flex flex-wrap gap-2" role="group" aria-label="Раздел">
        <button type="button" className="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>Все</button>
        {CATEGORIES.map((c) => { const n = lab.filter((m) => m.category === c.id).length; return n ? <button key={c.id} type="button" className="chip" aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? 'all' : c.id)}><i className="h-2 w-2 rounded-[3px]" style={{ background: c.color }} />{c.name}<span className="text-fg-3">{n}</span></button> : null })}
      </div>
      <div className="mgrid">{found.map((m) => <ModelCard key={m.id} m={m} />)}</div>
      {!found.length && <p className="mt-10 text-[16px] text-fg-2">По запросу «{q}» ничего нет.</p>}
    </section>
  )
}

export function Home() {
  const c = useChoice(), terminal = MODELS.filter((m) => m.category === 'terminal')
  return (
    <div className="page-dense grid gap-4">
      <Hero />
      <div className="mk-row"><Market stats={c.stats} ready={c.ready} /><News /></div>
      <Past />
      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3"><h2 className="text-[26px] leading-tight md:text-[30px]">Терминал</h2><a className="btn" href="#/terminal">Все модули</a></div>
        <div className="mgrid is-big">{terminal.map((m) => <ModelCard key={m.id} m={m} big />)}</div>
      </section>
      <div className="mt-10"><Catalog inside /></div>
    </div>
  )
}
