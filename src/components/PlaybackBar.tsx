import type { Playback } from '../hooks/usePlayback'
import { Button } from './ui'
import { InfoButton } from './Info'
import { Ico } from './RunControls'
import { fill } from './ParamPanel'
import { PLAY_SPEED, PLAY_TIME } from '../details/common'

export function PlaybackBar({ pb, n, label }: { pb: Playback; n: number; label?: string }) {
  return (
    <div className="runbar">
      <div className="runbar-b">
        <Button variant="primary" onClick={pb.toggle}><Ico d={pb.playing ? 'pause' : 'play'} />{pb.playing ? 'Пауза' : 'Пуск'}</Button>
        <Button onClick={pb.restart} title="С начала"><Ico d="reset" /><span className="sr-only">С начала</span></Button>
      </div>
      <div className="runbar-p">
        <input type="range" min={0} max={Math.max(0, n - 1)} value={pb.idx} style={fill(n > 1 ? pb.idx / (n - 1) : 0)} onChange={(e) => { pb.pause(); pb.setIdx(+e.target.value) }} className="min-w-0 flex-1" aria-label="Время" />
        <InfoButton title="Время анимации" d={PLAY_TIME} />
        <span className="num min-w-[84px] text-right text-[13px] text-fg-2">{label}</span>
      </div>
      <div className="runbar-x flex items-center gap-2">
        <select className="pp-select is-short" value={pb.speed} onChange={(e) => pb.setSpeed(+e.target.value)} title="Скорость" aria-label="Скорость">
          {[0.25, 0.5, 1, 2, 4].map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
        <InfoButton title="Скорость анимации" d={PLAY_SPEED} />
      </div>
    </div>
  )
}
