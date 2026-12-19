import * as THREE from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import type { RegionBase, RegionDataset, RegionPoint } from '@/lib/layout3d/types'

/**
 * Regional layers for the "Nearby locations" and "ORR & RRR" views: a light map backdrop (highways,
 * lakes), the ring roads, and the driving route to each landmark. Lines are screen-space (pixel
 * width) so they stay crisp whether the camera is 5 km or 100 km away.
 *
 * Every line is opaque and drawn in a fixed order without depth testing: wide semi-transparent
 * lines darken where their segments overlap, which shows up as beads along the road.
 */

type ToScene = (lat: number, lon: number) => { X: number; Z: number }
type P2 = { X: number; Z: number }
export type RegionMode = 'site' | 'nearby' | 'rings'

export const LANDMARK_COLORS: Record<string, string> = {
  airport: '#0ea5e9',
  it: '#7c3aed',
  industry: '#ea580c',
  culture: '#c026d3',
  transport: '#059669',
  town: '#facc15',
  health: '#e11d48',
  education: '#4f46e5',
}

/** An emoji-style icon for a location, from its name first and its kind second */
export function landmarkIcon(name: string, kind: string): string {
  const n = name.toLowerCase()
  if (/\borr\b.*exit|exit \d/.test(n)) return '🛣️'
  if (/330 ft road/.test(n)) return '🛣️'
  if (/junction/.test(n)) return '🔀'
  if (/airport/.test(n)) return '✈️'
  if (/railway|station/.test(n)) return '🚆'
  if (/school|college|university|institute|tiss/.test(n)) return '🎓'
  if (/hospital|jims|eye centre|health/.test(n)) return '🏥'
  if (/sez|industrial|industry|pharma|natco|factory|p&g/.test(n)) return '🏭'
  if (/data cent/.test(n)) return '🏢'
  if (/statue/.test(n)) return '🗿'
  if (/kanha|shanti|santhi|esha|isha|foundation/.test(n)) return '🧘'
  if (/villa/.test(n)) return '🏡'
  if (/chevella|town|mandal/.test(n)) return '🏘️'
  return ({ airport: '✈️', it: '💻', industry: '🏭', culture: '🛕', transport: '🛣️', town: '🏘️', health: '🏥', education: '🎓' } as Record<string, string>)[kind] ?? '📍'
}

/** Badge colours: every kind of location has its own colour; schools, SEZs and ORR exits also get a taller beacon */
export function landmarkHighlight(name: string, kind: string): { cls: string; sub: string; tag: string; strong: boolean } | null {
  const n = name.toLowerCase()
  const B = (bg: string, sub: string, tag: string, strong = false, dark = false) => ({
    cls: `${bg} ${dark ? 'text-slate-900' : 'text-white'} ring-2 ring-white`,
    sub,
    tag,
    strong,
  })
  if (/330 ft road/.test(n)) return B('bg-red-600 hover:bg-red-500', 'text-red-100', '', true)
  if (/orr exit|nh-44 & orr/.test(n)) return B('bg-cyan-600 hover:bg-cyan-500', 'text-cyan-100', 'ORR EXIT · ', true)
  if (/\bsez\b/.test(n)) return B('bg-amber-500 hover:bg-amber-400', 'text-amber-950', 'SEZ · ', true, true)
  if (kind === 'education') return B('bg-indigo-600 hover:bg-indigo-500', 'text-indigo-100', 'SCHOOL · ', true)
  if (/villa/.test(n)) return B('bg-teal-600 hover:bg-teal-500', 'text-teal-100', '')
  if (kind === 'airport') return B('bg-sky-500 hover:bg-sky-400', 'text-sky-100', '')
  if (kind === 'transport') return B('bg-emerald-600 hover:bg-emerald-500', 'text-emerald-100', '')
  if (kind === 'health') return B('bg-rose-600 hover:bg-rose-500', 'text-rose-100', '')
  if (kind === 'culture') return B('bg-fuchsia-600 hover:bg-fuchsia-500', 'text-fuchsia-100', '')
  if (kind === 'industry') return B('bg-orange-600 hover:bg-orange-500', 'text-orange-100', '')
  if (kind === 'it') return B('bg-violet-600 hover:bg-violet-500', 'text-violet-100', '')
  if (kind === 'town') return B('bg-yellow-400 hover:bg-yellow-300', 'text-yellow-900', '', false, true)
  return null
}

/** The base colour of a location's pill: border, glow, pastel fill and icon tile are all derived from it */
export function landmarkHue(name: string, kind: string): string {
  const n = name.toLowerCase()
  if (/330 ft road/.test(n)) return '#ef4444'
  if (/orr exit|nh-44 & orr/.test(n)) return '#06b6d4'
  if (/\bsez\b/.test(n)) return '#f59e0b'
  if (/kanha|shanti|santhi/.test(n)) return '#34d399'
  if (/villa/.test(n)) return '#14b8a6'
  return (
    ({ education: '#84cc16', airport: '#f87171', transport: '#3b82f6', health: '#f43f5e', culture: '#fb923c', industry: '#a78bfa', it: '#6366f1', town: '#eab308' } as Record<string, string>)[kind] ??
    '#fbbf24'
  )
}

const GROUND = new THREE.Color('#e8e4d6')
const ROUTE = '#dc2626'
/** later = drawn on top */
const ORDER = { water: 1, baseCase: 2, baseFill: 3, halo: 4, casing: 5, core: 6, routeCase: 7, routeCore: 8, routeFlow: 9, beacon: 10 }

/** An opaque colour that looks like `hex` laid over the ground at `alpha` (a glow without overlap beads). */
function overGround(hex: string, alpha: number) {
  return GROUND.clone().lerp(new THREE.Color(hex), alpha)
}

export class RegionLayers {
  /** ORR & RRR view */
  readonly rings = new THREE.Group()
  /** Nearby view: routes / arcs to the landmarks */
  readonly nearby = new THREE.Group()
  /** Shared by both regional views: ground, lakes, highways */
  readonly base = new THREE.Group()
  /** Minor roads of the backdrop: too dense for the far-out ORR & RRR view */
  private readonly baseMinor = new THREE.Group()
  /** Ring roads, also shown faintly in the Nearby view for orientation */
  private readonly ringRoads = new THREE.Group()
  private materials: LineMaterial[] = []
  private flowing: LineMaterial[] = []
  private hasBase = false

  constructor(region: RegionDataset, private toScene: ToScene, private y: number) {
    this.rings.name = 'region-rings'
    this.nearby.name = 'region-nearby'
    this.base.name = 'region-base'
    this.rings.visible = this.nearby.visible = this.base.visible = false
    this.base.add(this.baseMinor, this.ringRoads)

    // Large plain ground so the camera never sees the edge at regional scale
    const g = new THREE.PlaneGeometry(2400000, 2400000)
    g.rotateX(-Math.PI / 2)
    const ground = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: GROUND, fog: false }))
    ground.position.y = -0.6
    this.base.add(ground)

    const proj = toScene(region.project.lat, region.project.lon)
    const pts = (line: [number, number][]) => line.map(([la, lo]) => toScene(la, lo))

    // ORR – cyan
    // only the ring itself: short pieces in the data are interchange spurs (e.g. at Narsingi) that read as stray stubs
    // (some files split the ring in two halves, so keep every long piece, not just the longest)
    for (const line of region.orr.lines) if (line.length >= 20) this.road(this.ringRoads, pts(line), '#22d3ee', '#0e7490')
    // RRR – orange, only where its alignment is mapped
    const rrr = region.rrr.lines ?? (region.rrr.north ?? []).map((l) => ({ status: 'proposed' as const, l }))
    for (const { l } of rrr) this.road(this.ringRoads, pts(l), '#fb923c', '#c2410c')
    // older files: the southern arc is not final and is drawn dashed as indicative
    if (region.rrr.southIndicative?.length) {
      const south = this.smooth(pts(region.rrr.southIndicative), 14)
      this.line(this.rings, south, '#ea580c', 3, ORDER.core, { dashed: true, dash: 1400, gap: 900 })
    }

    // Nearby: the driving route to each landmark (older files: an arc through the air)
    for (const lm of region.landmarks) {
      if (lm.route && lm.route.length > 1) this.addRoute(pts(lm.route))
      else if (!/orr exit|nh-44 & orr|330 ft road|^parigi$/i.test(lm.n)) this.addArc(proj, lm) // no air arc from the project to ORR exits and the 330 ft road
      // no marker at the place itself: the map stays clear until a place is picked in the
      // Nearby list, which then shows that one place's pin (an HTML overlay)
    }
    for (const lk of region.links ?? []) {
      if (lk.ring) this.road(this.rings, pts(lk.l), lk.ringOnly && lk.tone !== 'red' ? '#f59e0b' : '#ef4444', lk.ringOnly && lk.tone !== 'red' ? '#78350f' : '#7f1d1d')
      if (lk.ringOnly) continue
      if (lk.tone === 'gold') {
        // straight gold line (metallic gold, not yellow), drawn over the red routes
        this.line(this.nearby, pts(lk.l), '#7a5c12', 9, ORDER.routeFlow) // deep gold edge
        this.line(this.nearby, pts(lk.l), '#d4af37', 5.5, ORDER.routeFlow) // metallic gold
      } else if (lk.gold) {
        this.line(this.nearby, pts(lk.l), '#fbbf24', 15, ORDER.routeCase)
        this.line(this.nearby, pts(lk.l), '#dc2626', 9, ORDER.routeCore)
      } else if (lk.road) this.road(this.nearby, pts(lk.l), lk.hl ? '#ef4444' : '#f97316', lk.hl ? '#7f1d1d' : '#9a3412')
      else this.line(this.nearby, pts(lk.l), '#f59e0b', 4, ORDER.core, { dashed: true, dash: 900, gap: 500 })
    }
    // no beacon pole over the project: its label sits right on the spot instead
  }

  /** Highways and lakes behind the regional views (loaded after the region file). */
  addBase(base: RegionBase) {
    if (this.hasBase) return
    this.hasBase = true
    const flat = (a: number[]) => {
      const out: P2[] = []
      for (let i = 0; i + 1 < a.length; i += 2) out.push(this.toScene(a[i], a[i + 1]))
      return out
    }
    for (const ring of base.water) {
      const p = flat(ring)
      if (p.length < 3) continue
      const shape = new THREE.Shape(p.map((q) => new THREE.Vector2(q.X, -q.Z)))
      const geo = new THREE.ShapeGeometry(shape)
      geo.rotateX(-Math.PI / 2)
      const mat = new THREE.MeshBasicMaterial({ color: '#a9cfe6', fog: false, depthTest: false, depthWrite: false })
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.y = this.y
      mesh.renderOrder = ORDER.water
      mesh.frustumCulled = false
      this.base.add(mesh)
    }
    const classes: Array<[keyof RegionBase['roads'], THREE.Group, string, number, string, number]> = [
      ['primary', this.baseMinor, '#d6cdb6', 3, '#fbfaf6', 1.5],
      ['trunk', this.base, '#c7b994', 4.4, '#ffffff', 2.4],
      ['motorway', this.base, '#c2b089', 5, '#fff8e6', 2.8],
    ]
    for (const [key, group, caseColor, caseW, fillColor, fillW] of classes) {
      const seg: number[] = []
      for (const line of base.roads[key] ?? []) {
        const p = flat(line)
        for (let i = 0; i + 1 < p.length; i++) seg.push(p[i].X, this.y, p[i].Z, p[i + 1].X, this.y, p[i + 1].Z)
      }
      if (!seg.length) continue
      this.segments(group, seg, caseColor, caseW, ORDER.baseCase)
      this.segments(group, seg, fillColor, fillW, ORDER.baseFill)
    }
  }

  /** Show the layers of one view. */
  setMode(mode: RegionMode) {
    const regional = mode !== 'site'
    this.base.visible = regional
    this.rings.visible = mode === 'rings'
    this.nearby.visible = mode === 'nearby'
    this.baseMinor.visible = mode === 'nearby'
  }

  private road(group: THREE.Group, pts: P2[], core: string, casing: string) {
    this.line(group, pts, overGround(core, 0.32), 12, ORDER.halo)
    this.line(group, pts, casing, 6, ORDER.casing)
    this.line(group, pts, core, 3.4, ORDER.core)
  }

  private glowTex?: THREE.CanvasTexture
  /** A soft, static pool of light on the ground under a location, in the colour of its label */
  private addGlow(at: P2, hex: string) {
    if (!this.glowTex) {
      const c = document.createElement('canvas')
      c.width = c.height = 128
      const g = c.getContext('2d')!
      const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
      grad.addColorStop(0, 'rgba(255,255,255,0.95)')
      grad.addColorStop(0.25, 'rgba(255,255,255,0.55)')
      grad.addColorStop(0.6, 'rgba(255,255,255,0.18)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      g.fillRect(0, 0, 128, 128)
      this.glowTex = new THREE.CanvasTexture(c)
    }
    const geo = new THREE.PlaneGeometry(1, 1)
    geo.rotateX(-Math.PI / 2)
    const mat = new THREE.MeshBasicMaterial({ map: this.glowTex, color: hex, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, fog: false })
    const m = new THREE.Mesh(geo, mat)
    m.scale.setScalar(2600)
    m.position.set(at.X, this.y + 0.2, at.Z)
    m.renderOrder = ORDER.baseFill + 7
    m.frustumCulled = false
    this.nearby.add(m)
  }

  private addRoute(pts: P2[]) {
    this.line(this.nearby, pts, '#ffffff', 7, ORDER.routeCase)
    this.line(this.nearby, pts, ROUTE, 3.6, ORDER.routeCore)
  }

  private smooth(pts: P2[], steps: number) {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.X, 0, p.Z)), false, 'centripetal')
    return curve.getPoints(pts.length * steps).map((v) => ({ X: v.x, Z: v.z }))
  }

  private material(color: string | THREE.Color, width: number, o: { dashed?: boolean; dash?: number; gap?: number } = {}) {
    const mat = new LineMaterial({
      color,
      linewidth: width,
      dashed: !!o.dashed,
      dashSize: o.dash ?? 1,
      gapSize: o.gap ?? 1,
      worldUnits: false,
      fog: false,
    })
    mat.depthTest = false
    mat.depthWrite = false
    this.materials.push(mat)
    return mat
  }

  private line(
    group: THREE.Group,
    pts: P2[],
    color: string | THREE.Color,
    width: number,
    order: number,
    o: { dashed?: boolean; dash?: number; gap?: number; heights?: number[] } = {}
  ) {
    const pos: number[] = []
    pts.forEach((p, i) => pos.push(p.X, o.heights ? o.heights[i] : this.y, p.Z))
    const geo = new LineGeometry()
    geo.setPositions(pos)
    const mat = this.material(color, width, o)
    const line = new Line2(geo, mat)
    if (o.dashed) line.computeLineDistances()
    line.frustumCulled = false
    line.renderOrder = order
    group.add(line)
    return mat
  }

  /** Many separate polylines in one draw call (the map backdrop). */
  private segments(group: THREE.Group, positions: number[], color: string, width: number, order: number) {
    const geo = new LineSegmentsGeometry()
    geo.setPositions(positions)
    const line = new LineSegments2(geo, this.material(color, width))
    line.frustumCulled = false
    line.renderOrder = order
    group.add(line)
  }

  private addArc(from: P2, lm: RegionPoint) {
    const to = this.toScene(lm.lat, lm.lon)
    const a = new THREE.Vector3(from.X, 0, from.Z)
    const b = new THREE.Vector3(to.X, 0, to.Z)
    const mid = a.clone().lerp(b, 0.5)
    mid.y = a.distanceTo(b) * 0.18
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
    const pts = curve.getPoints(64)
    const color = LANDMARK_COLORS[lm.k] ?? '#fbbf24'
    const flat = pts.map((p) => ({ X: p.x, Z: p.z }))
    const heights = pts.map((p) => p.y + 4)
    this.line(this.nearby, flat, overGround(color, 0.35), 7, ORDER.routeCase, { heights })
    this.flowing.push(this.line(this.nearby, flat, color, 2.6, ORDER.routeCore, { heights, dashed: true, dash: 700, gap: 500 }))
  }

  setResolution(w: number, h: number) {
    for (const m of this.materials) m.resolution.set(w, h)
  }

  /** Routes used to animate a moving dash ("signal"); they are now static */
  update(_dt: number) {
    void this.flowing
  }

  dispose() {
    for (const g of [this.rings, this.nearby, this.base]) {
      g.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof Line2 || o instanceof LineSegments2) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      })
    }
  }
}
