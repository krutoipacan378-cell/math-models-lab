import { useEffect, useRef } from 'react'
import type { SimHandle } from '../hooks/useWorker'
import { Button } from './ui'
import { InfoButton } from './Info'
import { RUN_DETAILS } from '../details/common'

const PATHS = { play: 'M5 3.4v9.2a.7.7 0 0 0 1.06.6l7.5-4.6a.7.7 0 0 0 0-1.2l-7.5-4.6A.7.7 0 0 0 5 3.4Z', pause: 'M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z' }
/** Значки управления: один размер и толщина на всех кнопках. */
export function Ico({ d }: { d: 'play' | 'pause' | 'reset' }) {
  return d === 'reset'
    ? <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3.2 8a5 5 0 1 0 1.6-3.7L3 6M3 2.6V6h3.4" /></svg>
    : <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden><path d={PATHS[d]} /></svg>
}

/** Run / Pause / Reset + прогресс для стохастических моделей. */
export function RunControls({ sim, extra, disabled }: { sim: SimHandle; extra?: React.ReactNode; disabled?: boolean }) {
  // симуляция стартует сама: при открытии сразу, после смены параметров через паузу. «Сброс» оставляет экран пустым до следующего изменения
  const first = useRef(true), { start } = sim
  useEffect(() => { if (disabled) return; const t = setTimeout(() => { first.current = false; start() }, first.current ? 60 : 350); return () => clearTimeout(t) }, [start, disabled])
  const pct = sim.total ? (sim.done / sim.total) * 100 : 0
  return (
    <div className="runbar">
      <div className="runbar-b">
        {sim.status === 'running'
          ? <Button variant="primary" onClick={sim.pause}><Ico d="pause" />Пауза</Button>
          : sim.status === 'paused'
            ? <Button variant="primary" onClick={sim.resume}><Ico d="play" />Продолжить</Button>
            : <Button variant="primary" onClick={sim.start} disabled={disabled}><Ico d="play" />{sim.status === 'done' ? 'Заново' : 'Запуск'}</Button>}
        <Button onClick={sim.reset} disabled={sim.status === 'idle'}><Ico d="reset" />Сброс</Button>
        <InfoButton title="Запуск / Пауза / Сброс" d={RUN_DETAILS} />
      </div>
      <div className="runbar-p">
        <div className={'bar' + (sim.status === 'running' ? ' is-live' : '')} role="progressbar" aria-label="Выполнено испытаний" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><span style={{ width: pct + '%' }} /></div>
        <span className="num whitespace-nowrap text-[13px] text-fg-3">
          <span className="text-fg-2">{sim.done.toLocaleString('ru-RU')}</span> из {sim.total.toLocaleString('ru-RU')}
          {sim.status === 'running' && sim.rate > 0 && <>, {formatRate(sim.rate)}/с</>}
        </span>
      </div>
      {extra && <div className="runbar-x">{extra}</div>}
      {sim.error && <p className="basis-full text-[14px] text-bad">{sim.error}</p>}
    </div>
  )
}
function formatRate(r: number) {
  if (r > 1e6) return (r / 1e6).toFixed(1) + 'M'
  if (r > 1e3) return (r / 1e3).toFixed(0) + 'k'
  return r.toFixed(0)
}
