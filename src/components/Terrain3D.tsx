/**
 * Рельеф вероятности. По ширине цена (слева дешевле, справа дороже), вглубь время (дальний край сейчас, ближний конец срока),
 * высота показывает, сколько посчитанных путей проходит рядом с этой ценой. Передний срез: распределение в конце срока,
 * мятная часть выше нынешней цены, коралловая ниже. Бегущие точки: настоящие пути из симулятора.
 */
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useTheme } from '../hooks/useTheme'
import { money, when } from '../quant/data'
import type { Forecast } from '../quant/useForecast'

const NX = 150, NZ = 76, W = 7.4, D = 5.4, TOP = 2.5

/** Плотность путей на сетке «цена × время», сглаженная ядром по ширине разброса в этот момент. */
function relief(f: Forecast) {
  const H = f.H, N = f.paths.length / H, half = Math.max(Math.abs(f.hist[Math.floor(f.hist.length * 0.003)]), Math.abs(f.hist[Math.floor(f.hist.length * 0.997)])) * 1.04
  const g = new Float32Array((NX + 1) * (NZ + 1)), row = new Float32Array(NX + 1); let mx = 0
  for (let j = 0; j <= NZ; j++) {
    const t = 1 + (j / NZ) * (H - 1), k = Math.min(H - 2, Math.floor(t - 1)), u = t - 1 - k; row.fill(0); let s2 = 0
    for (let i = 0; i < N; i++) {
      const v = H > 1 ? f.paths[i * H + k] * (1 - u) + f.paths[i * H + k + 1] * u : f.paths[i]; s2 += v * v
      const x = ((v / half + 1) / 2) * NX, a = Math.floor(x); if (a >= 0 && a < NX) { row[a] += 1 - (x - a); row[a + 1] += x - a }
    }
    const bw = Math.max(0.9, (Math.sqrt(s2 / N) / half) * (NX / 2) * 0.3), m = Math.ceil(bw * 3)
    for (let i = 0; i <= NX; i++) { let s = 0, w = 0; for (let d = -m; d <= m; d++) { const e = Math.exp(-0.5 * (d / bw) ** 2); w += e; if (i + d >= 0 && i + d <= NX) s += row[i + d] * e } const y = (s / w) ** 0.72; g[j * (NX + 1) + i] = y; mx = Math.max(mx, y) }
  }
  for (let i = 0; i < g.length; i++) g[i] = (g[i] / mx) * TOP
  return { g, half, N, H }
}

export default function Terrain3D({ f, className = '' }: { f: Forecast; className?: string }) {
  const host = useRef<HTMLDivElement>(null), tags = useRef<HTMLDivElement>(null), theme = useTheme()
  useEffect(() => {
    const el = host.current, box = tags.current; if (!el || !box) return
    const css = getComputedStyle(document.documentElement), col = (v: string) => new THREE.Color(css.getPropertyValue(v).trim() || '#888'), dark = theme === 'dark'
    let gl: THREE.WebGLRenderer
    try { gl = new THREE.WebGLRenderer({ antialias: true, alpha: true }) } catch { return } // без WebGL остаются цифры слева
    gl.setPixelRatio(Math.min(2, devicePixelRatio || 1)); el.appendChild(gl.domElement); gl.domElement.style.cssText = 'display:block;width:100%;height:100%'
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(30, 1, 0.1, 60), root = new THREE.Group(); scene.add(root)
    const { g, half, N, H } = relief(f), stops = (dark ? ['--d0', '--d1', '--d2', '--d3', '--d4', '--d5'] : ['--d0', '--d1', '--d2', '--d3', '--d4', '--d4']).map(col), at = [0, 0.05, 0.18, 0.4, 0.72, 1]
    const ramp = (t: number, out: THREE.Color) => { let k = 0; while (k < 4 && t > at[k + 1]) k++; return out.copy(stops[k]).lerp(stops[k + 1], Math.min(1, (t - at[k]) / (at[k + 1] - at[k]))) }
    const X = (i: number) => (i / NX - 0.5) * W, Z = (j: number) => (j / NZ - 0.5) * D
    const hAt = (x: number, j: number) => { const u = Math.max(0, Math.min(NX - 1e-3, (x / W + 0.5) * NX)), a = Math.floor(u), b = Math.max(0, Math.min(NZ - 1e-3, j)), c = Math.floor(b), p = u - a, q = b - c, s = NX + 1; return (g[c * s + a] * (1 - p) + g[c * s + a + 1] * p) * (1 - q) + (g[(c + 1) * s + a] * (1 - p) + g[(c + 1) * s + a + 1] * p) * q }
    const c = new THREE.Color(), fade = (y: number) => { const u = Math.max(0, Math.min(1, (y / TOP - 0.004) / 0.07)); return u * u * (3 - 2 * u) } // рельеф поднимается из темноты, без края плиты

    const geo = new THREE.BufferGeometry(), P = new Float32Array((NX + 1) * (NZ + 1) * 3), C = new Float32Array((NX + 1) * (NZ + 1) * 4), I: number[] = []
    for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) { const n = j * (NX + 1) + i; P.set([X(i), g[n], Z(j)], n * 3); ramp(g[n] / TOP, c); C.set([c.r, c.g, c.b, fade(g[n])], n * 4); if (i < NX && j < NZ) I.push(n, n + NX + 1, n + 1, n + 1, n + NX + 1, n + NX + 2) }
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.BufferAttribute(C, 4)); geo.setIndex(I); geo.computeVertexNormals()
    root.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.55, metalness: dark ? 0.15 : 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })))

    // линии распределения на каждом шаге: ярче там, где путей больше
    const line = (pts: number[], cols: number[] | null, color: THREE.Color, opacity: number) => {
      const b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); if (cols) b.setAttribute('color', new THREE.Float32BufferAttribute(cols, 4))
      const l = new THREE.Line(b, new THREE.LineBasicMaterial({ color: cols ? 0xffffff : color, vertexColors: !!cols, transparent: true, opacity })); root.add(l); return l
    }
    const hi = col(dark ? '--d5' : '--d5'), acc = col('--accent'), fg = col('--fg'), good = col('--good'), bad = col('--bad')
    for (let j = 0; j < NZ; j += 3) { const p: number[] = [], k: number[] = []; for (let i = 0; i <= NX; i++) { const y = g[j * (NX + 1) + i]; p.push(X(i), y + 0.006, Z(j)); const t = Math.min(1, y / TOP / 0.6); c.copy(stops[1]).lerp(t < 0.5 ? acc : hi, t < 0.5 ? t * 2 : (t - 0.5) * 1.2 + 0.2); k.push(c.r, c.g, c.b, 0.12 + 0.88 * fade(y)) } line(p, k, fg, dark ? 0.6 : 0.45) }
    // цена сейчас, протянутая по рельефу
    { const p: number[] = []; for (let j = 0; j <= NZ; j++) p.push(0, hAt(0, j) + 0.014, Z(j)); line(p, null, fg, 0.9) }

    // передний срез: итоговое распределение
    for (const side of [-1, 1]) {
      const b = new THREE.BufferGeometry(), p: number[] = [], k: number[] = [], ix: number[] = [], tone = side > 0 ? good : bad, a0 = side > 0 ? NX / 2 : 0
      for (let i = 0; i <= NX / 2; i++) { const x = X(a0 + i), y = g[NZ * (NX + 1) + a0 + i]; p.push(x, y, D / 2, x, -0.42, D / 2); k.push(tone.r, tone.g, tone.b, dark ? 0.62 : 0.72, tone.r, tone.g, tone.b, 0); if (i < NX / 2) { const q = i * 2; ix.push(q, q + 1, q + 2, q + 2, q + 1, q + 3) } }
      b.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); b.setAttribute('color', new THREE.Float32BufferAttribute(k, 4)); b.setIndex(ix)
      root.add(new THREE.Mesh(b, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, side: THREE.DoubleSide, depthWrite: false })))
      const e: number[] = []; for (let i = 0; i <= NX / 2; i++) e.push(X(a0 + i), g[NZ * (NX + 1) + a0 + i] + 0.01, D / 2 + 0.004); line(e, null, tone, 1)
    }

    // точки бегут по настоящим путям
    const M = 260, pp = new Float32Array(M * 3), pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(pp, 3))
    const dots = new THREE.Points(pg, new THREE.PointsMaterial({ color: dark ? hi : acc, size: 0.038, transparent: true, opacity: dark ? 0.85 : 0.6 })); root.add(dots)

    scene.add(new THREE.AmbientLight(0xffffff, dark ? 1.5 : 2.3)); const key = new THREE.DirectionalLight(0xffffff, dark ? 2.1 : 1.3); key.position.set(-4, 6, 3); scene.add(key)
    const rim = new THREE.DirectionalLight(acc, dark ? 2.4 : 0.6); rim.position.set(5, 2, -4); scene.add(rim)

    const q = f.sum.q, s0 = f.h.c[f.h.c.length - 1], cr = f.h.mode.kind === 'crypto', last = f.h.t[f.h.t.length - 1], hm = (t: number) => new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    const px = (v: number) => ((v / half) * W) / 2
    const L: [number, number, number, string, string][] = [
      [px(q[1]), -0.5, D / 2, money(s0 * Math.exp(q[1])), 'c'], [0, -0.5, D / 2, money(s0), 'now'], [px(q[5]), -0.5, D / 2, money(s0 * Math.exp(q[5])), 'c'],
      [0.3, TOP * 0.97, -D / 2, cr ? `сейчас, ${hm(last)}` : when(f.h.mode, last), 'l'], [W / 2 + 0.12, 0, D / 2, cr ? hm(last + H * 300000) : `+${H} дн.`, 'l'],
    ]
    box.replaceChildren(...L.map(([, , , t, k]) => { const s = document.createElement('span'); s.textContent = t; s.dataset.k = k; return s }))

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 }, move = (e: PointerEvent) => { const r = el.getBoundingClientRect(); mouse.tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2)); mouse.ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2)) }
    addEventListener('pointermove', move)
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches, t0 = performance.now(), v3 = new THREE.Vector3(); let raf = 0, on = true, w = 1, h = 1
    const draw = () => {
      cancelAnimationFrame(raf); const t = reduce ? 9 : (performance.now() - t0) / 1000, grow = reduce ? 1 : 1 - (1 - Math.min(1, t / 1.4)) ** 3; root.scale.y = Math.max(0.001, grow)
      for (let i = 0; i < M; i++) { const path = (i * 37) % N, u = ((t * 0.055 + i * 0.6180339) % 1) * (H - 1), k = Math.min(H - 2, Math.floor(u)), x = H > 1 ? px(f.paths[path * H + k] * (1 - u + k) + f.paths[path * H + k + 1] * (u - k)) : 0, j = (u / Math.max(1, H - 1)) * NZ; if (Math.abs(x) > W / 2) { pp.set([0, -9, 0], i * 3); continue } pp.set([x, hAt(x, j) + 0.04, (j / NZ - 0.5) * D], i * 3) }
      pg.attributes.position.needsUpdate = true
      mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04
      const a = 0.5 + 0.1 * Math.sin(t * 0.16) + mouse.x * 0.16, R = 15.4 * Math.min(1.42, Math.max(1, 1.02 / (w / h))), e = 0.5 - mouse.y * 0.07
      cam.position.set(Math.sin(a) * Math.cos(e) * R, Math.sin(e) * R, Math.cos(a) * Math.cos(e) * R); cam.lookAt(w > 560 ? -0.45 : 0.25, 0.12, 0); gl.render(scene, cam)
      L.forEach(([x, y, z], i) => { v3.set(x, y, z).project(cam); const s = box.children[i] as HTMLElement; if (s) s.style.transform = `translate(${Math.min(w - 64, ((v3.x + 1) / 2) * w)}px, ${((1 - v3.y) / 2) * h}px)` })
      if (on && !reduce && !document.hidden) raf = requestAnimationFrame(draw)
    }
    const size = () => { w = el.clientWidth || 1; h = el.clientHeight || 1; gl.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); draw() }
    const ro = new ResizeObserver(size); ro.observe(el); size()
    const io = new IntersectionObserver(([x]) => { on = x.isIntersecting; if (on) draw() }); io.observe(el)
    const vis = () => { if (!document.hidden) draw() }; document.addEventListener('visibilitychange', vis)
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); removeEventListener('pointermove', move); document.removeEventListener('visibilitychange', vis); scene.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose?.(); (m.material as THREE.Material | undefined)?.dispose?.() }); gl.dispose(); gl.domElement.remove() }
  }, [f, theme])
  return (
    <div className={'terrain ' + className} role="img" aria-label="Рельеф вероятности: по ширине цена, вглубь время, высота показывает долю посчитанных путей">
      <div ref={host} className="absolute inset-0" /><div ref={tags} className="terrain-tags" aria-hidden />
    </div>
  )
}
