/** Общие детали модулей терминала: заголовок с подписью, показатели, полосы, тепловая ячейка. Стили: src/styles/terminal.css. */
import type { CSSProperties, ReactNode } from 'react'
import { Panel, StatsCard, type Stat } from '../../components/ui'
import { MetricInfo } from '../../components/MetricInfo'

const v = (c: string) => ({ '--c': c }) as CSSProperties
/** Цвет актива или ряда по порядку: один и тот же во всех таблицах модуля. */
export const serie = (i: number) => `var(--s${(i % 8) + 1})`

export const Cap = ({ children, sub, k }: { children: ReactNode; sub?: ReactNode; k?: string }) => <span>{children}{k && <MetricInfo k={k} />}{sub !== undefined && <span className="tm-sub">{sub}</span>}</span>
export const H = ({ children, k }: { children: ReactNode; k?: string }) => <div className="tm-h">{children}{k && <MetricInfo k={k} />}</div>
export const Th = ({ children, r }: { children?: ReactNode; r?: boolean }) => <th className={r ? 'r' : undefined}>{children}</th>
export const Sq = ({ c }: { c: string }) => <i className="tm-sq" style={v(c)} />
export const Wait = ({ children }: { children: ReactNode }) => <Panel><div className="tm-wait">{children}</div></Panel>
export const Stats = ({ items }: { items: Stat[] }) => <div className="tm-stats" data-n={items.length}><StatsCard items={items} /></div>

/** Полоса 0…1 слева направо. */
export const Bar = ({ x, c }: { x: number; c?: string }) => <span className="tm-bar" style={c ? v(c) : undefined}><i style={{ width: Math.min(100, Math.max(0, x) * 100) + '%' }} /></span>
/** Полоса от середины: x от −1 до 1. */
export function DivBar({ x, c }: { x: number; c?: string }) {
  const w = Number.isFinite(x) ? Math.min(50, Math.abs(x) * 50) : 0
  return <span className="tm-div" style={v(c ?? (x < 0 ? 'var(--bad)' : 'var(--good)'))}>{w > 0 && <i style={{ width: w + '%', left: x >= 0 ? '50%' : 50 - w + '%' }} />}</span>
}

/** Ячейка корреляции: фон по шкале --v0…--v8 (−1…+1), текст чёрный или белый, что контрастнее (не ниже 4.6 в обеих темах). */
export function corr(c: number): CSSProperties {
  const x = (Math.min(1, Math.max(-1, c || 0)) + 1) * 4, k = Math.min(7, Math.floor(x)), f = Math.round((x - k) * 100)
  return { background: `color-mix(in srgb, var(--v${k + 1}) ${f}%, var(--v${k}))`, color: `light-dark(${x < 0.6 || x >= 7.4 ? '#fff' : '#000'}, ${x <= 1.1 || x >= 6.7 ? '#000' : '#fff'})` }
}
/** Плюс и минус: чем больше отклонение, тем гуще цвет. */
export const tint = (x: number, scale = 0.15): CSSProperties | undefined => (!Number.isFinite(x) ? undefined : { background: `color-mix(in srgb, ${x >= 0 ? 'var(--good)' : 'var(--bad)'} ${Math.min(50, 7 + (Math.abs(x) / scale) * 43).toFixed(0)}%, var(--surface-2))` })
export const Scale = () => <div className="tm-scale"><span>−1</span><i style={{ background: `linear-gradient(90deg, ${Array.from({ length: 9 }, (_, i) => `var(--v${i})`).join(', ')})` }} /><span>+1</span></div>

/** Матрица корреляций: подписи строк закреплены слева, прокрутка внутри панели. */
export function CorrTable({ names, C, title }: { names: string[]; C: number[][]; title?: (i: number, j: number) => string }) {
  return (
    <>
      <div className="tm-scroll">
        <table className={'hm' + (names.length > 7 ? ' is-wide' : '')}>
          <thead><tr><th />{names.map((n) => <th key={n}>{n}</th>)}</tr></thead>
          <tbody>{names.map((a, i) => <tr key={a}><th>{a}</th>{names.map((b, j) => <td key={b} className="c" style={corr(C[i][j])} title={title?.(i, j)}>{C[i][j].toFixed(2).replace('-', '−')}</td>)}</tr>)}</tbody>
        </table>
      </div>
      <Scale />
    </>
  )
}
