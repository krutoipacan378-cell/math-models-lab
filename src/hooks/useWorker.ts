import { useCallback, useEffect, useRef, useState } from 'react'
import type { FromWorker, ToWorker } from '../worker/protocol'

const spawn = () => new Worker(new URL('../worker/worker.ts', import.meta.url), { type: 'module' })
let seq = 1

/**
 * Запускает чистую задачу из *.compute.ts в воркере. При смене аргументов
 * незаконченная задача прерывается (воркер пересоздаётся), так что слайдеры не тормозят.
 */
export function useTask<R = any>(name: string, args: unknown, opts: { debounce?: number; enabled?: boolean } = {}) {
  const { debounce = 30, enabled = true } = opts
  const [result, setResult] = useState<R | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [ms, setMs] = useState(0)
  const worker = useRef<Worker | null>(null)
  const pending = useRef<number | null>(null)
  const key = JSON.stringify(args)

  useEffect(() => () => { worker.current?.terminate(); worker.current = null }, [])

  useEffect(() => {
    if (!enabled) return
    const timer = setTimeout(() => {
      if (pending.current !== null && worker.current) { worker.current.terminate(); worker.current = null }
      if (!worker.current) {
        worker.current = spawn()
      }
      const w = worker.current
      const id = seq++
      pending.current = id
      setBusy(true)
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data
        if (m.id !== pending.current) return
        pending.current = null
        setBusy(false)
        if (m.type === 'result') { setResult(m.result); setError(null); setMs(m.ms) }
        else if (m.type === 'error') setError(m.message)
      }
      w.onerror = (e) => { setBusy(false); pending.current = null; setError(e.message || 'Ошибка воркера') }
      w.postMessage({ type: 'task', id, name, args } satisfies ToWorker)
    }, debounce)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key, enabled, debounce])

  return { result, error, busy, ms }
}

export type SimStatus = 'idle' | 'running' | 'paused' | 'done'

/**
 * Управление стохастической симуляцией в воркере: Run / Pause / Reset, живые снимки.
 * onSnap вызывается на каждый снимок (удобно для инкрементальной отрисовки canvas).
 */
export function useSim<S = any>(name: string, args: unknown, total: number, onSnap?: (s: S) => void) {
  const [snap, setSnap] = useState<S | null>(null)
  const [status, setStatus] = useState<SimStatus>('idle')
  const [done, setDone] = useState(0)
  const [rate, setRate] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const worker = useRef<Worker | null>(null)
  const runId = useRef(0)
  const onSnapRef = useRef(onSnap)
  onSnapRef.current = onSnap
  const key = JSON.stringify(args) + '|' + total

  const ensure = () => {
    if (!worker.current) {
      const w = spawn()
      w.onmessage = (e: MessageEvent<FromWorker>) => {
        const m = e.data
        if (m.id !== runId.current) return
        if (m.type === 'sim:progress') {
          setSnap(m.snap); setDone(m.done); if (m.rate) setRate(m.rate)
          onSnapRef.current?.(m.snap)
          if (m.finished) setStatus('done')
        } else if (m.type === 'error') { setError(m.message); setStatus('idle') }
      }
      worker.current = w
    }
    return worker.current
  }

  const reset = useCallback(() => {
    if (runId.current) worker.current?.postMessage({ type: 'sim:stop', id: runId.current } satisfies ToWorker)
    runId.current = 0
    setSnap(null); setDone(0); setRate(0); setStatus('idle'); setError(null)
  }, [])

  const start = useCallback(() => {
    const w = ensure()
    if (runId.current) w.postMessage({ type: 'sim:stop', id: runId.current } satisfies ToWorker)
    const id = seq++
    runId.current = id
    setSnap(null); setDone(0); setError(null)
    setStatus('running')
    w.postMessage({ type: 'sim:start', id, name, args, total } satisfies ToWorker)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key])

  const pause = useCallback(() => {
    if (!runId.current) return
    worker.current?.postMessage({ type: 'sim:pause', id: runId.current } satisfies ToWorker)
    setStatus('paused')
  }, [])
  const resume = useCallback(() => {
    if (!runId.current) return
    worker.current?.postMessage({ type: 'sim:resume', id: runId.current } satisfies ToWorker)
    setStatus('running')
  }, [])

  // смена параметров = сброс
  useEffect(() => { reset() }, [key, reset])
  useEffect(() => () => { worker.current?.terminate(); worker.current = null }, [])

  return { snap, status, done, total, rate, error, start, pause, resume, reset }
}
export type SimHandle = ReturnType<typeof useSim>
