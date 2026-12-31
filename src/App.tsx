import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { MODELS, modelById } from './models/registry'
import { CATEGORIES, TYPE_LABEL, categoryById } from './models/categories'
import { setTheme, useTheme } from './hooks/useTheme'
import { ModelPage } from './components/ModelPage'
import { Home, TerminalHome } from './components/Home'
import type { ModelDef } from './models/types'
import { NEWS_TARGETS, startNewsScan, timeAgo, useNews } from './lib/news'

// раздел Alt Data грузится отдельным чанком (карта MapLibre и т.п. не утяжеляют остальной сайт)
const AltApp = lazy(() => import('./alt/AltApp'))
// «Анализ»: живая проверка актива по кнопке
const Analyze = lazy(() => import('./analyze/Analyze'))

function useHashRoute() {
  const get = () => window.location.hash.replace(/^#\/?/, '')
  const [route, setRoute] = useState(get)
  useEffect(() => {
    const on = () => { setRoute(get()); window.scrollTo(0, 0) }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return route
}

export const matchQuery = (m: ModelDef<any>, q: string) => {
  if (!q) return true
  const s = (m.name + ' ' + m.summary + ' ' + categoryById[m.category].name + ' ' + TYPE_LABEL[m.type] + ' ' + m.id).toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => s.includes(w))
}

function ModelList({ activeId, query, onNavigate }: { activeId?: string; query: string; onNavigate?: () => void }) {
  return (
    <nav className="space-y-4">
      {CATEGORIES.map((c) => {
        const items = MODELS.filter((m) => m.category === c.id && matchQuery(m, query))
        if (!items.length) return null
        return (
          <div key={c.id}>
            <div className="mb-1 flex items-center gap-2 px-2 text-[9.5px] font-medium uppercase tracking-[0.18em] text-fg-3">
              <span className="num rounded-[2px] px-1 py-px text-[9px] tracking-[0.08em]" style={{ color: c.color, boxShadow: `inset 0 0 0 1px ${c.color}` }}>{c.short}</span>
              <span className="truncate">{c.name}</span>
              <span className="num ml-auto text-fg-3/70">{items.length}</span>
            </div>
            <ul>
              {items.map((m) => {
                const active = m.id === activeId
                return (
                  <li key={m.id}>
                    <a href={'#/m/' + m.id} onClick={onNavigate}
                      className={'group flex items-center gap-2 rounded-[4px] border-l-2 py-[5px] pl-3 pr-2 text-[12.5px] transition-colors ' + (active ? 'bg-surface-2 text-fg' : 'border-transparent text-fg-2 hover:bg-surface-2/70 hover:text-fg')}
                      style={active ? { borderColor: c.color } : undefined}>
                      <span className="truncate">{m.name}</span>
                      <span className="num ml-auto text-[9.5px] uppercase text-fg-3 opacity-0 group-hover:opacity-100">{m.type.slice(0, 3)}</span>
                    </a>
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </nav>
  )
}

function ThemeToggle() {
  const theme = useTheme()
  return (
    <button type="button" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} title="Сменить тему"
      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-md border border-line text-fg-2 hover:text-fg">
      {theme === 'dark'
        ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
        : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>}
    </button>
  )
}

export default function App() {
  const route = useHashRoute()
  const [query, setQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  // телефон: пока открыто меню моделей, страница под ним не прокручивается (иначе свайп по списку уводит страницу)
  useEffect(() => {
    if (!menuOpen) return
    const h = document.documentElement, prev = h.style.overflow
    h.style.overflow = 'hidden'
    const close = () => setMenuOpen(false)
    window.addEventListener('hashchange', close)
    return () => { h.style.overflow = prev; window.removeEventListener('hashchange', close) }
  }, [menuOpen])
  const modelId = route.startsWith('m/') ? route.slice(2) : undefined
  const model = modelId ? modelById(modelId) : undefined
  const onTerminal = route === 'terminal' || model?.category === 'terminal'
  const onAlt = route === 'alt' || route.startsWith('alt/')
  const onAn = route === 'analyze' || route.startsWith('analyze/')

  useEffect(() => { document.title = onAn ? 'Анализ · Math Models Lab' : onAlt ? 'Alt Data · Math Models Lab' : model ? model.name + ' · Math Models Lab' : 'Math Models Lab' }, [model, onAlt, onAn])
  const total = useMemo(() => MODELS.length, [])

  return (
    <div className="relative isolate min-h-full">
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-xl">
        <div className="flex h-14 items-center gap-4 px-3 md:px-5">
          <a href="#/" className="flex items-center gap-3">
            <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden><rect x="0.5" y="0.5" width="31" height="31" rx="5" fill="var(--surface)" stroke="var(--line)" /><path d="M7 23V9l5 8 4-6 4 6 5-8v14" stroke="var(--fg)" strokeWidth="1.8" fill="none" strokeLinejoin="round" /></svg>
            <span className="leading-none">
              <span className="block text-[14px] font-semibold tracking-[-0.01em]">Math Models Lab</span>
              <span className="eyebrow mt-1 block !text-[8.5px] text-fg-3">Quantitative Research Platform</span>
            </span>
          </a>
          <nav className="ml-4 hidden items-center gap-1 md:flex">
            {[{ href: '#/', label: 'Лаборатория', on: !onTerminal && !onAlt && !onAn }, { href: '#/analyze', label: 'Анализ', on: onAn }, { href: '#/terminal', label: 'Терминал', on: onTerminal, pro: true }, { href: '#/alt', label: 'Alt Data', on: onAlt, pro: false }].map((t) => (
              <a key={t.href} href={t.href} className={'relative flex h-14 items-center gap-1.5 px-3 text-[12.5px] transition-colors ' + (t.on ? 'text-fg' : 'text-fg-3 hover:text-fg')}>
                {t.label}{t.pro && <span className="num rounded-[2px] bg-accent px-1 text-[8.5px] font-semibold tracking-wider text-accent-fg">PRO</span>}
                {t.on && <span className="absolute inset-x-3 bottom-0 h-[2px] bg-accent" />}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="num hidden items-center gap-2 text-[10.5px] tracking-[0.12em] text-fg-3 xl:flex"><span className="live-dot h-1.5 w-1.5 rounded-full bg-good" />SYSTEMS NOMINAL</span>
            <span className="num hidden text-[10.5px] tracking-[0.12em] text-fg-3 lg:inline">{total} MODELS</span>
            <Clock />
            <button type="button" onClick={() => setMenuOpen((v) => !v)} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-[4px] border border-line px-2.5 text-xs text-fg-2 md:hidden" aria-expanded={menuOpen}>
              ☰ Модели <span className="text-fg-3">{menuOpen ? '▴' : '▾'}</span>
            </button>
            <ThemeToggle />
          </div>
        </div>
        <Tape />
      </header>

      {/* mobile dropdown */}
      {menuOpen && <div className="fixed inset-0 top-[84px] z-[28] bg-black/40 md:hidden" onClick={() => setMenuOpen(false)} aria-hidden />}
      {menuOpen && (
        <div className="fixed inset-x-0 top-[84px] z-[29] max-h-[calc(100dvh-96px)] overflow-y-auto overscroll-contain border-b border-line bg-surface p-3 shadow-xl md:hidden">
          <div className="mb-3 grid grid-cols-2 gap-1.5 text-center text-[12px]">
            <a href="#/" onClick={() => setMenuOpen(false)} className={'rounded-[4px] border px-2 py-1.5 ' + (!onTerminal && !onAlt && !onAn ? 'border-accent text-fg' : 'border-line text-fg-2')}>Лаборатория</a>
            <a href="#/analyze" onClick={() => setMenuOpen(false)} className={'rounded-[4px] border px-2 py-1.5 ' + (onAn ? 'border-accent text-fg' : 'border-line text-fg-2')}>Анализ</a>
            <a href="#/terminal" onClick={() => setMenuOpen(false)} className={'rounded-[4px] border px-2 py-1.5 ' + (onTerminal ? 'border-accent text-fg' : 'border-line text-fg-2')}>Терминал</a>
            <a href="#/alt" onClick={() => setMenuOpen(false)} className={'rounded-[4px] border px-2 py-1.5 ' + (onAlt ? 'border-accent text-fg' : 'border-line text-fg-2')}>Alt Data</a>
          </div>
          <input className="mb-3 w-full rounded-md border border-line bg-surface-2 px-2.5 py-1.5 text-sm outline-none focus:border-accent" placeholder="Поиск модели…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ModelList activeId={modelId} query={query} onNavigate={() => setMenuOpen(false)} />
        </div>
      )}

      <div className="flex">
        {!onAlt && !onAn && <aside className="sticky top-[84px] hidden h-[calc(100vh-84px)] w-[268px] flex-none overflow-y-auto border-r border-line bg-surface/40 px-2.5 py-4 md:block">
          <a href="#/" className={'mb-3 flex items-center gap-2 rounded-[4px] px-3 py-1.5 text-[12.5px] ' + (!modelId && !onTerminal ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:bg-surface-2')}><span className="text-accent">◆</span> Обзор платформы</a>
          <input className="num mb-4 w-full rounded-[4px] border border-line bg-bg px-2.5 py-1.5 text-[12px] outline-none placeholder:text-fg-3 focus:border-accent" placeholder="⌕  Поиск модели" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ModelList activeId={modelId} query={query} />
        </aside>}
        <main className="min-w-0 flex-1">
          {onAn ? <Suspense fallback={<div className="num p-10 text-center text-[11px] tracking-[0.12em] text-fg-3">АНАЛИЗ · ЗАГРУЗКА…</div>}><Analyze sub={decodeURIComponent(route.replace(/^analyze\/?/, ''))} /></Suspense> : onAlt ? <Suspense fallback={<div className="num p-10 text-center text-[11px] tracking-[0.12em] text-fg-3">ALT DATA · ЗАГРУЗКА…</div>}><AltApp sub={route.replace(/^alt\/?/, '')} /></Suspense> : model ? <ModelPage key={model.id} model={model} /> : modelId ? <NotFound /> : onTerminal ? <TerminalHome /> : <Home query={query} setQuery={setQuery} />}
        </main>
      </div>
    </div>
  )
}

function NotFound() {
  return <div className="p-10 text-center text-fg-2">Модель не найдена. <a className="text-accent underline" href="#/">На главную</a></div>
}

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t) }, [])
  const t = (tz: string) => now.toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  return (
    <span className="num hidden items-center gap-3 text-[11px] text-fg-2 sm:flex">
      <span><span className="mr-1.5 text-fg-3">NYC</span>{t('America/New_York')}</span>
      <span className="hidden md:inline"><span className="mr-1.5 text-fg-3">MSK</span>{t('Europe/Moscow')}</span>
    </span>
  )
}

/** Лента «котировок» — эталонные значения, которые лаборатория воспроизводит. */
const TAPE: [string, string, string][] = [
  ['π · MONTE-CARLO', '3.14159', 'EXACT'], ['BS CALL 100/100/1Y', '10.4506', 'σ 20%'], ['FEIGENBAUM δ', '4.66920', 'CHAOS'],
  ['LORENZ λ₁', '0.9056', 'LYAP'], ['M/M/1 L', '4.0000', 'ρ 0.8'], ['MONTY HALL', '66.67%', 'SWITCH'], ['KELLY f*', '10.00%', 'p .55'],
  ['NASH · RPS', '⅓ ⅓ ⅓', 'MIXED'], ['ERLANG C', '80.00%', 'P(WAIT)'], ['BHH CONST', '0.7124', 'TSP'], ['HAWK-DOVE ESS', 'V/C', '33.3%'],
  ['GOLDEN φ', '1.61803', 'CONST'], ['AUCTION REV', '(n−1)/(n+1)', 'RET'], ['BIRTHDAY n=23', '50.73%', 'P'],
]
function Tape() {
  const news = useNews()
  useEffect(() => { startNewsScan() }, [])
  // снимок ленты обновляем ступенями, чтобы бегущая строка не дёргалась каждые 4 секунды
  const step = news.done >= news.total ? news.total : news.done >= 6 ? 6 : news.done >= 2 ? 2 : 0
  const shown = useMemo(() => news.items.slice(0, 40), [step]) // eslint-disable-line react-hooks/exhaustive-deps
  const label = (a: string) => NEWS_TARGETS.find((t) => t.asset === a)?.label ?? a
  const row = shown.length
    ? shown.map((n, i) => (
      <a key={i} href={n.url} target="_blank" rel="noopener noreferrer" className="num flex items-center gap-2 whitespace-nowrap px-5 text-[10.5px] hover:text-accent">
        <span className="rounded-[2px] border border-line px-1 text-[9.5px] tracking-[0.08em] text-accent">{label(n.asset).toUpperCase()}</span>
        <span className="text-fg">{n.title.length > 110 ? n.title.slice(0, 108) + '…' : n.title}</span>
        <span className="text-fg-3">{n.source} · {timeAgo(n.time)}</span><span className="ml-3 text-line">│</span>
      </a>
    ))
    : TAPE.map(([k, v, t], i) => (
      <span key={i} className="num flex items-center gap-2 whitespace-nowrap px-5 text-[10.5px]">
        <span className="text-fg-3">{k}</span><span className="text-fg">{v}</span><span className="text-accent/80">{t}</span><span className="ml-3 text-line">│</span>
      </span>
    ))
  const pct = Math.round((news.done / news.total) * 100)
  return (
    <div className="relative flex h-7 overflow-hidden border-t border-line bg-surface/60">
      <div className="relative z-10 flex flex-none items-center gap-2 border-r border-line bg-surface px-3 text-[10px] tracking-[0.12em]" title="Сканер новостей: при открытии сайт около минуты обходит новостные источники по каждому активу">
        {news.running ? (
          <>
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-accent" />
            <span className="num text-fg-2">NEWS SCAN {news.done}/{news.total}</span>
            <span className="num hidden text-accent sm:inline">· {news.current.toUpperCase()}</span>
            <span className="relative hidden h-[3px] w-14 overflow-hidden rounded bg-line sm:block"><span className="absolute inset-y-0 left-0 bg-accent transition-[width] duration-700" style={{ width: pct + '%' }} /></span>
          </>
        ) : news.done ? (
          <><span className="live-dot h-1.5 w-1.5 rounded-full bg-good" /><span className="num text-fg-2">LIVE NEWS · {news.items.length}</span></>
        ) : (
          <span className="num text-fg-3">REFERENCE</span>
        )}
      </div>
      <div className="relative min-w-0 flex-1 overflow-hidden">
        <div key={shown.length} className="tape flex h-7 w-max items-center" style={{ animationDuration: Math.max(90, shown.length * 9) + 's' }}>{row}{row}</div>
        <div className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-bg to-transparent" />
        <div className="pointer-events-none absolute inset-y-0 right-0 w-16 bg-gradient-to-l from-bg to-transparent" />
      </div>
    </div>
  )
}
