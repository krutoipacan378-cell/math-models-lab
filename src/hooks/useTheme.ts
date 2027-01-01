import { useEffect, useState, useSyncExternalStore } from 'react'
import { load, save } from '../lib/storage'
import { fontsReady } from '../lib/font'

type Theme = 'dark' | 'light'
const listeners = new Set<() => void>()
let current: Theme = load<Theme>('theme', 'dark')
function apply(t: Theme) {
  document.documentElement.classList.toggle('dark', t === 'dark')
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'dark' ? '#000000' : '#FFFFFF')
}
apply(current)

export function setTheme(t: Theme) {
  current = t; save('theme', t); apply(t)
  listeners.forEach((l) => l())
}
export function useTheme(): Theme {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => current)
}

export type Palette = { market: string; model: string; warn: string; accentFg: string; fg: string; fg2: string; fg3: string; grid: string; line: string; surface: string; bg: string; accent: string; good: string; bad: string; s: string[] }
function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement)
  const v = (n: string) => cs.getPropertyValue(n).trim()
  return {
    fg: v('--fg'), fg2: v('--fg-2'), fg3: v('--fg-3'), grid: v('--grid'), line: v('--line'), surface: v('--surface'), bg: v('--bg'),
    market: v('--market'), model: v('--accent'), warn: v('--warn'), accentFg: v('--accent-fg'),
    accent: v('--accent'), good: v('--good'), bad: v('--bad'),
    s: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v('--s' + i)),
  }
}
/** Реальные цвета текущей темы для отрисовки на canvas. */
export function usePalette(): Palette {
  const theme = useTheme()
  const [p, setP] = useState<Palette>(() => readPalette())
  useEffect(() => { setP(readPalette()) }, [theme])
  // шрифт догрузился → новый объект палитры → графики на canvas перерисуются уже в нём
  useEffect(() => { let on = true; void fontsReady.then(() => { if (on) setP(readPalette()) }); return () => { on = false } }, [])
  return p
}

/** CSS-цвет вида var(--s1) → реальное значение (canvas не понимает CSS-переменные). */
export function resolveColor(c: string | undefined, fallback: string): string {
  if (!c) return fallback
  const m = c.match(/^var\((--[\w-]+)\)$/)
  if (!m) return c
  return getComputedStyle(document.documentElement).getPropertyValue(m[1]).trim() || fallback
}
