import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, WIRE, cmOf, fit, num, parametric, q3, surface, type Vec3 } from './common'

type P = { N: number; w: number; R: number; edge: boolean; quality: string; cmap: string; wire: boolean }
const { cos, sin, PI } = Math

/** Лента с N полуоборотами: центр движется по окружности радиуса R, отрезок шириной 2w поворачивается на N·π. */
const band = (N: number, R: number) => (u: number, v: number): Vec3 => [(R + v * cos((N * u) / 2)) * cos(u), v * sin((N * u) / 2), (R + v * cos((N * u) / 2)) * sin(u)]

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), n = q3(p.quality, 120, 240, 420), N = Math.round(p.N)
  const odd = N % 2 === 1
  return (
    <GalleryLayout
      scene={<Scene3D deps={[N, p.w, p.R, p.edge, p.quality, p.cmap, p.wire]} dist={6} pitch={0.55} build={(root) => {
        const f = band(N, p.R)
        const g = parametric(f, n, 16, [0, 2 * PI], [-p.w, p.w], (u) => u, cm, [0, 2 * PI])
        const grp = new THREE.Group(); grp.add(surface(g, p.wire))
        if (p.edge) {
          // граница: при нечётном N — одна кривая длиной два оборота, при чётном — две отдельные
          const mk = (sgn: number, turns: number, color: number) => {
            const pts: THREE.Vector3[] = []
            for (let i = 0; i < 400 * turns; i++) { const u = (2 * PI * turns * i) / (400 * turns); pts.push(new THREE.Vector3(...f(u, sgn * p.w))) }
            grp.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 400 * turns, 0.025, 6, true), new THREE.MeshBasicMaterial({ color })))
          }
          if (odd) mk(1, 2, 0xffffff); else { mk(1, 1, 0xffffff); mk(-1, 1, 0xffcc33) }
        }
        root.add(grp); fit(grp, 2.2)
      }} />}
      tex={['\\vec r(u,v) = \\begin{pmatrix} (R + v\\cos\\frac{\\hl{N}u}{2})\\cos u \\\\ v\\sin\\frac{\\hl{N}u}{2} \\\\ (R + v\\cos\\frac{\\hl{N}u}{2})\\sin u \\end{pmatrix}', 'u\\in[0,2\\pi],\\ v\\in[-w, w]']}
      caption={odd ? 'Нечётное число полуоборотов: у ленты одна сторона и один край (белая линия обходит ленту дважды).' : 'Чётное число полуоборотов: две стороны и два отдельных края (белый и жёлтый) — это уже не лента Мёбиуса, а перекрученное кольцо.'}
      facts={[['Полуоборотов N', String(N)], ['Сторон', odd ? '1 (неориентируема)' : '2 (ориентируема)'], ['Краёв (компонент границы)', odd ? '1' : '2'], ['Эйлерова характеристика', '0']]}
      bar={{ name: cm, label: 'u', range: [0, 2 * PI] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'mobius-strip', name: 'Лента Мёбиуса · N полуоборотов', category: 'gallery', type: 'analytic', order: 2, View,
  summary: 'Лента с одной стороной и одним краем; при чётном числе полуоборотов — снова двусторонняя.',
  paramsSchema: [
    num('N', 'Полуоборотов N', 1, 9, 1, 1, 'Сколько раз лента поворачивается на 180° за один обход кольца.', 'Лента сильнее перекручена; при нечётном N она остаётся односторонней.', 'Меньше витков; N=1 — классическая лента Мёбиуса.', '1–5 наглядно.', 'N=1 — Мёбиус, N=2 — обычное кольцо с полным оборотом, N=3 — край завязан в узел-трилистник.', 'v\\sin\\frac{\\hl{N}u}{2}'),
    num('w', 'Полуширина w', 0.1, 1.2, 0.05, 0.5, 'Половина ширины ленты.', 'Лента шире, перекрут заметнее; при w близком к R лента самопересекается.', 'Узкая лента — почти кривая.', '0.3–0.8.', 'Как ширина бумажной полоски.', 'v\\in[-\\hl{w},\\hl{w}]'),
    num('R', 'Радиус кольца R', 1, 3, 0.05, 1.6, 'Радиус окружности, по которой движется середина ленты.', 'Кольцо больше, лента выглядит тоньше.', 'Кольцо меньше, перекрут плотнее.', '1.2–2.', 'Как длина полоски бумаги перед склейкой.', '(\\hl{R} + v\\cos\\tfrac{Nu}{2})\\cos u'),
    { key: 'edge', label: 'Подсветить край', kind: 'boolean', default: true,
      details: D('Рисует границу ленты светящейся трубкой.', 'Включено — видно, сколько у ленты краёв.', 'Выключено — только поверхность.', 'Нечётное N — один край, чётное — два.', 'Проведите пальцем по краю бумажной ленты Мёбиуса — вернётесь, обойдя оба «края».', '\\partial M') },
    QUALITY, CMAP, WIRE,
  ],
  presets: [
    { name: 'Классика (N=1)', params: { N: 1, w: 0.5 } },
    { name: 'Кольцо (N=2)', params: { N: 2, w: 0.5 } },
    { name: 'Трилистник (N=3)', params: { N: 3, w: 0.45 } },
  ],
  explanation: {
    what: 'Возьмите полоску бумаги, поверните один конец на 180° и склейте — получится **лента Мёбиуса**: у неё одна сторона и один край. Муравей обойдёт обе «стороны», не переползая через край. Если полуоборотов чётное число, лента снова становится двусторонней.',
    formulas: [{ tex: '\\chi(M) = 0', caption: 'Эйлерова характеристика' }, { tex: 'K = M \\cup_\\partial M', caption: 'Две ленты Мёбиуса, склеенные по краю, дают бутылку Клейна' }],
    watch: 'Цвет идёт вдоль ленты. Переключайте N между нечётным и чётным и смотрите на число краёв в «Показателях». При N=3 край ленты образует узел-трилистник.',
    applications: 'Топология, конвейерные ленты (изнашиваются равномерно с «обеих» сторон), резисторы Мёбиуса без индуктивности, молекулы-ленты в химии, архитектура и скульптура.',
  },
})
