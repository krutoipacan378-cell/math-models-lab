/** Реестр загрузчиков, открытых сейчас на экране: кнопка «Актуализировать» перезапускает их все сразу. */
import { useEffect, useRef } from 'react'

type Job = () => Promise<boolean> // true — источник ответил
const jobs = new Set<{ run: Job }>()
export const refreshScreen = () => Promise.all([...jobs].map((j) => j.run().catch(() => false)))

export function useRefreshable(run: Job) {
  const ref = useRef(run); ref.current = run
  useEffect(() => { const j = { run: () => ref.current() }; jobs.add(j); return () => { jobs.delete(j) } }, [])
}

/** Для загрузчиков вида «reload() + эффект»: обещание, которое эффект закрывает вызовом done(ok). */
export function useReloadPromise(reload: () => void) {
  const wait = useRef<((ok: boolean) => void)[]>([])
  useRefreshable(() => new Promise((res) => { wait.current.push(res); reload() }))
  return (ok: boolean) => { const w = wait.current; wait.current = []; w.forEach((f) => f(ok)) }
}
