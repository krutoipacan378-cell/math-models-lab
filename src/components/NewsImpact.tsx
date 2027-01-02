import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Panel, Segmented, Button, Note } from './ui'
import { useNews, timeAgo, type NewsItem } from '../lib/news'
import { autoEnable, enableNewsAI, requestAnalysis, useNewsAI } from '../lib/newsAI'
import { background, isRelevant, newsId, score, type Scored } from '../lib/newsScore'
import type { Series } from '../lib/marketData'
import { MetricInfo } from './MetricInfo'

/** Время закрытия каждого торгового дня (UTC, мс) — считается один раз на ряд. */
const closeCache = new WeakMap<Series, Float64Array>()
function closeTimes(s: Series) {
  let a = closeCache.get(s)
  if (!a) {
    const crypto = s.live || s.symbol.endsWith('-USD') || s.source.startsWith('CoinGecko'), off = (crypto ? 24 : 21) * 3600000
    a = new Float64Array(s.t.length); for (let i = 0; i < s.t.length; i++) a[i] = Date.parse(s.t[i] + 'T00:00:00Z') + off
    closeCache.set(s, a)
  }
  return a
}
/** «Проверка на реальности»: изменение цены через 1 и 3 торговых дня после публикации (от последнего закрытия до неё). */
export function realityCheck(s: Series, pub: number) {
  const ms = closeTimes(s), closeMs = (i: number) => ms[i]
  let lo = 0, hi = s.t.length - 1, base = -1
  while (lo <= hi) { const m = (lo + hi) >> 1; if (closeMs(m) <= pub) { base = m; lo = m + 1 } else hi = m - 1 }
  if (base < 0) return null
  const mv = (k: number) => (base + k < s.c.length && closeMs(base + k) <= Date.now() ? s.c[base + k] / s.c[base] - 1 : NaN)
  return { base: s.t[base], d1: mv(1), d3: mv(3) }
}
const fmtMove = (v: number) => (Number.isFinite(v) ? (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%' : 'ждём данных')

const PILL = { 1: ' is-good', 0: '', [-1]: ' is-bad' } as Record<number, string>
const TONE = { 1: 'позитив', 0: 'нейтрально', [-1]: 'негатив' } as Record<number, string>
const BAR = { 1: 'var(--good)', 0: 'var(--fg-3)', [-1]: 'var(--bad)' } as Record<number, string>
const mb = (b: number) => (b / 1e6).toFixed(0)

/**
 * Разбор новостей по активу: фильтр нерелевантного, перевод EN→RU, тональность FinBERT,
 * сила влияния 1–10 (веса — в lib/newsWeights.ts), сводный фон. Всё считается в браузере.
 */
export function NewsImpact({ asset, name, kw, series }: { asset: string; name: string; kw: RegExp; series?: Series | null }) {
  const news = useNews(), ai = useNewsAI()
  const [lang, setLang] = useState<'ru' | 'en'>('ru')
  const [showHidden, setShowHidden] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const all = useMemo(() => news.items.filter((n) => n.asset === asset).map((n) => ({ ...n, id: newsId(n.title, n.url) })), [news.items, asset])
  const relevant = all.filter((n) => isRelevant(n.title, n.source)), hidden = all.filter((n) => !isRelevant(n.title, n.source))
  useEffect(() => { if (!ai.enabled && autoEnable()) enableNewsAI() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [limit, setLimit] = useState(12)
  const queue = relevant.slice(0, limit) // разбираем по 12 самых свежих: нейросеть тяжёлая
  useEffect(() => { if (queue.length) requestAnalysis(queue.map((n) => ({ id: n.id, title: n.title }))) }, [queue.map((n) => n.id).join(), ai.enabled]) // eslint-disable-line react-hooks/exhaustive-deps

  const scored = queue.map((n) => ({ n, r: ai.results[n.id], s: ai.results[n.id] ? score(n.title, n.source, ai.results[n.id], kw) : null }))
  const done = scored.filter((x) => x.s).map((x) => x.s!) as Scored[]
  const bg = background(done)
  const pct = ai.total ? Math.round((ai.loaded / ai.total) * 100) : 0
  const pending = scored.length - done.length

  const move = (v: number) => <b className={Number.isFinite(v) ? 'font-semibold ' + (v >= 0 ? 'text-good' : 'text-bad') : 'font-normal'}>{fmtMove(v)}</b>
  return (
    <Panel title={<span>Разбор новостей<span className="tm-sub">{name}</span></span>} actions={<Segmented value={lang} onChange={setLang} options={[{ value: 'en', label: 'Оригинал' }, { value: 'ru', label: 'Перевод' }]} />}>
      {/* состояние моделей */}
      {!ai.enabled ? (
        <div className="tm-plate mb-3 flex flex-wrap items-center justify-between gap-3 text-[14px] text-fg-2">
          <span className="min-w-0 flex-1 basis-[260px]">Перевод и оценка делаются нейросетями прямо в браузере. Нужно один раз скачать модели (~230 МБ).</span>
          <Button variant="primary" onClick={enableNewsAI}>Скачать и включить</Button>
        </div>
      ) : ai.stage === 'error' ? (
        <div className="mb-3"><Note tone="error">Модели не загрузились: {ai.error}</Note></div>
      ) : ai.stage !== 'ready' && pending > 0 ? (
        <div className="tm-plate mb-3 text-[14px] text-fg-2">
          <div className="mb-2.5 flex flex-wrap justify-between gap-x-4"><span>Загрузка моделей {ai.model ? `· ${ai.model}` : ''} (FinBERT + opus-mt-en-ru, один раз, потом из кэша)</span><span className="num text-fg">{ai.total ? `${mb(ai.loaded)} / ${mb(ai.total)} МБ, ${pct}%` : 'подготовка…'}</span></div>
          <span className="tm-bar"><i className="transition-[width]" style={{ width: `${pct}%` }} /></span>
        </div>
      ) : null}

      {/* сводка */}
      {done.length > 0 && (
        <div className="tm-plate ni-sum">
          <div>
            <div className="text-[13.5px] text-fg-2">Взвешенный новостной фон</div>
            <div className="mt-1 text-[21px] font-semibold tracking-[-0.02em]" style={{ color: bg.value > 0.2 ? 'var(--good)' : bg.value < -0.2 ? 'var(--bad)' : 'var(--fg)' }}>
              {bg.value > 0.2 ? 'Позитивный' : bg.value < -0.2 ? 'Негативный' : 'Нейтральный'} <span className="num ml-1 text-[15px] font-medium text-fg-2">{bg.value >= 0 ? '+' : ''}{bg.value.toFixed(2)}</span>
            </div>
            <div className="ni-scale"><i style={{ left: `${((bg.value + 1) / 2) * 100}%` }} /></div>
          </div>
          <div className="num flex flex-wrap gap-2"><span className="tm-tag is-good m-0!">позитив {bg.pos}</span><span className="tm-tag m-0!">нейтрально {bg.neu}</span><span className="tm-tag is-bad m-0!">негатив {bg.neg}</span></div>
        </div>
      )}

      {relevant.length ? (
        <>
          <ul className="ni-list">
            {scored.map(({ n, r, s }) => (
              <li key={n.id}>
                <span className={'tm-tag' + (s ? PILL[s.dir] : '')}>{s ? TONE[s.dir] : 'ждёт оценки'}</span>
                <div className="min-w-0">
                  <a href={n.url} target="_blank" rel="noopener noreferrer" className="text-[14.5px] font-medium leading-snug hover:text-accent">{lang === 'ru' && r?.ru ? r.ru : n.title}</a>
                  <div className="ni-meta"><span>{timeAgo(n.time)}</span><span>{n.source}</span>{s && <span>{s.event.label}</span>}{s && !s.quote && <span>Оценка модели</span>}
                    {s && <span className="inline-flex items-center gap-2">Сила <span className="ni-pow" style={{ '--c': BAR[s.dir] } as CSSProperties}>{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < s.strength ? 'on' : undefined} />)}</span><b className="font-semibold text-fg-2">{s.strength}/10</b></span>}
                    {s && <button type="button" className="tm-act -my-1" aria-expanded={open === n.id} onClick={() => setOpen(open === n.id ? null : n.id)}>{open === n.id ? 'Скрыть' : 'Почему?'}</button>}
                  </div>
                  {series && (() => { const rc = realityCheck(series, n.time); return (
                    <div className="ni-meta" data-testid="reality">
                      <span>Проверка на реальности<MetricInfo k="reality" />:</span>
                      {rc ? <>
                        <span>1 день {move(rc.d1)}</span>
                        <span>3 дня {move(rc.d3)}</span>
                        {s && s.dir !== 0 && Number.isFinite(rc.d1) && <span className={Math.sign(rc.d1) === s.dir ? 'text-good' : 'text-bad'}>{Math.sign(rc.d1) === s.dir ? 'цена пошла в сторону оценки' : 'цена пошла против оценки'}</span>}
                        <span>от закрытия {rc.base}</span>
                      </> : <span>нет цен на дату публикации</span>}
                    </div>) })()}
                  {s?.quote && <div className="mt-1.5 text-[13.5px] leading-snug text-fg-3">Цитата: <span className="text-fg-2">«{s.quote}»</span></div>}
                  {s && open === n.id && <div className="tm-plate mt-2.5 text-[13.5px] leading-relaxed text-fg-2">{s.why}</div>}
                </div>
              </li>
            ))}
          </ul>
          {relevant.length > limit && <button type="button" className="btn mt-2" onClick={() => setLimit(limit + 12)}>Разобрать ещё {Math.min(12, relevant.length - limit)} из {relevant.length - limit} (нейросеть нагружает процессор)</button>}
        </>
      ) : (
        <div className="tm-wait">{news.running ? 'Сканер ещё собирает новости…' : 'Релевантных новостей по активу нет.'}</div>
      )}

      {hidden.length > 0 && (
        <div className="mt-3 border-t border-line pt-3">
          <button type="button" className="btn btn-ghost -ml-3.5" aria-expanded={showHidden} onClick={() => setShowHidden(!showHidden)}>Скрыто: {hidden.length} нерелевантных<span className="text-fg-3">{showHidden ? 'свернуть' : 'показать'}</span></button>
          {showHidden && <ul className="mt-2 grid gap-2">{hidden.map((n: NewsItem & { id: string }) => <li key={n.id}><a href={n.url} target="_blank" rel="noopener noreferrer" className="text-[13.5px] leading-snug text-fg-2 hover:text-accent">{n.title} <span className="ml-1 text-fg-3">{n.source}</span></a></li>)}</ul>}
        </div>
      )}
      <div className="tm-note">Автоматическая оценка, не является инвестиционной рекомендацией.</div>
    </Panel>
  )
}
