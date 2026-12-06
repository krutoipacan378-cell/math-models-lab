import { useEffect, useState } from 'react'

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem('mml:' + key)
    return raw === null ? fallback : (JSON.parse(raw) as T)
  } catch { return fallback }
}
export function save(key: string, value: unknown) {
  try { localStorage.setItem('mml:' + key, JSON.stringify(value)) } catch { /* quota */ }
}

export function usePersistentState<T>(key: string, fallback: T) {
  const [v, setV] = useState<T>(() => load(key, fallback))
  useEffect(() => { save(key, v) }, [key, v])
  return [v, setV] as const
}
