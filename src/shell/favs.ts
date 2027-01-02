import { useSyncExternalStore } from 'react'
import { load, save } from '../lib/storage'

/** Избранные активы: звёздочка в таблице рынка, в списке слева и в быстром поиске. */
const subs = new Set<() => void>()
let favs = load<string[]>('favs', [])
export const toggleFav = (id: string) => { favs = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id]; save('favs', favs); subs.forEach((f) => f()) }
export const useFavs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, () => favs)
