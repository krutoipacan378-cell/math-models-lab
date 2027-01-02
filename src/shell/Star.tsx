import { toggleFav, useFavs } from './favs'

export function Star({ id, name }: { id: string; name: string }) {
  const on = useFavs().includes(id)
  return (
    <button type="button" className="star" aria-pressed={on} aria-label={on ? `Убрать ${name} из избранного` : `Добавить ${name} в избранное`} onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggleFav(id) }}>
      <svg width="16" height="16" viewBox="0 0 20 20" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden><path d="m10 2.8 2.2 4.6 5 .7-3.6 3.5.9 5L10 14.2l-4.5 2.4.9-5L2.8 8.1l5-.7Z" /></svg>
    </button>
  )
}
