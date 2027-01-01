/**
 * Живая цена BTC для главной: 5-минутные свечи за сутки и последняя цена (Binance, без ключей).
 * Не ответил ни один адрес — остаются последние сохранённые данные с их временем; нет и их — null.
 */
import { useEffect, useState } from 'react'
import { load, save } from './storage'

export type BtcDay = { at: number; price: number; t: number[]; c: number[]; stale: boolean }
const HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com']
const KEY = 'btc-day'

async function klines(): Promise<BtcDay> {
  let err: unknown
  for (const h of HOSTS) {
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 7000)
    try {
      const r = await fetch(`${h}/api/v3/klines?symbol=BTCUSDT&interval=5m&limit=289`, { signal: ctl.signal, cache: 'no-store' })
      if (!r.ok) throw new Error('Binance ' + r.status)
      const k = (await r.json()) as unknown[][]
      const t = k.map((x) => Number(x[0])), c = k.map((x) => Number(x[4]))
      if (c.length < 2 || !c.every((x) => x > 0)) throw new Error('Binance: пустой ответ')
      return { at: Date.now(), price: c[c.length - 1], t, c, stale: false }
    } catch (e) { err = e } finally { clearTimeout(tm) }
  }
  throw err
}

/** data: null — данных нет; error — последняя попытка не удалась (тогда data, если есть, устарела). */
export function useBtcDay(everyMs = 10000) {
  const [s, setS] = useState<{ data: BtcDay | null; error: boolean; loading: boolean }>(() => {
    const d = load<BtcDay | null>(KEY, null)
    return { data: d && Array.isArray(d.c) && d.c.length > 1 ? { ...d, stale: true } : null, error: false, loading: true }
  })
  useEffect(() => {
    let on = true, timer = 0
    const run = async () => {
      if (!document.hidden) {
        try { const d = await klines(); save(KEY, d); if (on) setS({ data: d, error: false, loading: false }) }
        catch { if (on) setS((p) => ({ data: p.data && { ...p.data, stale: true }, error: true, loading: false })) }
      }
      if (on) timer = window.setTimeout(run, everyMs)
    }
    void run()
    const wake = () => { if (!document.hidden) { clearTimeout(timer); void run() } }
    document.addEventListener('visibilitychange', wake)
    return () => { on = false; clearTimeout(timer); document.removeEventListener('visibilitychange', wake) }
  }, [everyMs])
  return s
}
