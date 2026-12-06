import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { cmapWith, GalleryLayout, QUALITY, cmOf, cm01, num, q3 } from './common'

type P = { n: number; m: number; mix: string; amp: number; speed: number; sand: boolean; quality: string; cmap: string }
const { cos, PI } = Math

/** Мода квадратной пластины со свободными краями (приближение Ритца): u = cos nπx·cos mπy ± cos mπx·cos nπy. */
export const chladni = (n: number, m: number, sgn: number) => (x: number, y: number) => (cos(n * PI * x) * cos(m * PI * y) + sgn * cos(m * PI * x) * cos(n * PI * y)) / 2

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), N = q3(p.quality, 70, 120, 190), n = Math.round(p.n), m = Math.round(p.m), sgn = p.mix === 'minus' ? -1 : 1
  const degenerate = n === m && sgn === -1
  return (
    <GalleryLayout
      scene={<Scene3D deps={[n, m, sgn, p.amp, p.speed, p.sand, p.quality, p.cmap]} dist={7.2} pitch={0.75} build={(root) => {
        const f = chladni(n, m, sgn), K = N + 1
        const pos = new Float32Array(K * K * 3), col = new Float32Array(K * K * 3), base = new Float32Array(K * K), idx: number[] = []
        for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
          const k = j * K + i, x = i / N, y = j / N, v = f(x, y)
          base[k] = v; pos[k * 3] = (x - 0.5) * 4; pos[k * 3 + 2] = (y - 0.5) * 4
          col.set(cm01(cm, 0.5 + v / 2), k * 3)
        }
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * K + i; idx.push(a, a + 1, a + K + 1, a, a + K + 1, a + K) }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx)
        root.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.05 })))
        // «песок» собирается на узловых линиях, где пластина не колеблется
        let sand: THREE.Points | null = null
        if (p.sand) {
          const S = q3(p.quality, 6000, 14000, 30000), sp: number[] = []
          for (let t = 0; sp.length < S * 3 && t < S * 60; t++) { const x = Math.random(), y = Math.random(); if (Math.abs(f(x, y)) < 0.035) sp.push((x - 0.5) * 4, 0, (y - 0.5) * 4) }
          const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sp), 3))
          sand = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xf5e6c8, size: 0.022 })); root.add(sand)
        }
        const set = (ph: number) => { for (let k = 0; k < K * K; k++) pos[k * 3 + 1] = base[k] * p.amp * ph; g.attributes.position.needsUpdate = true; g.computeVertexNormals() }
        set(1)
        if (p.speed > 0) return (t) => set(cos(t * p.speed * 3))
      }} />}
      tex={['u(x,y,t) = \\big[\\cos \\hl{n}\\pi x \\cos \\hl{m}\\pi y', '\\quad \\pm\\cos m\\pi x \\cos n\\pi y\\big]\\cos\\omega t', '\\nabla^4 u = \\frac{\\rho h \\omega^2}{D}\\,u']}
      caption="Пластина колеблется вверх-вниз; цвет — знак и величина смещения. Светлые точки — песок: он скатывается с колеблющихся участков и собирается на узловых линиях, где u = 0."
      facts={[['Мода', `(${n}, ${m}) ${sgn > 0 ? '+' : '−'}`], ['Частота ω ∝', String(n * n + m * m)], ['Сетка', `${N} × ${N}`], ...(degenerate ? [['Внимание', 'при n = m и «−» мода нулевая'] as [string, string]] : [])]}
      bar={{ name: cm, label: 'смещение u', range: [-1, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'chladni', name: 'Фигуры Хладни', category: 'gallery', type: 'dynamic', order: 30, View,
  summary: 'Собственные колебания квадратной пластины: анимированная мембрана и песок на узловых линиях.',
  paramsSchema: [
    num('n', 'Мода n', 1, 10, 1, 3, 'Число полуволн вдоль оси x в первом слагаемом.', 'Узор мельче, частота выше.', 'Узор крупнее, частота ниже.', '1–8.', 'Как номер гармоники струны, но в 2D.', '\\cos \\hl{n}\\pi x'),
    num('m', 'Мода m', 1, 10, 1, 5, 'Число полуволн вдоль оси y в первом слагаемом.', 'Узор мельче по y.', 'Крупнее по y.', '1–8, обычно m ≠ n.', 'Пара (3, 5) даёт классический «крест с кольцами».', '\\cos \\hl{m}\\pi y'),
    { key: 'mix', label: 'Комбинация', kind: 'select', default: 'minus', options: [{ value: 'minus', label: 'Разность (−)' }, { value: 'plus', label: 'Сумма (+)' }],
      details: D('Знак, с которым складываются две симметричные моды. У квадрата частоты мод (n, m) и (m, n) совпадают, поэтому реальная пластина колеблется их смесью.', 'Не число.', 'Не число.', '«−» и «+» дают два разных узора для одной частоты.', 'Как два аккорда из одних и тех же нот.', 'u_{nm} \\hl{\\pm} u_{mn}') },
    num('amp', 'Амплитуда', 0.1, 1.2, 0.05, 0.45, 'Насколько сильно пластина прогибается на картинке (условно, для наглядности).', 'Колебания заметнее.', 'Почти плоская пластина.', '0.3–0.6.', 'Как громкость звука, возбуждающего пластину.', 'u = \\hl{A}\\,\\varphi_{nm}\\cos\\omega t'),
    num('speed', 'Скорость анимации', 0, 3, 0.1, 1, 'Скорость показа колебаний (реальная частота — сотни герц).', 'Быстрее колеблется.', '0 — застывший кадр в максимуме.', '0.5–1.5.', 'Как замедленная съёмка.', '\\cos(\\hl{\\omega} t)'),
    { key: 'sand', label: 'Песок на узловых линиях', kind: 'boolean', default: true,
      details: D('Рисует частицы там, где смещение почти нулевое — так выглядит опыт Хладни с песком на пластине.', 'Включено — видны узловые линии.', 'Выключено — только мембрана.', '—', 'Хладни посыпал медную пластину песком и водил смычком по краю (1787).', '|u(x,y)| < \\hl{\\varepsilon}') },
    QUALITY, cmapWith('coolwarm'),
  ],
  presets: [{ name: '(3, 5) −', params: { n: 3, m: 5, mix: 'minus' } }, { name: '(2, 4) +', params: { n: 2, m: 4, mix: 'plus' } }, { name: '(4, 9) −', params: { n: 4, m: 9, mix: 'minus' } }],
  explanation: {
    what: 'Если провести смычком по краю металлической пластины, посыпанной песком, она зазвучит, а песок соберётся в узор — **фигуру Хладни**. Каждая частота возбуждает свою моду колебаний; песок скатывается с колеблющихся мест и остаётся на неподвижных **узловых линиях**.',
    formulas: [{ tex: 'D\\nabla^4 u + \\rho h\\,\\partial_t^2 u = 0', caption: 'Уравнение изгиба пластины' }, { tex: '\\omega_{nm} \\propto n^2 + m^2' }],
    watch: 'Песок (светлые точки) лежит ровно там, где цвет нейтральный. Увеличивайте n и m — узор дробится, частота растёт. Переключайте «+» и «−»: одна частота — два разных узора.',
    applications: 'Акустика скрипок и гитар (настройка дек), проектирование динамиков, неразрушающий контроль, вибрации деталей машин, киматика в искусстве.',
  },
})
