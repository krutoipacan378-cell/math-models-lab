/**
 * Alt Data → Orbit: где спутники сейчас. Элементы орбит — CelesTrak (CSV, без ключа), положение считается в браузере моделью SGP4.
 * CelesTrak просит не скачивать одну группу чаще раза в 2 часа, поэтому кэш — 6 часов. Формат CSV, а не TLE: в TLE не влезают шестизначные номера.
 * «Проходы» — только геометрия (спутник выше 30° над горизонтом); снимал ли он место, из орбиты узнать нельзя.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { degreesLat, degreesLong, degreesToRadians, ecfToLookAngles, eciToEcf, eciToGeodetic, gstime, json2satrec, propagate, type SatRec } from 'satellite.js'
import { Box, DataTable, ErrorBox, KV, KpiTile, Loading, SourceBar, fmtDur, fmtNum, fmtUTC, type Col } from '../components'
import { fetchWithCache } from '../fetchWithCache'
import type { MapPoint } from '../AltMap'

const AltMap = lazy(() => import('../AltMap'))
const DAY = 86400000, TTL = 6 * 3600000, RE = 6378.137, MU = 398600.4418
const GROUPS = [
  { id: 'stations', label: 'Станции', color: 'var(--s1)' },
  { id: 'resource', label: 'Съёмка Земли', color: 'var(--s3)' },
  { id: 'military', label: 'Военные', color: 'var(--bad)' },
  { id: 'weather', label: 'Погода', color: 'var(--s2)' },
  { id: 'gps-ops', label: 'GPS', color: 'var(--s5)' },
  { id: 'geo', label: 'Геостационарные', color: 'var(--s7)' },
  { id: 'starlink', label: 'Starlink', color: 'var(--ctl)' },
] as const
type GroupId = (typeof GROUPS)[number]['id']
const G = Object.fromEntries(GROUPS.map((g) => [g.id, g])) as Record<GroupId, (typeof GROUPS)[number]>
const urlOf = (g: string) => `https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=csv`

/** Места, важные для рынков: для них ищем ближайший проход выбранного спутника. */
const PLACES: [string, number, number][] = [
  ['Ормузский пролив', 26.57, 56.25], ['Суэцкий канал', 30.6, 32.34], ['Панамский канал', 9.08, -79.68], ['Малаккский пролив', 1.43, 102.9],
  ['Кушинг, США (хранилища нефти)', 35.98, -96.77], ['Рас-Танура (нефтяной порт)', 26.64, 50.16], ['Тайваньский пролив', 24.7, 119.8], ['Новороссийск (порт)', 44.7, 37.8],
]

const F = ['OBJECT_NAME', 'OBJECT_ID', 'EPOCH', 'MEAN_MOTION', 'ECCENTRICITY', 'INCLINATION', 'RA_OF_ASC_NODE', 'ARG_OF_PERICENTER', 'MEAN_ANOMALY', 'NORAD_CAT_ID', 'BSTAR', 'MEAN_MOTION_DOT', 'MEAN_MOTION_DDOT'] as const
type Raw = string[]
const problem = (t: unknown) => (typeof t === 'string' && t.startsWith('OBJECT_NAME,') ? null : 'CelesTrak: ' + String(t).slice(0, 120))
const shrink = (t: unknown): Raw[] => {
  const L = String(t).trim().split(/\r?\n/), h = L[0].split(','), ix = F.map((f) => h.indexOf(f))
  if (ix.some((i) => i < 0)) throw new Error('CelesTrak изменил формат CSV')
  return L.slice(1).map((l) => l.split(',')).filter((c) => c.length === h.length).map((c) => ix.map((i) => c[i]))
}
type Sat = { id: string; name: string; intl: string; group: GroupId; epoch: number; rec: SatRec; inc: number; period: number; apo: number; peri: number }
const toSat = (r: Raw, group: GroupId): Sat | null => {
  const o = Object.fromEntries(F.map((f, i) => [f, r[i]])), mm = +o.MEAN_MOTION, ecc = +o.ECCENTRICITY
  const rec = json2satrec({ ...o, EPHEMERIS_TYPE: 0, CLASSIFICATION_TYPE: 'U', ELEMENT_SET_NO: 999, REV_AT_EPOCH: 0 } as unknown as Parameters<typeof json2satrec>[0])
  const epoch = Date.parse(o.EPOCH + 'Z')
  if (rec.error || !(mm > 0) || !Number.isFinite(epoch)) return null
  const a = Math.cbrt(MU / Math.pow((mm * 2 * Math.PI) / 86400, 2))
  return { id: o.NORAD_CAT_ID, name: o.OBJECT_NAME.trim(), intl: o.OBJECT_ID, group, epoch, rec, inc: +o.INCLINATION, period: 1440 / mm, apo: a * (1 + ecc) - RE, peri: a * (1 - ecc) - RE }
}
type Pos = { lat: number; lon: number; alt: number; v: number }
function at(s: Sat, t: number): Pos | null {
  const d = new Date(t), pv = propagate(s.rec, d)
  if (!pv?.position || !pv.velocity) return null
  const g = eciToGeodetic(pv.position, gstime(d)), v = pv.velocity
  const r = { lat: degreesLat(g.latitude), lon: degreesLong(g.longitude), alt: g.height, v: Math.hypot(v.x, v.y, v.z) }
  return Number.isFinite(r.lat) && Number.isFinite(r.lon) ? r : null
}
/** Трасса на виток (не больше суток), разрезанная на переходе через 180°. */
function track(s: Sat, t0: number): [number, number][][] {
  const span = Math.min(s.period * 60000, DAY), out: [number, number][][] = [[]]
  let prev: number | null = null
  for (let k = 0; k <= 180; k++) {
    const p = at(s, t0 + (span * k) / 180); if (!p) continue
    if (prev != null && Math.abs(p.lon - prev) > 180) out.push([])
    out[out.length - 1].push([p.lon, p.lat]); prev = p.lon
  }
  return out.filter((l) => l.length > 1)
}
type Pass = { place: string; start: number | null; end: number; max: number }
/** Ближайший за сутки проход выше 30° над каждым местом, шаг 30 с. */
function passes(s: Sat, t0: number): Pass[] {
  const obs = PLACES.map(([, lat, lon]) => ({ latitude: degreesToRadians(lat), longitude: degreesToRadians(lon), height: 0 }))
  const res: Pass[] = PLACES.map(([place]) => ({ place, start: null, end: 0, max: 0 })), done = PLACES.map(() => false)
  for (let t = t0; t <= t0 + DAY && done.includes(false); t += 30000) {
    const d = new Date(t), pv = propagate(s.rec, d); if (!pv?.position) continue
    const ecf = eciToEcf(pv.position, gstime(d))
    obs.forEach((o, i) => {
      if (done[i]) return
      const el = (ecfToLookAngles(o, ecf).elevation * 180) / Math.PI, r = res[i]
      if (el >= 30) { r.start ??= t; r.end = t; r.max = Math.max(r.max, el) } else if (r.start != null) done[i] = true
    })
  }
  return res.sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))
}

type Load = { status: 'loading' | 'ok' | 'error'; sats: Sat[]; fetchedAt: number | null; stale: boolean; error?: string }
const LS = 'alt:orbit:groups'
const readGroups = (): GroupId[] => { try { const v = (JSON.parse(localStorage.getItem(LS) || 'null') as string[] | null)?.filter((x): x is GroupId => x in G); return v?.length ? v : ['stations', 'resource', 'military'] } catch { return ['stations', 'resource', 'military'] } }

export default function Orbit() {
  const [on, setOn] = useState<GroupId[]>(readGroups)
  const [loads, setLoads] = useState<Partial<Record<GroupId, Load>>>({})
  const started = useRef(new Set<GroupId>())
  const load = useCallback((g: GroupId) => {
    started.current.add(g)
    setLoads((s) => ({ ...s, [g]: { status: 'loading', sats: [], fetchedAt: null, stale: false } }))
    fetchWithCache<Raw[]>(urlOf(g), TTL, { as: 'text', timeoutMs: 60000, validate: problem, shrink }).then((r) => {
      const sats = r.data.map((x) => toSat(x, g)).filter((x): x is Sat => !!x)
      setLoads((s) => ({ ...s, [g]: { status: 'ok', sats, fetchedAt: r.fetchedAt, stale: r.stale } }))
    }).catch((e: Error) => setLoads((s) => ({ ...s, [g]: { status: 'error', sats: [], fetchedAt: null, stale: false, error: /403/.test(e.message) ? 'CelesTrak отдаёт одну группу не чаще раза в 2 часа на один адрес — попробуйте позже' : /failed to fetch/i.test(e.message) ? 'сеть недоступна' : e.message } })))
  }, [])
  useEffect(() => { on.forEach((g) => { if (!started.current.has(g)) load(g) }); try { localStorage.setItem(LS, JSON.stringify(on)) } catch { /* без сохранения */ } }, [on, load])

  // один спутник может быть в нескольких группах — берём первую включённую
  const sats = useMemo(() => { const m = new Map<string, Sat>(); on.forEach((g) => loads[g]?.sats.forEach((s) => { if (!m.has(s.id)) m.set(s.id, s) })); return [...m.values()] }, [on, loads])
  const [pick, setPick] = useState('25544'), [q, setQ] = useState('')
  const sel = sats.find((s) => s.id === pick) ?? null

  const big = sats.length > 2000
  const [now, setNow] = useState(Date.now)
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setNow(Date.now()) }, big ? 6000 : 2000); return () => clearInterval(t) }, [big])
  const pos = useMemo(() => { const m = new Map<string, Pos>(); sats.forEach((s) => { const p = at(s, now); if (p) m.set(s.id, p) }); return m }, [sats, now])
  const points: MapPoint[] = useMemo(() => sats.flatMap((s) => { const p = pos.get(s.id); return p ? [{ id: s.id, lon: p.lon, lat: p.lat, r: s.id === pick ? 6 : big ? 1.8 : 3.2, color: G[s.group].color }] : [] }), [sats, pos, pick, big])
  const minute = Math.floor(now / 60000) * 60000
  const lines = useMemo(() => (sel ? track(sel, minute).map((coords) => ({ coords, color: G[sel.group].color })) : []), [sel, minute])

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase(), f = s ? sats.filter((x) => x.name.toLowerCase().includes(s) || x.id === s) : sats
    return f.slice(0, 300)
  }, [sats, q])
  const cols: Col<Sat>[] = useMemo(() => [
    { key: 'name', label: 'Спутник', mono: false, get: (s) => s.name, render: (s) => <span className="block max-w-[170px] truncate" title={s.name}><span style={{ color: G[s.group].color }}>●</span> {s.name}</span> },
    { key: 'peri', label: 'Высота, км', align: 'r', title: 'Средняя высота орбиты', get: (s) => (s.peri + s.apo) / 2, render: (s) => fmtNum((s.peri + s.apo) / 2, 0) },
    { key: 'inc', label: 'Наклон', align: 'r', title: 'Наклонение орбиты: до какой широты доходит спутник', get: (s) => s.inc, render: (s) => s.inc.toFixed(1) + '°' },
    { key: 'period', label: 'Виток', align: 'r', title: 'Время одного оборота', get: (s) => s.period, render: (s) => fmtDur(s.period * 60000) },
  ], [])

  const leo = sats.filter((s) => s.apo < 2000).length, high = sats.filter((s) => Math.abs((s.apo + s.peri) / 2 - 35786) < 500).length
  const ages = sats.map((s) => now - s.epoch).sort((a, b) => a - b), age = ages.length ? ages[ages.length >> 1] : null
  const fetched = on.map((g) => loads[g]?.fetchedAt).filter((x): x is number => x != null)
  const busy = on.filter((g) => loads[g]?.status === 'loading'), bad = on.filter((g) => loads[g]?.status === 'error'), stale = on.filter((g) => loads[g]?.stale)

  return (
    <div className="space-y-3">
      <div className="alt-grid-kpi">
        <KpiTile label="Спутников на карте" value={sats.length ? fmtNum(points.length, 0) : '…'} sub={busy.length ? `загрузка: ${busy.map((g) => G[g].label).join(', ')}` : `групп: ${on.length}`} />
        <KpiTile label="Низкая орбита" value={sats.length ? fmtNum(leo, 0) : '…'} sub="ниже 2 000 км" />
        <KpiTile label="Геостационарная высота" value={sats.length ? fmtNum(high, 0) : '…'} sub="около 35 786 км" />
        <KpiTile label="Возраст орбит" value={age == null ? '…' : fmtDur(age)} sub="медиана по выбранным" />
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Группы спутников">
        {GROUPS.map((g) => (
          <button key={g.id} type="button" aria-pressed={on.includes(g.id)} onClick={() => setOn((s) => (s.includes(g.id) ? (s.length > 1 ? s.filter((x) => x !== g.id) : s) : [...s, g.id]))}
            className={'orb-chip num touch-hit flex items-center gap-1.5 border px-2 py-1 text-[13px] ' + (on.includes(g.id) ? 'border-[var(--alt-line-2)] text-[var(--alt-fg)]' : 'border-[var(--alt-line)] text-[var(--alt-fg-3)]')}>
            <span style={{ color: g.color, opacity: on.includes(g.id) ? 1 : 0.4 }}>●</span>{g.label}{loads[g.id]?.status === 'ok' && <span className="text-[var(--alt-fg-3)]">{loads[g.id]!.sats.length}</span>}
          </button>
        ))}
      </div>
      {bad.map((g) => <ErrorBox key={g} source={`CelesTrak · ${G[g].label}`} error={loads[g]?.error} onRetry={() => load(g)} />)}
      {stale.length > 0 && <div className="border-l-2 border-[var(--alt-warn)] px-3 py-2 text-[13px] text-[var(--alt-warn)]">CelesTrak сейчас не отвечает: {stale.map((g) => G[g].label).join(', ')} — из последней сохранённой копии.</div>}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
        <div className="alt-box min-w-0">
          <Suspense fallback={<div style={{ height: 480 }}><Loading what="карта" /></div>}>
            <AltMap points={points} lines={lines} onPick={setPick} selected={pick} height="clamp(320px, 58vh, 600px)" baseKey="alt:basemap:orbit" zoom={window.innerWidth < 640 ? 0.1 : 1} />
          </Suspense>
          <div className="num px-2.5 py-1.5 text-[13px] text-[var(--alt-fg-3)]">Точка — место на Земле прямо под спутником, обновление раз в {big ? 6 : 2} с · линия — путь выбранного спутника на виток вперёд · клик — подробности</div>
        </div>
        <div className="min-w-0">{sel ? <SatPanel s={sel} p={pos.get(sel.id) ?? null} now={now} /> : <Box title="Спутник"><div className="px-3 py-6 text-[13px] text-[var(--alt-fg-3)]">{busy.length ? 'Загрузка…' : 'Выберите спутник на карте или в списке.'}</div></Box>}</div>
      </div>
      <Box title="Список спутников" right={<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="имя или номер" aria-label="Поиск спутника" className="num w-[150px] border border-[var(--alt-line-2)] bg-[var(--alt-bg)] px-2 py-1 text-[13px] text-[var(--alt-fg)] outline-none focus:border-[var(--alt-accent)]" />}>
        {!sats.length && busy.length ? <Loading what="CelesTrak" /> : <DataTable rows={rows} cols={cols} rowKey={(s) => s.id} onRow={(s) => setPick(s.id)} selected={pick} maxHeight={420} />}
        {sats.length > 300 && !q && <div className="num px-3 py-1.5 text-[13px] text-[var(--alt-fg-3)]">Показаны первые 300 из {fmtNum(sats.length, 0)} — остальные через поиск.</div>}
      </Box>
      <SourceBar sources={[{ name: 'CelesTrak · элементы орбит (GP)', href: 'https://celestrak.org/NORAD/elements/', dataTime: age == null ? null : now - age, fetchedAt: fetched.length ? Math.min(...fetched) : null,
        delayNote: 'положение вычислено моделью SGP4, это не прямое слежение; орбиты обновляются несколько раз в сутки', status: bad.length ? 'error' : stale.length ? 'stale' : busy.length ? 'loading' : 'ok' }]} />
    </div>
  )
}

function SatPanel({ s, p, now }: { s: Sat; p: Pos | null; now: number }) {
  const slot = Math.floor(now / 60000) * 60000
  const ps = useMemo(() => passes(s, slot), [s, slot])
  const fixed = s.period > 1400 && s.period < 1470
  return (
    <Box title={`${s.name} · ${G[s.group].label}`}>
      <KV rows={[
        ['Сейчас над точкой', p ? `${Math.abs(p.lat).toFixed(2)}° ${p.lat >= 0 ? 'с.ш.' : 'ю.ш.'}, ${Math.abs(p.lon).toFixed(2)}° ${p.lon >= 0 ? 'в.д.' : 'з.д.'}` : '—'],
        ['Высота сейчас', p ? `${fmtNum(p.alt, 0)} км` : '—'], ['Скорость', p ? `${p.v.toFixed(2)} км/с` : '—'],
        ['Орбита', `${fmtNum(s.peri, 0)} – ${fmtNum(s.apo, 0)} км`], ['Виток / наклон', `${fmtDur(s.period * 60000)} / ${s.inc.toFixed(1)}°`],
        ['Год запуска', s.intl.slice(0, 4) || '—'], ['Номер NORAD', s.id], ['Орбита измерена', fmtUTC(s.epoch, false)],
      ]} />
      <div className="border-t border-[var(--alt-line)] px-3 py-2.5">
        <div className="alt-cap mb-1.5">Ближайший проход над местом · 24 ч, UTC</div>
        {ps.map((x) => (
          <div key={x.place} className="orb-pass flex justify-between gap-3 py-[3px] text-[13px]">
            <span className="text-[var(--alt-fg-2)]">{x.place}</span>
            <span className="num shrink-0 text-right text-[var(--alt-fg)]">{x.start == null ? <span className="text-[var(--alt-fg-3)]">нет</span> : fixed && x.start === slot ? 'постоянно' : x.start === slot ? 'сейчас' : new Date(x.start).toISOString().slice(11, 16)}{x.start != null && <span className="text-[var(--alt-fg-3)]"> · до {x.max.toFixed(0)}°</span>}</span>
          </div>
        ))}
        <div className="mt-2 text-[13px] leading-relaxed text-[var(--alt-fg-3)]">Проход — спутник выше 30° над горизонтом. Это расчёт геометрии: снимал ли он это место, по орбите не узнать.</div>
      </div>
    </Box>
  )
}
