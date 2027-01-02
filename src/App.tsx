import { lazy, Suspense, useEffect, useState } from 'react'
import { REMOVED, modelById } from './models/registry'
import { load, save } from './lib/storage'
import './ai/ai.css'
import { setTheme, useTheme } from './hooks/useTheme'
import { ModelPage } from './components/ModelPage'
import { Catalog, Home } from './pages/Home'
import { Path } from './pages/Path'
import { TerminalHome } from './pages/Terminal'
import { Icon, Mark, type IconName } from './shell/icons'
import { Palette } from './shell/Palette'
import { Side } from './shell/Side'
import { Clock, Tape } from './shell/Tape'

// тяжёлые разделы грузятся отдельно: карта MapLibre, симулятор, нейросеть
const AltApp = lazy(() => import('./alt/AltApp'))
const Forecast = lazy(() => import('./pages/Forecast').then((m) => ({ default: m.Forecast })))
const Studio = lazy(() => import('./pages/Studio').then((m) => ({ default: m.Studio })))
const How = lazy(() => import('./pages/How').then((m) => ({ default: m.How })))
const Check = lazy(() => import('./pages/Check').then((m) => ({ default: m.Check })))
const Assistant = lazy(() => import('./ai/Assistant').then((m) => ({ default: m.Assistant })))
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

const NAV = [
  { id: 'lab', href: '#/', label: 'Лаборатория', short: 'Обзор' },
  { id: 'forecast', href: '#/forecast', label: 'Прогноз', short: 'Прогноз' },
  { id: 'check', href: '#/check', label: 'Проверка', short: 'Проверка' },
  { id: 'analyze', href: '#/analyze', label: 'Анализ', short: 'Анализ' },
  { id: 'terminal', href: '#/terminal', label: 'Терминал', short: 'Терминал' },
  { id: 'alt', href: '#/alt', label: 'Alt Data', short: 'Alt Data' },
] as const satisfies readonly { id: IconName; href: string; label: string; short: string }[]
type Tab = (typeof NAV)[number]['id']
const BOTTOM: Tab[] = ['lab', 'forecast', 'analyze', 'terminal']

/** Битый адрес вроде #/analyze/% не должен ронять страницу. */
const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return '' } }

export default function App() {
  const route = useHashRoute(), dark = useTheme() === 'dark'
  const [query, setQuery] = useState(''), [menu, setMenu] = useState(false), [find, setFind] = useState(false), [ai, setAi] = useState<boolean>(() => innerWidth >= 1280 && load<boolean>('ai-open', false)) // на узком экране панель закрывает страницу, сама не открывается
  useEffect(() => save('ai-open', ai), [ai])
  const modelId = route.startsWith('m/') ? route.slice(2).split(/[?/]/)[0] : undefined
  const model = modelId && !REMOVED.has(modelId) ? modelById(modelId) : undefined
  const head = route.split(/[/?]/)[0], how = head === 'how', models = head === 'models', path = head === 'path', studio = head === 'studio' // студия роликов: только по прямой ссылке, в меню её нет
  const tab: Tab = how ? 'forecast' : modelId ? (model?.category === 'terminal' ? 'terminal' : 'lab') : NAV.find((n) => n.id === head)?.id ?? 'lab'
  const title = how ? 'Как это работает' : path ? 'С нуля до кванта' : studio ? 'Студия' : model?.name ?? (modelId || models ? 'Модели' : tab === 'lab' ? '' : NAV.find((n) => n.id === tab)!.label)
  useEffect(() => { document.title = (title ? title + ' · ' : '') + 'ERGODIC' }, [title])
  useEffect(() => { setMenu(false); setQuery('') }, [route])
  // быстрый поиск: Ctrl+K везде, «/» вне полей ввода
  useEffect(() => {
    const on = (e: KeyboardEvent) => { const t = e.target as HTMLElement, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable; if (((e.ctrlKey || e.metaKey) && e.code === 'KeyK') || (e.key === '/' && !typing)) { e.preventDefault(); setFind(true) } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyJ') { e.preventDefault(); setAi((v) => !v) } }
    addEventListener('keydown', on); return () => removeEventListener('keydown', on)
  }, [])
  // пока открыто меню, страница под ним не прокручивается
  useEffect(() => {
    if (!menu) return
    const h = document.documentElement, prev = h.style.overflow, esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false)
    h.style.overflow = 'hidden'; addEventListener('keydown', esc)
    return () => { h.style.overflow = prev; removeEventListener('keydown', esc) }
  }, [menu])

  const wait = <p className="page-air text-[15px] text-fg-2">Загружаем раздел.</p>
  const sub = route.replace(/^[^/]*\/?/, '')
  const side = { kind: tab === 'forecast' || tab === 'check' ? 'assets' as const : 'models' as const, modelId: model?.id, home: tab === 'lab' && !modelId && !path && !models && !studio, path, query, setQuery }
  return (
    <div className={'app' + (ai ? ' has-ai' : '')}>
      <a href="#main" className="skip" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>К содержанию</a>
      <header className="head">
        <div className="head-row">
          <a href="#/" className="brand"><Mark />ERGODIC</a>
          <nav className="tabs" aria-label="Разделы">{NAV.map((n) => <a key={n.id} href={n.href} aria-current={n.id === tab ? 'page' : undefined}>{n.label}</a>)}</nav>
          <div className="ml-auto flex items-center gap-3">
            <Clock />
            <button type="button" className="ai-open" onClick={() => setAi((v) => !v)} aria-expanded={ai} aria-label="Помощник" title="Помощник, Ctrl+J"><Icon name="ai" size={18} /><span>Спросить ИИ</span></button>
            <button type="button" className="find-btn" onClick={() => setFind(true)} aria-label="Быстрый поиск"><Icon name="analyze" size={17} /><span className="max-2xl:hidden">Быстрый поиск</span><span className="kbd max-lg:hidden!">Ctrl K</span></button>
            <button type="button" className="icon-btn max-md:hidden! lg:hidden!" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Меню и поиск"><Icon name={menu ? 'close' : 'more'} /></button>
            <button type="button" className="icon-btn" onClick={() => setTheme(dark ? 'light' : 'dark')} aria-label={dark ? 'Светлая тема' : 'Тёмная тема'} title={dark ? 'Светлая тема' : 'Тёмная тема'}><Icon name={dark ? 'sun' : 'moon'} /></button>
          </div>
        </div>
        <Tape />
      </header>
      {ai && <Suspense fallback={null}><Assistant route={route} onClose={() => setAi(false)} /></Suspense>}
      {find && <Palette onClose={() => setFind(false)} />}
      {menu && (
        <div className="sheet lg:hidden" role="dialog" aria-label="Меню">
          <nav className="mb-4 grid grid-cols-2 gap-2" aria-label="Разделы">{NAV.map((n) => <a key={n.id} href={n.href} onClick={() => setMenu(false)} className={'btn justify-start! ' + (n.id === tab ? 'btn-on' : '')}><Icon name={n.id} size={18} />{n.label}</a>)}</nav>
          <Side {...side} kind="models" onPick={() => setMenu(false)} />
        </div>
      )}
      <div className="body">
        {tab !== 'analyze' && tab !== 'alt' && <aside className="side" aria-label="Список"><Side {...side} /></aside>}
        <main id="main" tabIndex={-1}>
          {how ? <Suspense fallback={wait}><How /></Suspense> : studio ? <Suspense fallback={wait}><Studio /></Suspense> : path ? <Path /> : model ? <ModelPage key={model.id} model={model} />
            : modelId || models ? <div className="page-dense"><Catalog gone={!!modelId} /></div>
            : tab === 'analyze' ? <Suspense fallback={wait}><Analyze sub={decode(sub)} /></Suspense>
            : tab === 'alt' ? <Suspense fallback={wait}><AltApp sub={sub} /></Suspense>
            : tab === 'terminal' ? <TerminalHome />
            : tab === 'check' ? <Suspense fallback={wait}><Check /></Suspense>
            : tab === 'forecast' ? <Suspense fallback={wait}><Forecast /></Suspense>
            : <Home />}
          <footer className="foot"><p>ERGODIC. Вероятности вместо мнений.</p><p>Для образовательных целей. Не инвестиционная рекомендация.</p></footer>
        </main>
      </div>
      <nav className="botnav" aria-label="Разделы">
        {NAV.filter((n) => BOTTOM.includes(n.id)).map((n) => <a key={n.id} href={n.href} aria-current={n.id === tab && !menu ? 'page' : undefined}><Icon name={n.id} size={21} />{n.short}</a>)}
        <button type="button" onClick={() => setMenu(!menu)} aria-expanded={menu}><Icon name="more" size={21} />Ещё</button>
      </nav>
    </div>
  )
}
