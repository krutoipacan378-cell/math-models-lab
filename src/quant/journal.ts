/** Журнал живых прогнозов: ветка data репозитория, строки только добавляются (scripts/journal.ts). */
import { useEffect, useState } from 'react'
import type { Done } from './checkviz'
export type F = { k: 'f'; id: string; a: string; H: number; m: string; at: string; t0: number; s0: number; p: number; q: number[]; src: string }
export type R = { k: 'r'; id: string; t1: number; r?: number; skip?: string; at: string; src: string }
export const JOURNAL = 'https://raw.githubusercontent.com/krutoipacan378-cell/math-models-lab/data/journal/'
export type Book = { f: F[]; r: Map<string, R> }
export const parse = (txt: string): Book => { const b: Book = { f: [], r: new Map() }; for (const l of txt.split('\n')) if (l.trim()) { const x = JSON.parse(l) as F | R; if (x.k === 'f') b.f.push(x); else b.r.set(x.id, x) } return b }
export function useJournal() {
  const [s, set] = useState<{ book: Book | null; state: 'wait' | 'none' | 'ok' }>({ book: null, state: 'wait' })
  useEffect(() => { let on = true; void (async () => { try { const ix = await fetch(JOURNAL + 'index.json', { cache: 'no-cache' }); if (!ix.ok) throw 0; const m = (await ix.json()) as { files: string[] }; const t = await Promise.all(m.files.map((f) => fetch(JOURNAL + f, { cache: 'no-cache' }).then((r) => r.text()))); if (on) set({ book: parse(t.join('\n')), state: 'ok' }) } catch { if (on) set({ book: null, state: 'none' }) } })(); return () => { on = false } }, [])
  return s
}
export function done(b: Book | null, a: string, H: number, m: string): Done { const d: Done = { t: [], s: [], r: [], p: [], q: [] }; for (const f of b?.f ?? []) { const r = b!.r.get(f.id); if (f.a !== a || f.H !== H || !f.m.startsWith(m) || r?.r === undefined) continue; d.t.push(f.t0); d.s.push(f.s0); d.r.push(r.r); d.p.push(f.p); d.q!.push(f.q) } return d }
