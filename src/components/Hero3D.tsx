import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useTheme } from '../hooks/useTheme'

/**
 * Живая WebGL-сцена для заголовков: дышащая поверхность волатильности с сеткой,
 * бегущими по ней траекториями и облаком точек. Камера медленно облетает сцену и следует за мышью.
 */
export function Hero3D({ variant = 'surface', className = '' }: { variant?: 'surface' | 'paths'; className?: string }) {
  const host = useRef<HTMLDivElement>(null)
  const theme = useTheme()
  useEffect(() => {
    const el = host.current; if (!el) return
    const css = getComputedStyle(document.documentElement)
    const col = (v: string) => new THREE.Color(css.getPropertyValue(v).trim() || '#888')
    const accent = col('--accent'), bg = col('--bg'), fg = col('--fg')
    const dark = theme === 'dark'

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog(bg, 7, 15)
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 50)

    // поверхность
    const N = 90, SX = 6, SY = 6
    const geo = new THREE.PlaneGeometry(SX, SY, N, N)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const colors = new Float32Array(pos.count * 3)
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    const lo = dark ? new THREE.Color('#0d1020') : new THREE.Color('#dfe5ff')
    const mat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: new THREE.Color(dark ? '#334' : '#fff'), side: THREE.DoubleSide, transparent: true, opacity: 0.96 })
    const mesh = new THREE.Mesh(geo, mat)
    const wire = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: fg, wireframe: true, transparent: true, opacity: dark ? 0.07 : 0.1 }))
    scene.add(mesh, wire)

    const h = (x: number, z: number, t: number) => {
      const k = x / 2.2, T = (z + 3) / 6 + 0.15
      const smile = (0.55 * k * k - 0.22 * k) / Math.sqrt(T)
      const wave = 0.16 * Math.sin(2.1 * x + t * 0.9) * Math.cos(1.6 * z - t * 0.6) + 0.07 * Math.sin(3.3 * z + t * 1.3)
      return variant === 'paths' ? 0.25 * Math.sin(x * 1.2 + t * 0.5) * Math.cos(z * 0.9 - t * 0.4) + wave : smile + wave
    }

    // траектории (светящиеся линии по поверхности)
    const lines: { line: THREE.Line; x0: number; phase: number }[] = []
    for (let i = 0; i < (variant === 'paths' ? 9 : 5); i++) {
      const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(120 * 3), 3))
      const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: i === 0 ? accent : fg, transparent: true, opacity: i === 0 ? 1 : 0.35 }))
      scene.add(line); lines.push({ line, x0: -2.4 + i * (4.8 / Math.max(1, (variant === 'paths' ? 8 : 4))), phase: i * 1.7 })
    }
    // облако точек
    const PN = 500, pg = new THREE.BufferGeometry(), pp = new Float32Array(PN * 3), seed = Array.from({ length: PN }, () => [Math.random() * SX - SX / 2, Math.random() * SY - SY / 2, Math.random()])
    pg.setAttribute('position', new THREE.BufferAttribute(pp, 3))
    const points = new THREE.Points(pg, new THREE.PointsMaterial({ color: accent, size: 0.025, transparent: true, opacity: 0.7 }))
    scene.add(points)

    scene.add(new THREE.AmbientLight(0xffffff, dark ? 0.35 : 0.8))
    const key = new THREE.DirectionalLight(0xffffff, dark ? 1.1 : 0.8); key.position.set(3, 5, 2); scene.add(key)
    const rim = new THREE.DirectionalLight(accent, 0.9); rim.position.set(-4, 2, -3); scene.add(rim)

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }
    const onMove = (e: PointerEvent) => { const r = el.getBoundingClientRect(); mouse.tx = ((e.clientX - r.left) / r.width - 0.5) * 2; mouse.ty = ((e.clientY - r.top) / r.height - 0.5) * 2 }
    window.addEventListener('pointermove', onMove)
    const resize = () => { const w = el.clientWidth, hh = el.clientHeight; renderer.setSize(w, hh, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%'; camera.aspect = w / Math.max(1, hh); camera.updateProjectionMatrix() }
    const ro = new ResizeObserver(resize); ro.observe(el); resize()

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let raf = 0, visible = true
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) loop() }); io.observe(el)
    const c = new THREE.Color()
    const t0 = performance.now()
    const loop = () => {
      cancelAnimationFrame(raf)
      const t = reduce ? 0 : (performance.now() - t0) / 1000
      // деформация поверхности + цвет по высоте
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i), y = h(x, z, t)
        pos.setY(i, y)
        c.copy(lo).lerp(accent, Math.min(1, Math.max(0, (y + 0.3) / 1.3)))
        colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b
      }
      pos.needsUpdate = true; (geo.attributes.color as THREE.BufferAttribute).needsUpdate = true; geo.computeVertexNormals()
      for (const L of lines) {
        const a = L.line.geometry.attributes.position as THREE.BufferAttribute
        for (let k = 0; k < 120; k++) {
          const z = -SY / 2 + (k / 119) * SY, x = L.x0 + 0.35 * Math.sin(z * 0.8 + L.phase + t * 0.3)
          a.setXYZ(k, x, h(x, z, t) + 0.015, z)
        }
        a.needsUpdate = true
      }
      for (let i = 0; i < PN; i++) {
        const [x, z, s] = seed[i]
        pp[i * 3] = x; pp[i * 3 + 2] = z; pp[i * 3 + 1] = h(x, z, t) + 0.15 + ((s + t * 0.03) % 1) * 1.6
      }
      pg.attributes.position.needsUpdate = true
      mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04
      const ang = -0.9 + t * 0.06 + mouse.x * 0.35, R = 9.6, el2 = 3.6 - mouse.y * 0.8
      camera.position.set(Math.cos(ang) * R, el2, Math.sin(ang) * R); camera.lookAt(0, 0.2, 0)
      renderer.render(scene, camera)
      if (visible && !reduce && !document.hidden) raf = requestAnimationFrame(loop)
    }
    loop()
    const onVis = () => { if (!document.hidden) loop() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect()
      window.removeEventListener('pointermove', onMove); document.removeEventListener('visibilitychange', onVis)
      scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); const mm = m.material as THREE.Material | undefined; mm?.dispose?.() })
      renderer.dispose(); el.removeChild(renderer.domElement)
    }
  }, [theme, variant])
  return <div ref={host} aria-hidden className={'pointer-events-none ' + className} />
}
