import * as THREE from 'three'
import type { GeoReference } from '@/lib/layout3d/types'

/**
 * Satellite ground: Esri World Imagery tiles draped on the ground and positioned from the layout's
 * geo reference (world <-> Web-Mercator pixels), so plots, roads and houses sit exactly on the photo.
 * Sharper z18 tiles near the site, z17 further out. Tiles that fail to load are simply left out and the
 * flat ground underneath shows through.
 *
 * Imagery © Esri, Maxar, Earthstar Geographics. Esri's terms apply: set NEXT_PUBLIC_ARCGIS_API_KEY to an
 * ArcGIS Location Platform key to use the service with authentication.
 */
// With an ArcGIS Location Platform key the metered, licensed basemap endpoint is used (2M free tiles / month);
// without one, Esri's public keyless URL (not licensed for commercial use) keeps local development working.
const KEYED = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile'
const KEYLESS = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile'
export const SATELLITE_CREDIT = 'Imagery © Esri, Maxar, Earthstar Geographics'

/** z = tile zoom, r = tiles around the centre tile, y = height above the flat ground */
const LEVELS: Array<{ z: number; r: number; y: number }> = [
  { z: 17, r: 5, y: 0.012 },
  { z: 18, r: 3, y: 0.016 },
]
/** Phones and weak devices: about a third of the tiles (58 instead of 170) and no anisotropic filtering */
const LEVELS_LOW: Array<{ z: number; r: number; y: number }> = [
  { z: 17, r: 3, y: 0.012 },
  { z: 18, r: 1, y: 0.016 },
]

export class SatelliteGround {
  readonly group = new THREE.Group()
  private textures: THREE.Texture[] = []
  private disposed = false

  /**
   * @param geo     world <-> Web-Mercator reference of the dataset
   * @param toScene dataset world (x, y) -> scene (X, Z)
   */
  constructor(
    geo: GeoReference,
    toScene: (x: number, y: number) => { X: number; Z: number },
    opts: { maxAnisotropy?: number; low?: boolean } = {}
  ) {
    const key = process.env.NEXT_PUBLIC_ARCGIS_API_KEY
    const loader = new THREE.TextureLoader()
    loader.setCrossOrigin('anonymous')
    for (const { z, r, y } of opts.low ? LEVELS_LOW : LEVELS) {
      const k = 2 ** (z - geo.zoom) // tile px at zoom z -> pixels at the dataset's zoom: 1 / k
      const cx = Math.floor((geo.origin[0] * k) / 256)
      const cy = Math.floor((geo.origin[1] * k) / 256)
      const tiles: Array<{ tx: number; ty: number }> = []
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) tiles.push({ tx: cx + dx, ty: cy + dy })
      // nearest the site first, so the part you look at sharpens first
      tiles.sort((a, b) => Math.hypot(a.tx - cx, a.ty - cy) - Math.hypot(b.tx - cx, b.ty - cy))
      const sizeWorld = 256 / k / geo.pxPerUnit
      for (const { tx, ty } of tiles) {
        const x0 = (tx * 256 / k - geo.origin[0]) / geo.pxPerUnit
        const y0 = (ty * 256 / k - geo.origin[1]) / geo.pxPerUnit
        const c = toScene(x0 + sizeWorld / 2, y0 + sizeWorld / 2)
        const url = key ? `${KEYED}/${z}/${ty}/${tx}?token=${encodeURIComponent(key)}` : `${KEYLESS}/${z}/${ty}/${tx}`
        loader.load(
          url,
          (tex) => {
            if (this.disposed) { tex.dispose(); return }
            tex.colorSpace = THREE.SRGBColorSpace
            tex.anisotropy = opts.low ? 1 : (opts.maxAnisotropy ?? 4)
            tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping
            this.textures.push(tex)
            const geom = new THREE.PlaneGeometry(sizeWorld * 1.002, sizeWorld * 1.002)
            geom.rotateX(-Math.PI / 2) // image top = north = -Z
            const m = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }))
            m.position.set(c.X, y, c.Z)
            m.receiveShadow = true
            this.group.add(m)
          },
          undefined,
          () => undefined // a missing tile is not fatal
        )
      }
    }
  }

  setVisible(v: boolean) {
    this.group.visible = v
  }

  dispose() {
    this.disposed = true
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() }
    })
    this.textures.forEach((t) => t.dispose())
    this.textures = []
  }
}
