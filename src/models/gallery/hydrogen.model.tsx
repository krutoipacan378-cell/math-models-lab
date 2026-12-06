import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { useTask } from '../../hooks/useWorker'
import { D } from '../../details/common'
import { cmapWith, GalleryLayout, QUALITY, cmOf, cm01, num, q3 } from './common'

type P = { n: number; l: number; m: number; colorBy: string; size: number; quality: string; cmap: string }
type R = { pos: Float32Array; sign: Float32Array; dens: Float32Array; Rmax: number; got: number; tries: number }
const LETTER = ['s', 'p', 'd', 'f', 'g']
const REAL: Record<string, string> = { '1,-1': 'y', '1,0': 'z', '1,1': 'x', '2,-2': 'xy', '2,-1': 'yz', '2,0': 'z²', '2,1': 'xz', '2,2': 'x²−y²' }
/** Допустимые квантовые числа: 0 ≤ l < n, |m| ≤ l. */
export const clampQN = (n: number, l: number, m: number) => { const L = Math.max(0, Math.min(Math.round(l), Math.round(n) - 1)); return { n: Math.round(n), l: L, m: Math.max(-L, Math.min(L, Math.round(m))) } }

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), q = clampQN(p.n, p.l, p.m), count = q3(p.quality, 15000, 45000, 110000)
  const { result, busy } = useTask<R>('gallery.hydrogen', { ...q, count, seed: 7 }, { debounce: 150 }) as { result: R | null; busy: boolean }
  const name = `${q.n}${LETTER[q.l] ?? '?'}${REAL[`${q.l},${q.m}`] ? `_{${REAL[`${q.l},${q.m}`]}}` : q.l > 0 ? ` (m=${q.m})` : ''}`
  return (
    <GalleryLayout
      scene={<Scene3D deps={[result, p.colorBy, p.size, p.cmap]} dist={6} build={(root) => {
        if (!result || !result.got) return
        const m = result.got, col = new Float32Array(m * 3), pos = new Float32Array(m * 3), k = 2.2 / result.Rmax
        for (let i = 0; i < m; i++) {
          pos[i * 3] = result.pos[i * 3] * k; pos[i * 3 + 1] = result.pos[i * 3 + 1] * k; pos[i * 3 + 2] = result.pos[i * 3 + 2] * k
          const c = p.colorBy === 'phase' ? (result.sign[i] > 0 ? cm01(cm, 0.85) : cm01(cm, 0.15)) : cm01(cm, Math.pow(result.dens[i], 0.35))
          col.set(c, i * 3)
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3))
        root.add(new THREE.Points(g, new THREE.PointsMaterial({ size: p.size * 0.012, vertexColors: true, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true })))
        // ядро
        root.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff })))
      }} />}
      tex={[`\\psi_{${q.n}${q.l}${q.m}}(r,\\theta,\\varphi) = R_{\\hl{n}\\hl{l}}(r)\\,Y_{\\hl{l}}^{\\hl{m}}(\\theta,\\varphi)`, 'R_{nl} \\propto e^{-r/n}\\,\\Big(\\frac{2r}{n}\\Big)^{l} L_{n-l-1}^{2l+1}\\Big(\\frac{2r}{n}\\Big)', `E_n = -\\frac{13.6\\ \\text{эВ}}{n^2} = ${(-13.6 / (q.n * q.n)).toFixed(2)}\\ \\text{эВ}`]}
      caption={`Орбиталь ${name.replace(/_\{(.+)\}/, ' $1')}: точки выбраны случайно с вероятностью |ψ|² — где облако гуще, там электрон бывает чаще. ${p.colorBy === 'phase' ? 'Два цвета — знак волновой функции (фаза).' : 'Цвет — плотность |ψ|².'}`}
      facts={[['Орбиталь', name.replace(/_\{(.+)\}/, ' $1')], ['Радиальных узлов', String(q.n - q.l - 1)], ['Угловых узлов', String(q.l)], ['Точек', `${result?.got.toLocaleString('ru-RU') ?? '…'}`], ['Статус', busy ? 'считается…' : 'готово']]}
      bar={p.colorBy === 'phase' ? undefined : { name: cm, label: '(|ψ|²)^0.35, норм.', range: [0, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'hydrogen-orbitals', name: 'Орбитали атома водорода', category: 'gallery', type: 'stochastic', order: 32, View,
  summary: 'Облако точек с плотностью |ψ|² для квантовых чисел n, l, m — формы s, p, d, f-орбиталей.',
  paramsSchema: [
    num('n', 'Главное число n', 1, 5, 1, 3, 'Энергетический уровень: определяет размер орбитали и энергию.', 'Орбиталь крупнее, больше сферических узлов, энергия ближе к нулю.', 'Компактнее, электрон связан сильнее.', '1–4.', 'n = 1 — основное состояние, 13.6 эВ ионизации.', 'E_n = -13.6/\\hl{n}^2'),
    num('l', 'Орбитальное число l', 0, 4, 1, 2, 'Форма орбитали: 0 — s (шар), 1 — p (гантель), 2 — d (лепестки), 3 — f. Должно быть меньше n (исправляется автоматически).', 'Больше лепестков, больше угловых узловых плоскостей.', 'Форма проще; l = 0 — сферически симметрична.', '0 ≤ l ≤ n−1.', '3d — «четырёхлистник» в химии переходных металлов.', 'Y_{\\hl{l}}^{m}'),
    num('m', 'Магнитное число m', -4, 4, 1, 0, 'Ориентация орбитали в пространстве. |m| ≤ l (исправляется автоматически).', 'Другие ориентации лепестков.', 'Другие ориентации лепестков.', '−l…l.', 'Для p: m = −1, 0, 1 — орбитали p_y, p_z, p_x.', 'Y_l^{\\hl{m}}'),
    { key: 'colorBy', label: 'Окраска', kind: 'select', default: 'phase', options: [{ value: 'phase', label: 'Фаза (знак ψ)' }, { value: 'density', label: 'Плотность |ψ|²' }],
      details: D('Что показывать цветом: знак волновой функции или плотность вероятности.', 'Не число.', 'Не число.', 'Фаза важна для химических связей; плотность — для формы облака.', 'Две краски для «гребней» и «впадин» волны.', '\\text{цвет} = \\mathrm{sign}(\\hl{\\psi})\\ \\text{или}\\ |\\psi|^2') },
    num('size', 'Размер точек', 0.5, 4, 0.1, 1.6, 'Размер одной точки облака.', 'Облако плотнее и ярче.', 'Тоньше, лучше видна структура.', '1–2.5.', 'Как размер пикселя.', 's = \\hl{s_0}'),
    QUALITY, cmapWith('coolwarm'),
  ],
  presets: [{ name: '1s', params: { n: 1, l: 0, m: 0 } }, { name: '2p_z', params: { n: 2, l: 1, m: 0 } }, { name: '3d_z²', params: { n: 3, l: 2, m: 0 } }, { name: '4f', params: { n: 4, l: 3, m: 1 } }],
  explanation: {
    what: 'Электрон в атоме — не шарик на орбите, а **волна вероятности** ψ. Квадрат её модуля |ψ|² показывает, где электрон вероятнее найти. Решение уравнения Шрёдингера для водорода — произведение радиальной части (полином Лагерра × экспонента) и сферической гармоники. Мы выбираем точки случайно с вероятностью |ψ|² (метод отбора, в Web Worker).',
    formulas: [{ tex: '-\\frac{\\hbar^2}{2m}\\nabla^2\\psi - \\frac{e^2}{4\\pi\\varepsilon_0 r}\\psi = E\\psi' }, { tex: '\\int |\\psi|^2\\,dV = 1' }],
    watch: 'Узлы — поверхности, где ψ = 0: их n − 1 штук (n − l − 1 сферических и l плоских/конических). На них облако пустое, а цвет-фаза меняется.',
    applications: 'Квантовая химия (связи и гибридизация), спектроскопия, лазеры, полупроводники, понимание таблицы Менделеева.',
  },
})
