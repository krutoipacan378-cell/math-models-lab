import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, colorize, num, q3 } from './common'

type P = { speed: number; phase: number; ratio: number; colorBy: string; quality: string; cmap: string; wire: boolean }
const { cos, sin, sqrt, PI } = Math

/** Тор Клиффорда в S³ (радиусы a, b, a²+b²=1), повёрнутый в плоскости XW, и стереографическая проекция из (0,0,0,1). */
export function clifford(u: number, v: number, a: number, ang: number, out: Float32Array, k: number) {
  const b = sqrt(1 - a * a)
  const x = a * cos(u), y = a * sin(u), z = b * cos(v), w = b * sin(v)
  const x2 = cos(ang) * x - sin(ang) * w, w2 = sin(ang) * x + cos(ang) * w
  let s = 1 / Math.max(1e-3, 1 - w2)
  const len = Math.hypot(x2, y, z) * s
  if (len > 9) s *= 9 / len // точки у полюса проекции уходят на бесконечность — ограничиваем
  out[k] = x2 * s; out[k + 1] = z * s; out[k + 2] = y * s
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 48, 90, 150), a = sqrt(p.ratio / (1 + p.ratio))
  return (
    <GalleryLayout
      scene={<Scene3D deps={[p.speed, p.phase, p.ratio, p.colorBy, p.quality, p.cmap, p.wire]} dist={7} pitch={0.5} build={(root) => {
        const N = n + 1, pos = new Float32Array(N * N * 3), sc = new Float32Array(N * N), idx: number[] = []
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) sc[j * N + i] = p.colorBy === 'u' ? i / n : j / n
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * N + i; idx.push(q, q + 1, q + N + 1, q, q + N + 1, q + N) }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setIndex(idx); colorize(g, sc, cm, [0, 1])
        const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.4, metalness: 0.08 }))
        root.add(mesh)
        const wire = p.wire ? new THREE.LineSegments(new THREE.WireframeGeometry(g), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 })) : null
        let ang = (p.phase * PI) / 180
        const upd = () => {
          for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) clifford((2 * PI * i) / n, (2 * PI * j) / n, a, ang, pos, (j * N + i) * 3)
          g.attributes.position.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere()
          if (wire) { wire.geometry.dispose(); wire.geometry = new THREE.WireframeGeometry(g) }
        }
        upd(); if (wire) root.add(wire)
        root.scale.setScalar(0.85)
        if (p.speed > 0) return (_t, dt) => { ang += dt * p.speed * 0.5; upd() }
      }} />}
      tex={['T = \\{(a\\cos u,\\ a\\sin u,\\ b\\cos v,\\ b\\sin v)\\} \\subset S^3', 'a^2 + b^2 = 1,\\quad a/b = \\sqrt{\\hl{\\rho}}', '(x,y,z,w) \\mapsto \\frac{(x,y,z)}{1 - w}']}
      caption="Плоский тор, живущий на трёхмерной сфере в 4D. Мы видим его стереографическую проекцию; при повороте в плоскости XW тор выворачивается наизнанку, проходя через бесконечность."
      facts={[['a', a.toFixed(3)], ['b', sqrt(1 - a * a).toFixed(3)], ['Гауссова кривизна в S³', '0 (плоский)'], ['Вершин', String((n + 1) ** 2)]]}
      bar={{ name: cm, label: p.colorBy, range: [0, 2 * PI] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'clifford-torus', name: 'Тор Клиффорда', category: 'gallery', type: 'dynamic', order: 5, View,
  summary: 'Плоский тор на 3-сфере в 4D, стереографически спроецированный в 3D и выворачивающийся при вращении.',
  paramsSchema: [
    num('speed', 'Скорость вращения XW', 0, 2, 0.05, 0.6, 'Скорость поворота тора в плоскости XW четырёхмерного пространства.', 'Тор выворачивается быстрее.', '0 — статичный кадр под углом «Фаза».', '0.3–1.', 'Как вращать глобус, но вокруг плоскости, а не оси.', '\\alpha = \\hl{\\omega}t'),
    num('phase', 'Фаза, °', 0, 360, 1, 0, 'Начальный угол поворота в плоскости XW.', 'Тор повёрнут сильнее; около 90° часть уходит в бесконечность.', 'Ближе к симметричному «бублику».', '0–360.', 'Как кадр из анимации на паузе.', '\\alpha_0 = \\hl{\\varphi}'),
    num('ratio', 'Отношение a²/b²', 0.25, 4, 0.05, 1, 'Отношение квадратов двух радиусов тора на 3-сфере. 1 — настоящий тор Клиффорда (самый симметричный).', 'Одна окружность больше другой — тор «толстый» с одной стороны.', 'Наоборот.', '1 — классика; 0.5–2.', 'Как пропорции бублика.', 'a/b = \\sqrt{\\hl{\\rho}}'),
    { key: 'colorBy', label: 'Окраска', kind: 'select', default: 'u', options: [{ value: 'u', label: 'По углу u' }, { value: 'v', label: 'По углу v' }],
      details: D('Вдоль какой из двух окружностей тора меняется цвет.', 'Не число.', 'Не число.', 'u — «меридианы», v — «параллели».', 'Как полосы на бублике вдоль и поперёк.', '\\text{цвет} = \\mathrm{cmap}(\\hl{u})') },
    QUALITY, CMAP, WIRE,
  ],
  presets: [{ name: 'Вращение', params: { speed: 0.6, phase: 0, ratio: 1 } }, { name: 'Статичный кадр', params: { speed: 0, phase: 50 } }, { name: 'Несимметричный', params: { speed: 0.5, ratio: 2.5 } }],
  explanation: {
    what: '**Тор Клиффорда** — произведение двух окружностей, лежащее на трёхмерной сфере S³ в четырёхмерном пространстве. Он **плоский**: его можно склеить из квадрата без растяжения, чего не сделать с бубликом в 3D. Стереографическая проекция переносит S³ в наше пространство, сохраняя углы.',
    formulas: [{ tex: 'S^3 = \\{x^2 + y^2 + z^2 + w^2 = 1\\}' }, { tex: 'T = S^1(a) \\times S^1(b)' }],
    watch: 'При вращении тор «выворачивается»: внутренняя сторона бублика становится внешней. Когда часть тора проходит через полюс проекции, она улетает на бесконечность и возвращается с другой стороны.',
    applications: 'Дифференциальная геометрия, гипотеза Лоусона о минимальных торах, квантовая механика спина, топология 3-многообразий, математическая анимация.',
  },
})
