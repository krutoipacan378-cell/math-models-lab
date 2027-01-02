import { useEffect, useMemo, useState } from 'react'
import { usOpenNow } from '../lib/liveBars'
import { NEWS_TARGETS, startNewsScan, timeAgo, useNews } from '../lib/news'

const label = (a: string) => NEWS_TARGETS.find((t) => t.asset === a)?.label ?? a

/** Лента новостей под шапкой. Обновляется ступенями, чтобы строка не дёргалась на каждом ответе. */
export function Tape() {
  const news = useNews()
  useEffect(() => { startNewsScan() }, [])
  const step = news.done >= news.total ? news.total : news.done >= 6 ? 6 : news.done >= 2 ? 2 : news.items.length ? 1 : 0
  const shown = useMemo(() => news.items.slice(0, 40), [step]) // eslint-disable-line react-hooks/exhaustive-deps
  const row = (copy: boolean) => shown.map((n, i) => (
    <a key={(copy ? 'b' : 'a') + i} href={n.url} target="_blank" rel="noopener noreferrer" tabIndex={copy ? -1 : undefined} aria-hidden={copy || undefined}>
      <b className="font-semibold text-accent">{label(n.asset)}</b><span>{n.title.length > 110 ? n.title.slice(0, 108) + '…' : n.title}</span><span className="text-fg-3">{n.source}, {timeAgo(n.time)}</span>
    </a>
  ))
  return (
    <div className="tape-row">
      <div className="tape-tag">
        <span className={'dot ' + (news.running ? 'is-on' : news.items.length ? 'is-good' : '')} />
        <span>Новости{news.running ? <span className="max-sm:hidden">: {news.done} из {news.total}, {news.current}</span> : ''}</span>
        {news.running && <span className="relative hidden h-1 w-14 overflow-hidden rounded-full bg-surface-3 sm:block"><span className="absolute inset-y-0 left-0 rounded-full bg-accent transition-[width] duration-700" style={{ width: Math.round((news.done / news.total) * 100) + '%' }} /></span>}
      </div>
      <div className="tape-win">
        {shown.length ? <div key={shown.length} className="tape" style={{ animationDuration: Math.max(90, shown.length * 9) + 's' }}>{row(false)}{row(true)}</div>
          : <p className="flex h-full items-center pl-6 text-fg-3">{news.running ? 'Источники отвечают.' : 'Нет данных: источники новостей не ответили.'}</p>}
      </div>
    </div>
  )
}

export function Clock() {
  const [now, set] = useState(() => new Date())
  useEffect(() => { const t = setInterval(() => set(new Date()), 1000); return () => clearInterval(t) }, [])
  const t = (tz: string) => now.toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit', second: '2-digit' }), open = usOpenNow()
  return (
    <div className="num hidden items-center gap-4 text-[13px] text-fg-2 lg:flex">
      <span className="hidden items-center gap-2 2xl:flex"><span className={'dot ' + (open ? 'is-good' : '')} />Биржа США {open ? 'открыта' : 'закрыта'}</span>
      <span className="max-xl:hidden"><span className="text-fg-3">Нью-Йорк </span>{t('America/New_York')}</span>
      <span><span className="text-fg-3">Москва </span>{t('Europe/Moscow')}</span>
    </div>
  )
}
