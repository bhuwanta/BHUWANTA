import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import sharp from 'sharp'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadTs(relativePath, mocks = {}) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(root, relativePath), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const localRequire = name => {
    if (Object.hasOwn(mocks, name)) return mocks[name]
    if (name.startsWith('./')) {
      const base = dirname(relativePath)
      return loadTs(`${base}/${name.slice(2)}.ts`, mocks)
    }
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(localRequire, loaded, loaded.exports)
  return loaded.exports
}

function createFakeStorageDb(initialObjects = {}, { failUploadOn } = {}) {
  const objects = new Map(Object.entries(initialObjects))
  const settings = new Map()
  const removedBatches = []

  const storage = {
    listBuckets: async () => ({ data: [{ id: 'crm-branding', allowed_mime_types: ['image/png', 'image/jpeg'] }] }),
    createBucket: async () => ({ error: null }),
    updateBucket: async () => ({ error: null }),
    from: () => ({
      list: async prefix => {
        const cleanPrefix = prefix ? (prefix.endsWith('/') ? prefix : `${prefix}/`) : ''
        const seenFolders = new Set()
        const entries = []
        for (const key of objects.keys()) {
          if (cleanPrefix && !key.startsWith(cleanPrefix)) continue
          const rest = cleanPrefix ? key.slice(cleanPrefix.length) : key
          const slash = rest.indexOf('/')
          if (slash >= 0) {
            const folder = rest.slice(0, slash)
            if (!seenFolders.has(folder)) {
              seenFolders.add(folder)
              entries.push({ name: folder, id: null, metadata: null })
            }
          } else {
            entries.push({ name: rest, id: `id-${key}`, metadata: { size: 100 } })
          }
        }
        return { data: entries, error: null }
      },
      upload: async (path, body) => {
        if (failUploadOn && path.includes(failUploadOn)) {
          return { error: { message: 'simulated upload error' } }
        }
        objects.set(path, body)
        return { error: null }
      },
      remove: async paths => {
        removedBatches.push(paths)
        for (const p of paths) objects.delete(p)
        return { error: null }
      },
      getPublicUrl: path => ({ data: { publicUrl: `https://example.supabase.co/storage/v1/object/public/crm-branding/${path}` } }),
    }),
  }

  const from = () => ({
    upsert: async rows => {
      for (const r of rows) settings.set(r.key, r.value)
      return { error: null }
    },
    select: () => ({
      in: async () => ({
        data: Array.from(settings.entries()).map(([key, value]) => ({ key, value })),
        error: null,
      }),
    }),
  })

  return { db: { storage, from }, objects, settings, removedBatches }
}

test('generateBrandingBundle creates circular PNGs, opaque Apple icon, solid PDF PNG, and multi-size ICO', async () => {
  const server = loadTs('src/lib/branding-server.ts', {
    '@/lib/supabase/server': { createServiceClient: () => ({}) },
    './branding-public': { invalidateBrandingCache: async () => {}, readBrandingSettingsRaw: async () => ({ name: '', legacyLogoUrl: '', assets: null }) },
  })

  const samplePng = await sharp({
    create: { width: 600, height: 400, channels: 4, background: { r: 196, g: 165, b: 90, alpha: 1 } },
  }).png().toBuffer()

  const bundle = await server.generateBrandingBundle({
    croppedPng: samplePng,
    sourceImage: samplePng,
    cropInput: { zoom: 1.2, panX: 0.1, panY: -0.05, rotation: 90, paddingPct: 5, fitMode: 'fit', bgMode: 'transparent', bgColor: '#00291e' },
    version: 'test123',
  })

  const m512 = await sharp(bundle.logo512).metadata()
  const m192 = await sharp(bundle.logo192).metadata()
  const m32 = await sharp(bundle.icon32).metadata()
  const m16 = await sharp(bundle.icon16).metadata()
  const mApple = await sharp(bundle.appleTouchIcon).metadata()
  const mSolid = await sharp(bundle.logo512Solid).metadata()

  assert.equal(m512.width, 512)
  assert.equal(m512.height, 512)
  assert.equal(m192.width, 192)
  assert.equal(m32.width, 32)
  assert.equal(m16.width, 16)
  assert.equal(mApple.width, 180)
  assert.equal(mApple.height, 180)
  assert.equal(mApple.hasAlpha, false, 'apple-touch-icon must be opaque so iOS does not render black corners')
  assert.equal(mSolid.hasAlpha, false, 'solid logo must be opaque for jsPDF/email compatibility')
  assert.equal(bundle.faviconIco.readUInt16LE(2), 1)
  assert.equal(bundle.faviconIco.readUInt16LE(4), 3)
  assert.ok(bundle.sourcePng && bundle.sourcePng.length > 0)

  // Rejects fake SVG bytes
  await assert.rejects(() =>
    server.generateBrandingBundle({ croppedPng: Buffer.from('<svg></svg>'), cropInput: {} })
  )
})

test('saveBrandingLogoBundle purges ALL old logos and deleteAllBrandingLogos empties the bucket', async () => {
  const fake = createFakeStorageDb({
    'logo/company-logo.png': Buffer.from('old-legacy'),
    'branding/v-old/logo-512.png': Buffer.from('old-version'),
  })
  let invalidated = 0

  const server = loadTs('src/lib/branding-server.ts', {
    '@/lib/supabase/server': { createServiceClient: () => fake.db },
    './branding-public': {
      invalidateBrandingCache: async () => { invalidated++ },
      readBrandingSettingsRaw: async () => ({ name: 'Bhuwanta Developers', legacyLogoUrl: '', assets: null }),
    },
  })

  const samplePng = await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 41, b: 30, alpha: 1 } },
  }).png().toBuffer()

  const saved = await server.saveBrandingLogoBundle({
    croppedPng: samplePng,
    sourceImage: samplePng,
    cropInput: { bgColor: '#00291e' },
  })

  assert.equal(saved.deletedOldCount, 2)
  assert.equal(invalidated, 1)
  assert.ok(!fake.objects.has('logo/company-logo.png'))
  assert.ok(!fake.objects.has('branding/v-old/logo-512.png'))
  assert.ok(Array.from(fake.objects.keys()).every(k => k.startsWith(`branding/v-${saved.assets.version}/`)))
  assert.equal(fake.settings.get('company_logo_url'), saved.branding.logoUrl)

  const removed = await server.deleteAllBrandingLogos()
  assert.ok(removed.deletedCount >= 7)
  assert.equal(fake.objects.size, 0)
  assert.equal(fake.settings.get('company_logo_url'), '')
  assert.equal(fake.settings.get('company_branding_assets'), '')
  assert.equal(invalidated, 2)
})

test('saveBrandingLogoBundle rolls back partial upload if a file upload fails', async () => {
  const fake = createFakeStorageDb({
    'logo/company-logo.png': Buffer.from('keep-me'),
  }, { failUploadOn: 'favicon.ico' })

  const server = loadTs('src/lib/branding-server.ts', {
    '@/lib/supabase/server': { createServiceClient: () => fake.db },
    './branding-public': {
      invalidateBrandingCache: async () => { throw new Error('Should not invalidate on failure') },
      readBrandingSettingsRaw: async () => ({ name: 'Bhuwanta', legacyLogoUrl: '', assets: null }),
    },
  })

  const samplePng = await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 41, b: 30, alpha: 1 } },
  }).png().toBuffer()

  await assert.rejects(() =>
    server.saveBrandingLogoBundle({ croppedPng: samplePng, cropInput: {} })
  )
  assert.deepEqual(Array.from(fake.objects.keys()), ['logo/company-logo.png'])
})

test('renderFallbackPng and renderFallbackIco produce valid monogram images', async () => {
  const server = loadTs('src/lib/branding-server.ts', {
    '@/lib/supabase/server': { createServiceClient: () => ({}) },
    './branding-public': { invalidateBrandingCache: async () => {}, readBrandingSettingsRaw: async () => ({ name: '', legacyLogoUrl: '', assets: null }) },
  })
  const png = await server.renderFallbackPng(192, 'Bhuwanta Developers')
  const meta = await sharp(png).metadata()
  assert.equal(meta.width, 192)
  assert.equal(meta.height, 192)

  const icoBuf = await server.renderFallbackIco('Bhuwanta Developers')
  assert.equal(icoBuf.readUInt16LE(2), 1)
  assert.equal(icoBuf.readUInt16LE(4), 3)
})
