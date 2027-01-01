import { useEffect, useRef, useState } from 'react'

/** Анимация «во времени»: индекс кадра от 0 до n-1, Play/Pause, скорость. */
export function usePlayback(n: number, opts: { fps?: number; autoplay?: boolean; loop?: boolean; start?: number } = {}) {
  const { loop = false } = opts
  // кто просил не двигать: сразу последний кадр, запуск только кнопкой
  const autoplay = !!opts.autoplay && !matchMedia('(prefers-reduced-motion: reduce)').matches
  const [idx, setIdx] = useState(opts.start ?? (autoplay ? 0 : Math.max(0, n - 1)))
  const [playing, setPlaying] = useState(autoplay)
  const [speed, setSpeed] = useState(1)
  const raf = useRef(0)
  const nRef = useRef(n)
  nRef.current = n

  useEffect(() => { setIdx((i) => Math.min(i, Math.max(0, n - 1))) }, [n])

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    let acc = 0
    const tick = (now: number) => {
      const dt = now - last; last = now
      // весь ряд проигрывается примерно за 8 секунд при speed = 1
      acc += (dt / 8000) * nRef.current * speed
      const step = Math.floor(acc)
      if (step > 0) {
        acc -= step
        setIdx((i) => {
          const j = i + step
          if (j >= nRef.current - 1) {
            if (loop) return 0
            setPlaying(false)
            return nRef.current - 1
          }
          return j
        })
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf.current)
  }, [playing, speed, loop])

  return {
    idx, setIdx, playing, speed, setSpeed,
    toggle: () => {
      if (!playing && idx >= nRef.current - 1) setIdx(0)
      setPlaying((p) => !p)
    },
    restart: () => { setIdx(0); setPlaying(true) },
    pause: () => setPlaying(false),
  }
}
export type Playback = ReturnType<typeof usePlayback>
