import type { SimHandle } from '../hooks/useWorker'
import { Button } from './ui'
import { InfoButton } from './Info'
import { RUN_DETAILS } from '../details/common'

/** Run / Pause / Reset + прогресс для стохастических моделей. */
export function RunControls({ sim, extra, disabled }: { sim: SimHandle; extra?: React.ReactNode; disabled?: boolean }) {
  const pct = sim.total ? (sim.done / sim.total) * 100 : 0
  return (
    <div className="flex flex-wrap items-center gap-2">
      {sim.status === 'running'
        ? <Button variant="primary" onClick={sim.pause}>❚❚ Пауза</Button>
        : sim.status === 'paused'
          ? <Button variant="primary" onClick={sim.resume}>▶ Продолжить</Button>
          : <Button variant="primary" onClick={sim.start} disabled={disabled}>▶ {sim.status === 'done' ? 'Заново' : 'Запуск'}</Button>}
      <Button onClick={sim.reset} disabled={sim.status === 'idle'}>↺ Сброс</Button>
      <InfoButton title="Запуск / Пауза / Сброс" d={RUN_DETAILS} />
      {extra}
      <div className="flex min-w-[180px] flex-1 items-center gap-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2 ring-1 ring-line">
          <div className="h-full bg-accent transition-[width] duration-100" style={{ width: pct + '%' }} />
        </div>
        <span className="num whitespace-nowrap text-[13px] text-fg-3">
          {sim.done.toLocaleString('ru-RU')} / {sim.total.toLocaleString('ru-RU')}
          {sim.status === 'running' && sim.rate > 0 && <> · {formatRate(sim.rate)}/с</>}
        </span>
      </div>
      {sim.error && <span className="text-[13px] text-bad">{sim.error}</span>}
    </div>
  )
}
function formatRate(r: number) {
  if (r > 1e6) return (r / 1e6).toFixed(1) + 'M'
  if (r > 1e3) return (r / 1e3).toFixed(0) + 'k'
  return r.toFixed(0)
}
