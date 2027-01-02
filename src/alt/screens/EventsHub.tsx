/** Alt Data → Events: переключатель «Рыночные новости» (по умолчанию) / «Природные события» (прежний экран: USGS, EONET, GDELT). */
import { lazy, Suspense, useState } from 'react'
import { Loading } from '../components'

const News = lazy(() => import('./News'))
const Natural = lazy(() => import('./Events'))
type View = 'news' | 'natural'
const LS = 'alt:events:view'

export default function EventsHub() {
  const [view, setView] = useState<View>(() => { try { return localStorage.getItem(LS) === 'natural' ? 'natural' : 'news' } catch { return 'news' } })
  const pickView = (v: View) => { setView(v); try { localStorage.setItem(LS, v) } catch { /* без сохранения */ } }
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="alt-seg is-big" role="group" aria-label="Режим экрана событий">
          <button type="button" aria-pressed={view === 'news'} onClick={() => pickView('news')}>Рыночные новости</button>
          <button type="button" aria-pressed={view === 'natural'} onClick={() => pickView('natural')}>Природные события</button>
        </div>
        <span className="text-[14px] text-fg-3">{view === 'news' ? 'захваты судов, санкции, удары, решения ЦБ, пошлины — из лент WSJ, CNBC, NYT и GDELT' : 'землетрясения USGS, пожары/штормы/вулканы NASA EONET'}</span>
      </div>
      <Suspense fallback={<Loading what="события" />}>{view === 'news' ? <News /> : <Natural />}</Suspense>
    </div>
  )
}
