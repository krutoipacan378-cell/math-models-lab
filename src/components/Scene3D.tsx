import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useTheme } from '../hooks/useTheme'

export type SceneCtx = { camera: THREE.PerspectiveCamera; renderer: THREE.WebGLRenderer; scene: THREE.Scene; size: () => { w: number; h: number } }
/** build наполняет root объектами и может вернуть функцию анимации tick(t, dt), вызываемую каждый кадр. */
export type BuildFn = (root: THREE.Group, ctx: SceneCtx) => void | ((t: number, dt: number) => void)

function disposeTree(o: THREE.Object3D) {
  o.traverse((c) => {
    const m = c as THREE.Mesh
    m.geometry?.dispose?.()
    const mat = m.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.()
  })
}

/**
 * WebGL-сцена галереи в стиле Терминала: drag — вращать, wheel — масштаб, медленное авто-вращение,
 * пока пользователь не взял управление. Пересобирается при изменении deps.
 */
export function Scene3D({ build, deps, height = 520, dist = 6, pitch = 0.45, autoRotate = true, hint = true }: {
  build: BuildFn; deps: unknown[]; height?: number; dist?: number; pitch?: number; autoRotate?: boolean; hint?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const st = useRef<{ ctx: SceneCtx; root: THREE.Group; tick: ((t: number, dt: number) => void) | null; view: { yaw: number; pitch: number; dist: number }; touched: boolean; render: () => void } | null>(null)
  const theme = useTheme()

  // каркас: renderer, камера, свет, управление — создаётся один раз
  useEffect(() => {
    const el = host.current; if (!el) return
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    el.appendChild(renderer.domElement)
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%'; renderer.domElement.style.display = 'block'
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 200)
    scene.add(new THREE.AmbientLight(0xffffff, 0.55))
    const key = new THREE.DirectionalLight(0xffffff, 1.15); key.position.set(4, 6, 5); scene.add(key)
    const fill = new THREE.DirectionalLight(0x8fa8ff, 0.55); fill.position.set(-5, -2, -4); scene.add(fill)
    const root = new THREE.Group(); scene.add(root)
    const size = () => ({ w: el.clientWidth, h: el.clientHeight })
    const ctx: SceneCtx = { camera, renderer, scene, size }
    const view = { yaw: 0.7, pitch, dist }
    const place = () => {
      const { yaw, pitch: p, dist: d } = view
      camera.position.set(Math.cos(p) * Math.sin(yaw) * d, Math.sin(p) * d, Math.cos(p) * Math.cos(yaw) * d); camera.lookAt(0, 0, 0)
    }
    const resize = () => { const { w, h } = size(); renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix() }
    const render = () => { place(); renderer.render(scene, camera) }
    st.current = { ctx, root, tick: null, view, touched: false, render }
    const ro = new ResizeObserver(() => { resize(); render() }); ro.observe(el); resize()

    // управление мышью и пальцем
    let drag: { x: number; y: number; yaw: number; pitch: number } | null = null
    const down = (e: PointerEvent) => { st.current!.touched = true; drag = { x: e.clientX, y: e.clientY, yaw: view.yaw, pitch: view.pitch }; renderer.domElement.setPointerCapture(e.pointerId) }
    const move = (e: PointerEvent) => { if (!drag) return; view.yaw = drag.yaw - (e.clientX - drag.x) * 0.008; view.pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + (e.clientY - drag.y) * 0.006)) }
    const up = () => { drag = null }
    const wheel = (e: WheelEvent) => { e.preventDefault(); st.current!.touched = true; view.dist = Math.max(dist * 0.3, Math.min(dist * 3, view.dist * (e.deltaY < 0 ? 0.92 : 1.08))) }
    const cv = renderer.domElement
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up)
    cv.addEventListener('wheel', wheel, { passive: false })
    cv.style.touchAction = 'none'; cv.style.cursor = 'grab'

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0, visible = true, last = performance.now()
    const t0 = performance.now()
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) { cancelAnimationFrame(raf); raf = requestAnimationFrame(loop) } }); io.observe(el)
    const loop = (now: number) => {
      const s = st.current; if (!s) return
      const dt = Math.min(0.05, (now - last) / 1000); last = now
      if (autoRotate && !s.touched && !reduce) view.yaw += dt * 0.25
      s.tick?.((now - t0) / 1000, dt)
      render()
      if (visible && !document.hidden) raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    const onVis = () => { if (!document.hidden) { cancelAnimationFrame(raf); last = performance.now(); raf = requestAnimationFrame(loop) } }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', onVis)
      cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.removeEventListener('wheel', wheel)
      disposeTree(scene); renderer.dispose(); el.removeChild(cv); st.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // содержимое: пересобирается при смене параметров
  useEffect(() => {
    const s = st.current; if (!s) return
    for (const c of [...s.root.children]) { s.root.remove(c); disposeTree(c) }
    s.tick = build(s.root, s.ctx) || null
    s.render()
  }, [...deps, theme]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative select-none" style={{ height }}>
      <div ref={host} className="absolute inset-0" />
      {hint && <div className="num pointer-events-none absolute bottom-2 right-3 text-[9.5px] uppercase tracking-[0.14em] text-fg-3">drag — вращать · wheel — масштаб · auto-rotate</div>}
    </div>
  )
}
