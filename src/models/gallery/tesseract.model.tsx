import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, cmOf, cm01, num } from './common'

type P = { shape: string; xw: number; yw: number; zw: number; d: number; thick: number; cmap: string }
type V4 = [number, number, number, number]

/** Вершины и рёбра 4-мерных многогранников. */
export function polytope(shape: string): { v: V4[]; e: [number, number][] } {
  const v: V4[] = [], e: [number, number][] = []
  if (shape === 'cell16') {
    for (let i = 0; i < 4; i++) for (const s of [1, -1]) { const p: V4 = [0, 0, 0, 0]; p[i] = s * 1.4; v.push(p) }
    for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) if (Math.floor(a / 2) !== Math.floor(b / 2)) e.push([a, b])
  } else {
    for (let k = 0; k < 16; k++) v.push([k & 1 ? 1 : -1, k & 2 ? 1 : -1, k & 4 ? 1 : -1, k & 8 ? 1 : -1])
    for (let a = 0; a < 16; a++) for (let b = a + 1; b < 16; b++) { const x = a ^ b; if ((x & (x - 1)) === 0) e.push([a, b]) }
  }
  return { v, e }
}
/** Поворот в плоскости (i, w) на угол a. */
const rot = (p: V4, i: number, a: number): V4 => { const q = [...p] as V4, c = Math.cos(a), s = Math.sin(a); q[i] = c * p[i] - s * p[3]; q[3] = s * p[i] + c * p[3]; return q }

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), poly = polytope(p.shape)
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.shape, p.xw, p.yw, p.zw, p.d, p.thick, p.cmap]} dist={7} pitch={0.35} build={(root) => {
        const { v, e } = poly
        const cyl = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true), ball = new THREE.SphereGeometry(1, 14, 10)
        const edges = e.map(() => { const m = new THREE.Mesh(cyl, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.1 })); root.add(m); return m })
        const nodes = v.map(() => { const m = new THREE.Mesh(ball, new THREE.MeshStandardMaterial({ roughness: 0.3, color: 0xffffff })); root.add(m); return m })
        const up = new THREE.Vector3(0, 1, 0), A = new THREE.Vector3(), B = new THREE.Vector3(), dir = new THREE.Vector3()
        const ang = [0, 0, 0]
        const frame = (dt: number) => {
          ang[0] += dt * p.xw; ang[1] += dt * p.yw; ang[2] += dt * p.zw
          const P3: THREE.Vector3[] = [], W: number[] = []
          for (const q of v) {
            const r = rot(rot(rot(q, 0, ang[0]), 1, ang[1]), 2, ang[2])
            const k = p.d / (p.d - r[3]) // перспективная проекция из 4D
            P3.push(new THREE.Vector3(r[0] * k, r[2] * k, r[1] * k)); W.push(r[3])
          }
          nodes.forEach((m, i) => { m.position.copy(P3[i]); m.scale.setScalar(p.thick * 2.2 * (p.d / (p.d - W[i]))) })
          e.forEach(([a, b], i) => {
            A.copy(P3[a]); B.copy(P3[b]); dir.subVectors(B, A)
            const m = edges[i], L = dir.length()
            m.position.addVectors(A, B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(up, dir.normalize())
            const s = p.thick * (p.d / (p.d - (W[a] + W[b]) / 2)); m.scale.set(s, L, s)
            const c = cm01(cm, ((W[a] + W[b]) / 2 + 1.4) / 2.8); (m.material as THREE.MeshStandardMaterial).color.setRGB(c[0], c[1], c[2])
          })
        }
        frame(0); root.scale.setScalar(0.62)
        return (_t, dt) => frame(dt)
      }} />}
      tex={['R_{XW}(\\alpha) = \\begin{pmatrix} \\cos\\alpha & 0 & 0 & -\\sin\\alpha \\\\ 0&1&0&0 \\\\ 0&0&1&0 \\\\ \\sin\\alpha & 0 & 0 & \\cos\\alpha \\end{pmatrix}', '(x, y, z) \\mapsto \\frac{\\hl{d}}{\\hl{d} - w}\\,(x, y, z)']}
      caption="Тень четырёхмерного объекта в нашем пространстве. Цвет ребра — его координата w (насколько оно «ближе» в четвёртом измерении): ближние рёбра толще и крупнее."
      facts={p.shape === 'cell16'
        ? [['Вершин', '8'], ['Рёбер', '24'], ['Граней (треуг.)', '32'], ['Ячеек (тетраэдров)', '16']]
        : [['Вершин', '16'], ['Рёбер', '32'], ['Граней (квадратов)', '24'], ['Ячеек (кубов)', '8']]}
      bar={{ name: cm, label: 'w', range: [-1.4, 1.4] }}
    />
  )
}

const speed = (key: string, label: string, def: number, plane: string) => num(key, label, -2, 2, 0.05, def,
  `Угловая скорость вращения в плоскости ${plane} — такого поворота нет в 3D: ось w «выворачивает» объект.`, 'Вращение быстрее.', 'Медленнее; 0 — нет вращения в этой плоскости, отрицательные — в обратную сторону.', '−1…1.', `Как 3D-вращение вокруг оси, но в 4D вращают в плоскости: здесь — ${plane}.`, `\\alpha_{${plane}} = \\hl{\\omega}\\,t`)

export const model = defineModel<P>({
  id: 'tesseract', name: 'Тессеракт (4D-куб)', category: 'gallery', type: 'dynamic', order: 4, View,
  summary: 'Четырёхмерный гиперкуб, вращающийся в плоскостях XW, YW, ZW, и его перспективная тень в 3D.',
  paramsSchema: [
    { key: 'shape', label: 'Фигура', kind: 'select', default: 'tesseract', options: [{ value: 'tesseract', label: 'Тессеракт (8-ячейник)' }, { value: 'cell16', label: '16-ячейник (4D-октаэдр)' }],
      details: D('Какой правильный четырёхмерный многогранник показывать.', 'Не число.', 'Не число.', 'Тессеракт — 4D-куб; 16-ячейник — двойственный ему 4D-октаэдр.', 'Как куб и октаэдр в 3D — двойственная пара.', '\\{4,3,3\\}\\ \\text{и}\\ \\{3,3,4\\}') },
    speed('xw', 'Вращение XW', 0.6, 'XW'), speed('yw', 'Вращение YW', 0, 'YW'), speed('zw', 'Вращение ZW', 0.35, 'ZW'),
    num('d', 'Расстояние проекции d', 2.2, 8, 0.1, 3, 'Расстояние от «4D-камеры» до центра по оси w.', 'Проекция почти параллельная: внутренний куб того же размера, что внешний.', 'Сильная перспектива: «дальний» куб выглядит маленьким внутри большого.', '2.5–4.', 'Как фокусное расстояние объектива.', 'k = \\frac{\\hl{d}}{\\hl{d} - w}'),
    num('thick', 'Толщина рёбер', 0.01, 0.08, 0.005, 0.03, 'Радиус трубок-рёбер.', 'Рёбра толще.', 'Рёбра тоньше.', '0.02–0.04.', 'Как толщина проволочного каркаса.', 'r = \\hl{r_0}\\,k'),
    CMAP,
  ],
  presets: [
    { name: 'Двойное вращение', params: { xw: 0.6, yw: 0, zw: 0.35 } },
    { name: 'Только XW', params: { xw: 0.8, yw: 0, zw: 0 } },
    { name: '16-ячейник', params: { shape: 'cell16', xw: 0.5, yw: 0.3, zw: 0 } },
  ],
  explanation: {
    what: '**Тессеракт** — куб в четырёх измерениях: 16 вершин (±1, ±1, ±1, ±1), соседние отличаются одной координатой. Мы видим его «тень» — перспективную проекцию в 3D, как фотография куба — 2D-тень 3D-объекта. При вращении в плоскостях с осью w кубы-ячейки «выворачиваются» друг через друга.',
    formulas: [{ tex: 'V = 2^4 = 16,\\ E = 32,\\ F = 24,\\ C = 8' }, { tex: 'V - E + F - C = 0', caption: 'Эйлерова характеристика 3-сферы' }],
    watch: 'Внутренний куб — это «дальняя» ячейка. При вращении XW он перетекает наружу и становится внешним — так выглядит поворот, которого нет в 3D. Цвет (w) показывает, какие рёбра ближе в четвёртом измерении.',
    applications: 'Многомерная геометрия, визуализация данных (4+ признаков), теоретическая физика (пространство-время), кристаллография, искусство (картина Дали «Распятие»).',
  },
})
