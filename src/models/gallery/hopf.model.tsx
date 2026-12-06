import * as THREE from 'three'
import { defineModel, type ViewProps } from '../types'
import { Scene3D } from '../../components/Scene3D'
import { D } from '../../details/common'
import { CMAP, GalleryLayout, QUALITY, cmOf, cm01, num, q3 } from './common'

type P = { rings: number; per: number; spread: number; tilt: number; sphere: boolean; quality: string; cmap: string }
const { cos, sin, sqrt, PI } = Math

/** Слой (окружность в S³) над точкой сферы S² с широтой θ и долготой φ, стереографически спроецированный в R³. */
export function fiber(theta: number, phi: number, m: number) {
  const z = cos(theta), al = sqrt((1 + z) / 2), be = sqrt((1 - z) / 2)
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < m; i++) {
    const t = (2 * PI * i) / m
    const x1 = al * cos(t), x2 = al * sin(t), x3 = be * cos(t - phi), x4 = be * sin(t - phi)
    let s = 1 / Math.max(1e-3, 1 - x4)
    const len = Math.hypot(x1, x2, x3) * s
    if (len > 12) s *= 12 / len
    pts.push(new THREE.Vector3(x1 * s, x3 * s, x2 * s))
  }
  return pts
}

function View({ params: p }: ViewProps<P>) {
  const cm = cmOf(p.cmap), m = q3(p.quality, 64, 120, 200), rings = Math.round(p.rings), per = Math.round(p.per)
  const base: { th: number; ph: number; t: number }[] = []
  for (let r = 0; r < rings; r++) {
    const th = rings === 1 ? (p.tilt * PI) / 180 : ((p.tilt - p.spread / 2 + (p.spread * r) / (rings - 1)) * PI) / 180
    for (let k = 0; k < per; k++) base.push({ th: Math.min(PI - 0.05, Math.max(0.05, th)), ph: (2 * PI * k) / per + r * 0.3, t: k / per })
  }
  return (
    <GalleryLayout
      scene={<Scene3D deps={[rings, per, p.spread, p.tilt, p.sphere, p.quality, p.cmap]} dist={8} pitch={0.4} build={(root) => {
        const r = q3(p.quality, 0.025, 0.03, 0.035), radial = q3(p.quality, 5, 7, 10)
        for (const b of base) {
          const c = cm01(cm, b.t)
          const curve = new THREE.CatmullRomCurve3(fiber(b.th, b.ph, m), true)
          root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, m, r, radial, true), new THREE.MeshStandardMaterial({ color: new THREE.Color(c[0], c[1], c[2]), roughness: 0.35, metalness: 0.1 })))
        }
        if (p.sphere) {
          // маленькая базовая сфера S² с отмеченными точками — в углу сцены
          const g = new THREE.Group()
          g.add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 32, 16), new THREE.MeshStandardMaterial({ color: 0x888888, transparent: true, opacity: 0.25, depthWrite: false })))
          for (const b of base) {
            const c = cm01(cm, b.t), d = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(c[0], c[1], c[2]) }))
            d.position.set(0.6 * sin(b.th) * cos(b.ph), 0.6 * cos(b.th), 0.6 * sin(b.th) * sin(b.ph)); g.add(d)
          }
          g.position.set(0, 3.1, 0); root.add(g)
        }
        root.scale.setScalar(0.75); root.position.y = -0.5
      }} />}
      tex={['S^1 \\hookrightarrow S^3 \\xrightarrow{\\ h\\ } S^2', 'h(z_0, z_1) = \\big(2 z_0 \\bar z_1,\\ |z_0|^2 - |z_1|^2\\big)', '(z_0, z_1) = \\big(\\sqrt{\\tfrac{1+z}{2}}\\,e^{it},\\ \\sqrt{\\tfrac{1-z}{2}}\\,e^{i(t-\\varphi)}\\big)']}
      caption="Каждая точка сферы S² (маленький шар сверху) соответствует окружности в S³. После стереографической проекции окружности становятся кольцами в 3D; любые два кольца сцеплены ровно один раз."
      facts={[['Колец (слоёв)', String(base.length)], ['Широтных поясов', String(rings)], ['Точек на кольце', String(m)], ['Число зацепления', '1 у любой пары']]}
      bar={{ name: cm, label: 'долгота φ/2π', range: [0, 1] }}
    />
  )
}

export const model = defineModel<P>({
  id: 'hopf-fibration', name: 'Расслоение Хопфа', category: 'gallery', type: 'analytic', order: 6, View,
  summary: '3-сфера, разрезанная на сцепленные окружности: каждой точке обычной сферы — своё кольцо.',
  paramsSchema: [
    num('rings', 'Широтных поясов', 1, 6, 1, 3, 'Сколько поясов точек взять на базовой сфере S².', 'Больше колец — видны вложенные торы.', 'Меньше — проще разглядеть одно семейство.', '1–4.', 'Как несколько параллелей на глобусе.', '\\theta_k,\\ k = 1..\\hl{K}'),
    num('per', 'Колец в поясе', 3, 40, 1, 16, 'Сколько точек (и колец) на каждой широте.', 'Кольца сливаются в тор.', 'Отдельные кольца, хорошо видно зацепление.', '8–24.', 'Как число меридианов на глобусе.', '\\varphi_j = 2\\pi j / \\hl{M}'),
    num('spread', 'Разброс поясов, °', 10, 160, 1, 60, 'Разница широт между крайними поясами.', 'Пояса дальше друг от друга: вложенные торы сильно разного размера.', 'Пояса ближе, торы почти совпадают.', '40–120.', 'Как расстояние между тропиками на глобусе.', '\\theta \\in \\theta_0 \\pm \\hl{\\Delta}/2'),
    num('tilt', 'Центральная широта θ₀, °', 10, 170, 1, 70, 'Полярный угол центрального пояса на S².', 'Пояса ближе к южному полюсу — кольца крупнее (проходят дальше от центра).', 'Ближе к северному полюсу — кольца стягиваются к оси.', '60–120.', '90° — экватор.', '\\theta_0 = \\hl{\\theta_0}'),
    { key: 'sphere', label: 'Показать базовую сферу', kind: 'boolean', default: true,
      details: D('Маленькая сфера S² сверху: цветные точки на ней — те, над которыми нарисованы кольца того же цвета.', 'Включено — видно соответствие «точка ↔ кольцо».', 'Выключено — только кольца.', '—', 'Как легенда на карте.', 'h^{-1}(\\hl{p}) \\cong S^1') },
    QUALITY, CMAP,
  ],
  presets: [{ name: 'Три пояса', params: { rings: 3, per: 16, spread: 60, tilt: 70 } }, { name: 'Один тор', params: { rings: 1, per: 30, tilt: 90 } }, { name: 'Вложенные торы', params: { rings: 5, per: 10, spread: 140, tilt: 90 } }],
  explanation: {
    what: '**Расслоение Хопфа** (1931) — способ разрезать трёхмерную сферу S³ (в 4D) на окружности так, что они «нумеруются» точками обычной сферы S². Удивительно: любые две окружности сцеплены, как звенья цепи. Точки одной широты дают кольца, заполняющие тор.',
    formulas: [{ tex: 'S^3 \\subset \\mathbb C^2,\\ |z_0|^2 + |z_1|^2 = 1' }, { tex: '\\pi_3(S^2) = \\mathbb Z', caption: 'Первое отображение, не стягиваемое в точку' }],
    watch: 'Кольца одного цвета-пояса лежат на одном торе; соседние пояса — вложенные торы. Слой над южным полюсом прошёл бы через бесконечность и стал прямой.',
    applications: 'Топология (гомотопические группы сфер), квантовая механика (сфера Блоха кубита, спин), монополь Дирака, робототехника (кватернионы ориентаций), жидкие кристаллы.',
  },
})
