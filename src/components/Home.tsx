import { useEffect, useRef } from 'react'
import { Hero3D } from './Hero3D'
import { MODELS } from '../models/registry'
import { CATEGORIES, TYPE_LABEL, categoryById } from '../models/categories'
import { matchQuery } from '../App'
import { useTheme } from '../hooks/useTheme'
import type { ModelDef } from '../models/types'

function Preview({ model, tall }: { model: ModelDef<any>; tall?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const theme = useTheme()
  useEffect(() => {
    const c = ref.current; if (!c) return
    const w = c.clientWidth, h = c.clientHeight, dpr = window.devicePixelRatio || 1
    c.width = w * dpr; c.height = h * dpr
    const ctx = c.getContext('2d')!
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const cs = getComputedStyle(document.documentElement)
    const color = cs.getPropertyValue(categoryById[model.category].color.slice(4, -1)).trim()
    const fg = cs.getPropertyValue('--fg-3').trim()
    ctx.clearRect(0, 0, w, h)
    try {
      if (model.preview) model.preview(ctx, w, h, color, fg)
      else { ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.beginPath(); for (let x = 0; x <= w; x += 2) { const y = h / 2 + Math.sin(x / 15) * h * 0.3; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y) } ctx.stroke() }
    } catch { /* превью не критично */ }
  }, [model, theme])
  return <canvas ref={ref} className={"w-full " + (tall ? "h-40" : "h-24")} />
}

function Card({ m, i }: { m: ModelDef<any>; i: number }) {
  return (
    <a href={'#/m/' + m.id} className="group relative overflow-hidden rounded-[6px] border border-line bg-surface transition-all duration-200 hover:-translate-y-px hover:border-accent/50 ">
      <div className="relative border-b border-line bg-bg/40 px-2 py-1.5">
        <Preview model={m} />
        <span className="num absolute left-3 top-2 text-[9.5px] text-fg-3">{String(i + 1).padStart(2, '0')}</span>
      </div>
      <div className="px-3.5 py-3">
        <div className="flex items-start gap-2">
          <h3 className="text-[14px] font-medium leading-snug text-fg transition-colors group-hover:text-accent">{m.name}</h3>
          <span className="num ml-auto mt-0.5 shrink-0 rounded-[2px] border border-line px-1 py-px text-[8.5px] uppercase tracking-wider text-fg-3">{TYPE_LABEL[m.type].slice(0, 5)}</span>
        </div>
        <p className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-fg-2">{m.summary}</p>
        <div className="num mt-2.5 flex items-center text-[10px] uppercase tracking-[0.14em] text-fg-3 opacity-0 transition-opacity group-hover:opacity-100">Открыть модель <span className="ml-1 text-accent">→</span></div>
      </div>
    </a>
  )
}

const KPI = [[String(MODELS.length), 'моделей'], [String(CATEGORIES.length), 'дисциплин'], ['1M', 'симуляций за запуск'], ['0', 'серверов · данные не покидают браузер']]

export function Home({ query, setQuery }: { query: string; setQuery: (q: string) => void }) {
  const terminal = MODELS.filter((m) => m.category === 'terminal')
  return (
    <div className="mx-auto max-w-[1480px] px-3 py-8 md:px-8">
      <section className="relative mb-6 grid min-h-[540px] overflow-hidden rounded-[8px] border border-line bg-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="relative z-10 flex flex-col justify-center px-7 py-12 md:px-12">
          <div className="eyebrow mb-6 flex items-center gap-2 text-fg-3"><span className="live-dot h-1.5 w-1.5 rounded-full bg-good" />Quantitative Research Platform</div>
          <h1 className="font-display text-[40px] leading-[1.04] md:text-[54px]">Модели, на которых<br />принимают решения<span className="text-accent">.</span></h1>
          <p className="mt-6 max-w-lg text-[15px] leading-relaxed text-fg-2">{MODELS.length} моделей: деривативы, риск портфеля, Монте-Карло, динамические системы, статистика и теория игр. Расчёты в браузере, каждая модель сверена с аналитическим ответом.</p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a href="#/terminal" className="inline-flex items-center gap-2 rounded-[4px] bg-fg px-5 py-3 text-[13px] font-semibold text-bg hover:opacity-90">Открыть Терминал →</a>
            <input className="num w-full max-w-xs rounded-[4px] border border-line bg-bg px-3 py-3 text-[12.5px] outline-none placeholder:text-fg-3 focus:border-accent" placeholder="⌕  Поиск: опцион, VaR, хаос…" value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <div className="relative min-h-[320px]">
          <Hero3D className="absolute inset-0" />
          <div className="num pointer-events-none absolute bottom-4 right-5 text-right text-[10px] uppercase tracking-[0.16em] text-fg-3">IV surface · live render<br /><span className="text-fg-2">WebGL</span></div>
        </div>
      </section>
        <div className="mb-12 grid grid-cols-2 gap-px overflow-hidden rounded-[4px] border border-line [background:linear-gradient(var(--line),var(--line)),var(--surface-solid)] md:grid-cols-4">
          {KPI.map(([v, l]) => <div key={l} className="bg-[var(--surface-solid)] px-5 py-4"><div className="font-display text-[34px] leading-none">{v}</div><div className="eyebrow mt-2 text-fg-3">{l}</div></div>)}
        </div>
      {!query && terminal.length > 0 && (
        <a href="#/terminal" className="group mb-10 flex flex-wrap items-center gap-6 rounded-[8px] border border-line bg-surface px-6 py-5 transition-colors hover:border-accent">
          <div>
            <div className="eyebrow text-accent">Терминал · Risk & Analytics</div>
            <div className="font-display mt-1 text-[28px] leading-tight">Риск-аналитика институционального уровня</div>
            <div className="mt-1 text-[13px] text-fg-2">Поверхность волатильности в 3D, декомпозиция риска портфеля и стресс-тесты, глубокий анализ актива.</div>
          </div>
          <span className="num ml-auto text-[12px] uppercase tracking-[0.16em] text-accent">{terminal.length} модуля →</span>
        </a>
      )}
      {CATEGORIES.filter((c) => c.id !== 'terminal' || query).map((c) => {
        const items = MODELS.filter((m) => m.category === c.id && matchQuery(m, query))
        if (!items.length) return null
        return (
          <section key={c.id} className="mb-10">
            <h2 className="mb-4 flex items-end gap-3 border-b border-line pb-2">
              <span className="num rounded-[2px] px-1.5 py-px text-[10px] tracking-[0.1em]" style={{ color: c.color, boxShadow: `inset 0 0 0 1px ${c.color}` }}>{c.short}</span>
              <span className="font-display text-[26px] leading-none">{c.name}</span>
              <span className="num ml-auto text-[11px] text-fg-3">{String(items.length).padStart(2, '0')} моделей</span>
            </h2>
            <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {items.map((m, i) => <Card key={m.id} m={m} i={i} />)}
            </div>
          </section>
        )
      })}
      {!MODELS.some((m) => matchQuery(m, query)) && <div className="py-16 text-center text-fg-3">Ничего не найдено</div>}
      <footer className="num mt-16 flex flex-wrap gap-4 border-t border-line pt-5 text-[10.5px] uppercase tracking-[0.14em] text-fg-3">
        <span>Math Models Lab</span><span>·</span><span>Для образовательных целей. Не является инвестиционной рекомендацией.</span>
      </footer>
    </div>
  )
}

export function TerminalHome() {
  const items = MODELS.filter((m) => m.category === 'terminal')
  return (
    <div className="mx-auto max-w-[1480px] px-3 py-8 md:px-8">
      <section className="relative mb-6 grid min-h-[420px] overflow-hidden rounded-[8px] border border-line bg-surface lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="relative z-10 flex flex-col justify-center px-7 py-12 md:px-12">
          <div className="eyebrow flex items-center gap-2 text-fg-3"><span className="live-dot h-1.5 w-1.5 rounded-full bg-good" />Terminal · Risk & Analytics</div>
          <h1 className="font-display mt-5 text-[40px] leading-[1.04] md:text-[54px]">Весь риск портфеля<br />на одном экране<span className="text-accent">.</span></h1>
          <p className="mt-5 max-w-lg text-[14px] leading-relaxed text-fg-2">Факторная модель риска и стресс-сценарии, поверхность волатильности и греков в 3D, полный разбор актива с прогнозным распределением. Данные синтетические и воспроизводимы по seed.</p>
        </div>
        <div className="relative min-h-[300px]"><Hero3D variant="paths" className="absolute inset-0" /></div>
      </section>
      <div className="grid gap-4 lg:grid-cols-3">
        {items.map((m, i) => (
          <a key={m.id} href={'#/m/' + m.id} className="group overflow-hidden rounded-[8px] border border-line bg-surface transition-all hover:border-accent/60 ">
            <div className="relative border-b border-line bg-bg/50 px-3 py-2"><Preview model={m} tall /><span className="num absolute left-4 top-3 text-[10px] text-fg-3">MODULE {String(i + 1).padStart(2, '0')}</span></div>
            <div className="px-5 py-4">
              <h3 className="font-display text-[26px] leading-tight transition-colors group-hover:text-accent">{m.name}</h3>
              <p className="mt-1.5 text-[12.5px] leading-snug text-fg-2">{m.summary}</p>
              <div className="num mt-4 text-[10.5px] uppercase tracking-[0.16em] text-accent">Запустить модуль →</div>
            </div>
          </a>
        ))}
      </div>
      <p className="num mt-8 text-[10.5px] uppercase tracking-[0.14em] text-fg-3">Иллюстративные допущения. Не является инвестиционной рекомендацией.</p>
    </div>
  )
}
