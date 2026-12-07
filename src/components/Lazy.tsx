import { useEffect, useRef, useState, type ReactNode } from 'react'

/** Монтирует содержимое, только когда блок приближается к экрану (за 800 px). Один раз смонтированное остаётся. */
export function Lazy({ children, minHeight = 320 }: { children: ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [on, setOn] = useState(false)
  useEffect(() => {
    const el = ref.current; if (!el || on) return
    if (typeof IntersectionObserver === 'undefined') { setOn(true); return }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setOn(true); io.disconnect() } }, { rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [on])
  return <div ref={ref} className="space-y-4" style={on ? undefined : { minHeight }}>{on ? children : null}</div>
}

/** true, пока элемент виден на экране (для анимаций). */
export function useVisible<T extends Element>(ref: React.RefObject<T | null>) {
  const vis = useRef(false)
  useEffect(() => {
    const el = ref.current; if (!el || typeof IntersectionObserver === 'undefined') { vis.current = true; return }
    const io = new IntersectionObserver((es) => { vis.current = es.some((e) => e.isIntersecting) })
    io.observe(el)
    return () => io.disconnect()
  }, [ref])
  return vis
}
