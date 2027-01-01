import { lazy, Suspense, useEffect, useState } from 'react'
import { REMOVED, modelById } from './models/registry'
import { setTheme, useTheme } from './hooks/useTheme'
import { ModelPage } from './components/ModelPage'
import { Today } from './pages/Today'
import { Models } from './pages/Models'
import { TerminalHome } from './pages/Terminal'

// раздел Alt Data грузится отдельным чанком (карта MapLibre и т.п. не утяжеляют остальной сайт)
const AltApp = lazy(() => import('./alt/AltApp'))
// «Анализ»: живая проверка актива по кнопке
const Forecast = lazy(() => import('./pages/Forecast').then((m) => ({ default: m.Forecast })))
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
  { id: 'today', href: '#/', label: 'Сегодня' },
  { id: 'forecast', href: '#/forecast', label: 'Прогноз' },
  { id: 'check', href: '#/check', label: 'Проверка' },
  { id: 'analyze', href: '#/analyze', label: 'Анализ' },
  { id: 'terminal', href: '#/terminal', label: 'Терминал' },
  { id: 'alt', href: '#/alt', label: 'Alt Data' },
  { id: 'models', href: '#/models', label: 'Модели' },
] as const
type Tab = (typeof NAV)[number]['id']

function NavLinks({ tab }: { tab: Tab }) {
  return <>{NAV.map((n) => <a key={n.id} href={n.href} aria-current={n.id === tab ? 'page' : undefined}>{n.label}</a>)}</>
}

function ThemeToggle() {
  const dark = useTheme() === 'dark'
  return <button type="button" onClick={() => setTheme(dark ? 'light' : 'dark')} className="theme-toggle">{dark ? 'светлая' : 'тёмная'}<span className="sr-only"> тема</span></button>
}

/** Битый адрес вроде #/analyze/% не должен ронять страницу. */
const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return '' } }

export default function App() {
  const route = useHashRoute()
  const modelId = route.startsWith('m/') ? route.slice(2).split(/[?/]/)[0] : undefined
  const model = modelId && !REMOVED.has(modelId) ? modelById(modelId) : undefined
  const head = route.split(/[/?]/)[0]
  const tab: Tab = modelId ? (model?.category === 'terminal' ? 'terminal' : 'models') : NAV.find((n) => n.id === head)?.id ?? 'today'
  const title = model?.name ?? (modelId ? 'Модели' : tab === 'today' ? '' : NAV.find((n) => n.id === tab)!.label)
  useEffect(() => { document.title = (title ? title + ' · ' : '') + 'ERGODIC' }, [title])

  const wait = <p className="page-air text-[17px] italic text-fg-2">Загружаем раздел.</p>
  const sub = route.replace(/^[^/]*\/?/, '')
  return (
    <div className="app">
      <a href="#main" className="skip" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>К содержанию</a>
      <header className="head">
        <a href="#/" className="brand">ERGODIC</a>
        <nav className="topnav" aria-label="Разделы"><NavLinks tab={tab} /></nav>
        <ThemeToggle />
      </header>
      <main id="main" tabIndex={-1}>
        {model ? <ModelPage key={model.id} model={model} />
          : modelId ? <Models gone />
          : tab === 'analyze' ? <Suspense fallback={wait}><Analyze sub={decode(sub)} /></Suspense>
          : tab === 'alt' ? <Suspense fallback={wait}><AltApp sub={sub} /></Suspense>
          : tab === 'terminal' ? <TerminalHome />
          : tab === 'models' ? <Models />
          : tab === 'forecast' ? <Suspense fallback={wait}><Forecast /></Suspense>
          : <Today />}
      </main>
      <footer className="foot">
        <p>ERGODIC. <em>Вероятности вместо мнений.</em></p>
        <p>Для образовательных целей. Не инвестиционная рекомендация.</p>
      </footer>
      <nav className="botnav" aria-label="Разделы"><NavLinks tab={tab} /></nav>
    </div>
  )
}
