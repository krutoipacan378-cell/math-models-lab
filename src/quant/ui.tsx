import { useEffect, useState, type ReactNode } from 'react'
import { GROUP_LABEL, REGISTRY, type RegistryAsset } from '../lib/assets'
import { usePersistentState } from '../lib/storage'
import { hName, modeOf, MODEL_NAME, pc, setAsset, useAsset, useFile, type AssetStat, type Hist, type HStat, type SummaryFile } from './data'
import type { ModelId, Summary } from './engine'

export function AssetPicker({ className = '' }: { className?: string }) {
  const a = useAsset(), groups = [...new Set(REGISTRY.map((x) => x.group))]
  return (
    <select className={'picker ' + className} aria-label="Актив" value={a.id} onChange={(e) => setAsset(e.target.value)}>
      {groups.map((g) => <optgroup key={g} label={GROUP_LABEL[g]}>{REGISTRY.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}
    </select>
  )
}
export function Seg<T extends string | number>({ value, set, items, label }: { value: T; set: (v: T) => void; items: readonly (readonly [T, string])[]; label: string }) {
  return <div className="seg" role="group" aria-label={label}>{items.map(([v, t]) => <button key={String(v)} type="button" aria-pressed={v === value} onClick={() => set(v)}>{t}</button>)}</div>
}
/** Раздел карточкой: заголовок, пояснение, справа в шапке управление. */
export const Section = ({ title, children, note, actions, className = '' }: { title: ReactNode; children?: ReactNode; note?: ReactNode; actions?: ReactNode; className?: string }) => (
  <section className={'panel q-sec min-w-0 ' + className}>
    <header><div className="min-w-0"><h2>{title}</h2>{note && <p>{note}</p>}</div>{actions && <div className="q-acts">{actions}</div>}</header>
    {children && <div className="q-sec-b">{children}</div>}
  </section>
)
/** Подпись и переключатель в строке управления. */
export const Ctl = ({ label, children }: { label: string; children: ReactNode }) => <div className="q-ctl"><span>{label}</span>{children}</div>

export const useStats = () => useFile<SummaryFile>('summary.json')
export const hstat = (s: AssetStat | undefined, H: number): HStat | undefined => s?.h?.[H]
/** Модель и горизонт: запоминаются отдельно для монет и для дневных активов. */
export function useChoice() {
  const a = useAsset(), mode = modeOf(a), st = useStats(), stat = st.data?.assets[a.id], def: ModelId = 'garch' // Ergodic-1 точнее по интервалам, но в браузере считается 10–15 секунд: включается вручную
  const [m, setM] = usePersistentState<Record<string, ModelId | 'auto'>>('q-model', {}), [h, setH] = usePersistentState<Record<string, number>>('q-h', {})
  const has = mode.kind === 'crypto' && !!stat?.h?.[24]?.m.ergo, pick = m[mode.kind] ?? 'auto', ok = pick !== 'auto' && (pick !== 'ergo' || has)
  const H = mode.horizons.includes(h[mode.kind]) ? h[mode.kind] : mode.def
  return { a, mode, H, setH: (x: number) => setH((p) => ({ ...p, [mode.kind]: x })), model: (ok ? pick : def) as ModelId, setModel: (x: ModelId) => setM((p) => ({ ...p, [mode.kind]: x === def ? 'auto' : x })), def, hasErgo: has, stat, stats: st.data, ready: !st.loading }
}

/** Слова к вероятности. Пороги одни для всех активов. */
export function strength(p: number) { const d = Math.abs(p - 0.5); return d < 0.02 ? 'Это монетка.' : d < 0.05 ? 'Это почти монетка.' : d < 0.1 ? 'Перевес небольшой.' : 'Перевес заметный.' }
export function verdictLine(p: number) { if (Math.abs(p - 0.5) < 0.005) return `Вверх и вниз поровну. ${strength(p)}`; const up = p >= 0.5; return `${up ? 'Вверх' : 'Вниз'} с вероятностью ${pc(up ? p : 1 - p, 0)}. ${strength(p)}` }

/** Есть ли что торговать: средний результат сделки по стороне прогноза против погрешности и издержек. */
export function edgeOf(sum: Summary, fee: number, back?: HStat, model: string = 'garch') {
  const side = sum.mean >= 0 ? 1 : -1, gross = Math.abs(sum.mean), sd = (Math.expm1(sum.q[4]) - Math.expm1(sum.q[2])) / 1.349, err = (1.96 * sd) / Math.sqrt(sum.N), need = err + 2 * fee
  const st = back?.m[model], proven = !!st && st.edge[0] > 0 && st.pHolm < 0.05
  return { side, gross, err, need, paper: gross > need, proven, yes: gross > need && proven }
}
export function useEdgeText(sum: Summary | undefined, h: Hist | null, fee: number, H: number, stat: AssetStat | undefined, model: string) {
  if (!sum || !h) return null
  const e = edgeOf(sum, fee, hstat(stat, H), model), base = `Средний ход в сторону прогноза ${pc(e.gross, 3)}, комиссия и погрешность ${pc(e.need, 3)}.`
  if (e.yes) return { title: 'Перевес больше издержек', text: base + ' На истории эта модель угадывала направление лучше монетки.' }
  if (!e.paper) return { title: 'Преимущества нет', text: base }
  return { title: 'Преимущества нет', text: base + (stat?.h ? ` Ход больше издержек, но на истории ${MODEL_NAME[model]} не обыгрывает монетку по направлению.` : ' Проверить это на истории нельзя: она слишком короткая.') }
}
export const horizonItems = (a: RegistryAsset) => modeOf(a).horizons.map((H) => [H, hName(modeOf(a), H)] as const)
/** Показать, когда элемент доехал до экрана. */
export function useSeen<T extends Element>() { const [el, ref] = useState<T | null>(null), [seen, set] = useState(false); useEffect(() => { if (!el || seen) return; const o = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && set(true), { rootMargin: '200px' }); o.observe(el); return () => o.disconnect() }, [el, seen]); return { ref, seen } }
