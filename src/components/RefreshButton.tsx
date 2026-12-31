/** Кнопка «Актуализировать»: свежие цены для всего, что открыто, и повторный запрос источников экрана. */
import { useEffect, useRef, useState } from 'react'
import { assetById } from '../lib/assets'
import { refreshMarket, type RefreshReport } from '../lib/marketData'
import { refreshScreen } from '../lib/refresh'

type St = { s: 'idle' | 'run' | 'ok' | 'warn'; note: string }
const CAP = 5000 // медленные источники (GDELT и т.п.) догружаются сами, кнопку не держат
const names = (ids: string[]) => ids.slice(0, 4).map((i) => assetById(i)?.ticker.split(' ')[0] ?? i).join(', ') + (ids.length > 4 ? ` и ещё ${ids.length - 4}` : '')

function report(m: RefreshReport | null, src: boolean[] | null, ms: number): St {
  const out: string[] = []
  let bad = false
  if (!m) { bad = true; out.push('биржа отвечает дольше обычного') } else {
    if (m.live.length) out.push(`живые цены: ${m.live.length}`)
    if (m.closed.length) out.push(`последнее закрытие: ${names(m.closed)}`)
    if (m.failed.length) { bad = true; out.push(`не ответили: ${names(m.failed)}`) }
    if (m.live.length && !m.usOpen && m.hasStocks) out.push('биржа США сейчас закрыта')
  }
  if (!src) out.push('часть источников ещё догружается')
  else if (src.length) { const n = src.filter(Boolean).length; if (n < src.length) bad = true; out.push(n === src.length ? 'источники проверены' : `источников ответило ${n} из ${src.length}`) }
  return { s: bad ? 'warn' : 'ok', note: `${new Date().toLocaleTimeString('ru-RU')} · ${out.join(' · ') || 'проверено'} · ${(ms / 1000).toFixed(1).replace('.', ',')} с` }
}

export function RefreshButton({ onRun, alt }: { onRun?: () => void; alt?: boolean }) {
  const [st, setSt] = useState<St>({ s: 'idle', note: '' }), alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const run = async () => {
    const t0 = performance.now(); setSt({ s: 'run', note: '' }); onRun?.()
    const cap = new Promise<null>((r) => setTimeout(() => r(null), CAP))
    const [m, src] = await Promise.all([Promise.race([refreshMarket(), cap]), Promise.race([refreshScreen(), cap])])
    if (alive.current) setSt(report(m, src, performance.now() - t0))
  }
  const busy = st.s === 'run'
  return (
    <div className="rf flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <button type="button" onClick={run} disabled={busy} className={(alt ? 'alt-btn ' : 'rounded-[4px] bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:brightness-110 ') + 'rf-btn inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap disabled:cursor-wait disabled:opacity-60'}>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className={busy ? 'animate-spin' : ''} aria-hidden><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7" /></svg>
        {busy ? 'Обновляю…' : 'Актуализировать данные'}
      </button>
      <span role="status" className={'rf-note num text-[11px] ' + (st.s === 'warn' ? (alt ? 'text-[var(--alt-warn)]' : 'text-[var(--s4)]') : alt ? 'text-[var(--alt-fg-3)]' : 'text-fg-3')}>{st.note}</span>
    </div>
  )
}
