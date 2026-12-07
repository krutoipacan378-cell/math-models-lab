import { useEffect, useMemo, useState } from 'react'
import { Panel, Segmented, Button } from './ui'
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

const DOT = { 1: '🟢', 0: '⚪', [-1]: '🔴' } as Record<number, string>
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

  return (
    <Panel title={`Разбор новостей · ${name}`} actions={<Segmented value={lang} onChange={setLang} options={[{ value: 'en', label: 'Оригинал' }, { value: 'ru', label: 'Перевод' }]} />}>
      {/* состояние моделей */}
      {!ai.enabled ? (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-[6px] border border-line bg-surface-2 p-3 text-[12.5px] text-fg-2">
          <span>Перевод и оценка делаются нейросетями прямо в браузере. Нужно один раз скачать модели (~230 МБ).</span>
          <Button onClick={enableNewsAI}>Скачать и включить</Button>
        </div>
      ) : ai.stage === 'error' ? (
        <div className="mb-3 rounded-[6px] border border-line bg-surface-2 p-3 text-[12.5px] text-bad">Модели не загрузились: {ai.error}</div>
      ) : ai.stage !== 'ready' && pending > 0 ? (
        <div className="mb-3 rounded-[6px] border border-line bg-surface-2 p-3 text-[12px] text-fg-2">
          <div className="mb-1.5 flex justify-between"><span>Загрузка моделей {ai.model ? `· ${ai.model}` : ''} (FinBERT + opus-mt-en-ru, один раз, потом из кэша)</span><span className="num">{ai.total ? `${mb(ai.loaded)} / ${mb(ai.total)} МБ · ${pct}%` : 'подготовка…'}</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-line"><div className="h-full bg-accent transition-[width]" style={{ width: `${pct}%` }} /></div>
        </div>
      ) : null}

      {/* сводка */}
      {done.length > 0 && (
        <div className="mb-3 grid grid-cols-[1fr_auto] items-center gap-3 rounded-[6px] border border-line bg-surface-2 p-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.08em] text-fg-3">Взвешенный новостной фон</div>
            <div className="mt-1 text-[15px] font-semibold" style={{ color: bg.value > 0.2 ? 'var(--good)' : bg.value < -0.2 ? 'var(--bad)' : 'var(--fg)' }}>
              {bg.value > 0.2 ? '🟢 Позитивный' : bg.value < -0.2 ? '🔴 Негативный' : '⚪ Нейтральный'} <span className="num text-[12px] text-fg-3">{bg.value >= 0 ? '+' : ''}{bg.value.toFixed(2)}</span>
            </div>
            <div className="relative mt-2 h-1.5 rounded-full" style={{ background: 'linear-gradient(90deg, var(--bad), var(--line) 50%, var(--good))' }}>
              <div className="absolute -top-1 h-3.5 w-1 rounded bg-fg" style={{ left: `calc(${((bg.value + 1) / 2) * 100}% - 2px)` }} />
            </div>
          </div>
          <div className="num text-right text-[12px] leading-relaxed text-fg-2">🟢 {bg.pos}<br />⚪ {bg.neu}<br />🔴 {bg.neg}</div>
        </div>
      )}

      {relevant.length ? (
        <ul className="divide-y divide-line">
          {scored.map(({ n, r, s }) => (
            <li key={n.id} className="py-2.5">
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 w-5 flex-none text-center text-[13px]" title={s ? TONE[s.dir] : 'оценивается'}>{s ? DOT[s.dir] : '…'}</span>
                <div className="min-w-0 flex-1">
                  <a href={n.url} target="_blank" rel="noopener noreferrer" className="text-[13px] leading-snug hover:text-accent">{lang === 'ru' && r?.ru ? r.ru : n.title}</a>
                  <div className="num mt-0.5 flex flex-wrap gap-x-3 text-[10.5px] text-fg-3"><span>{timeAgo(n.time)}</span><span>{n.source}</span>{s && <span>{s.event.label}</span>}</div>
                  {series && (() => { const rc = realityCheck(series, n.time); return (
                    <div className="num mt-1 flex flex-wrap items-center gap-x-3 text-[11px]" data-testid="reality">
                      <span className="text-fg-3">Проверка на реальности<MetricInfo k="reality" />:</span>
                      {rc ? <>
                        <span>1 день: <b className={Number.isFinite(rc.d1) ? (rc.d1 >= 0 ? 'text-good' : 'text-bad') : 'font-normal text-fg-3'}>{fmtMove(rc.d1)}</b></span>
                        <span>3 дня: <b className={Number.isFinite(rc.d3) ? (rc.d3 >= 0 ? 'text-good' : 'text-bad') : 'font-normal text-fg-3'}>{fmtMove(rc.d3)}</b></span>
                        {s && s.dir !== 0 && Number.isFinite(rc.d1) && <span className="text-fg-3">{Math.sign(rc.d1) === s.dir ? '✓ цена пошла в сторону оценки' : '✗ цена пошла против оценки'}</span>}
                        <span className="text-fg-3">от закрытия {rc.base}</span>
                      </> : <span className="text-fg-3">нет цен на дату публикации</span>}
                    </div>) })()}
                  {s && (
                    <>
                      <div className="mt-1.5 flex items-center gap-2">
                        <span className="text-[10.5px] text-fg-3">Сила</span>
                        <div className="flex gap-[2px]">{Array.from({ length: 10 }, (_, i) => <span key={i} className="h-2 w-3 rounded-[1px]" style={{ background: i < s.strength ? BAR[s.dir] : 'var(--line)' }} />)}</div>
                        <span className="num text-[11px] text-fg-2">{s.strength}/10</span>
                        <button className="ml-auto text-[10.5px] text-accent hover:underline" onClick={() => setOpen(open === n.id ? null : n.id)}>{open === n.id ? 'скрыть' : 'почему?'}</button>
                      </div>
                      <div className="mt-1 text-[11.5px] text-fg-3">{s.quote ? <>Цитата: <span className="italic text-fg-2">«{s.quote}»</span></> : <>Оценка модели</>}</div>
                      {open === n.id && <div className="mt-1 rounded-[4px] bg-surface-2 p-2 text-[11px] leading-snug text-fg-3">{s.why}</div>}
                    </>
                  )}
                </div>
              </div>
            </li>
          ))}
          {relevant.length > limit && <li className="pt-2"><button type="button" className="text-[12px] text-accent hover:underline" onClick={() => setLimit(limit + 12)}>Разобрать ещё {Math.min(12, relevant.length - limit)} из {relevant.length - limit} (нейросеть нагружает процессор)</button></li>}
        </ul>
      ) : (
        <div className="py-2 text-[12.5px] text-fg-3">{news.running ? 'Сканер ещё собирает новости…' : 'Релевантных новостей по активу нет.'}</div>
      )}

      {hidden.length > 0 && (
        <div className="mt-2 border-t border-line pt-2 text-[12px]">
          <button className="text-fg-3 hover:text-fg" onClick={() => setShowHidden(!showHidden)}>{showHidden ? '▾' : '▸'} Скрыто: {hidden.length} нерелевантных</button>
          {showHidden && <ul className="mt-1 space-y-1">{hidden.map((n: NewsItem & { id: string }) => <li key={n.id}><a href={n.url} target="_blank" rel="noopener noreferrer" className="text-[12px] text-fg-3 hover:text-accent">{n.title} <span className="num text-[10.5px]">· {n.source}</span></a></li>)}</ul>}
        </div>
      )}
      <div className="mt-3 text-[10.5px] text-fg-3">Автоматическая оценка, не является инвестиционной рекомендацией.</div>
    </Panel>
  )
}
