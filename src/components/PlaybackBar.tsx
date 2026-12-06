import type { Playback } from '../hooks/usePlayback'
import { Button } from './ui'
import { InfoButton } from './Info'
import { PLAY_SPEED, PLAY_TIME } from '../details/common'

export function PlaybackBar({ pb, n, label }: { pb: Playback; n: number; label?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="primary" onClick={pb.toggle}>{pb.playing ? '❚❚ Пауза' : '▶ Play'}</Button>
      <Button onClick={pb.restart} title="С начала">⟲</Button>
      <input type="range" min={0} max={Math.max(0, n - 1)} value={pb.idx} onChange={(e) => { pb.pause(); pb.setIdx(+e.target.value) }} className="min-w-[120px] flex-1" aria-label="Время" />
      <InfoButton title="Время анимации" d={PLAY_TIME} />
      <span className="num min-w-[90px] text-right text-[11px] text-fg-2">{label}</span>
      <select className="rounded border border-line bg-surface-2 px-1 py-1 text-[11px] text-fg-2" value={pb.speed} onChange={(e) => pb.setSpeed(+e.target.value)} title="Скорость">
        {[0.25, 0.5, 1, 2, 4].map((s) => <option key={s} value={s}>{s}×</option>)}
      </select>
      <InfoButton title="Скорость анимации" d={PLAY_SPEED} />
    </div>
  )
}
