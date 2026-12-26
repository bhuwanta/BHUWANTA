import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadTs(relativePath) {
  const loaded = { exports: {} }
  const code = ts.transpileModule(readFileSync(resolve(root, relativePath), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText
  const localRequire = name => {
    if (name.startsWith('./')) return loadTs(`src/lib/${name.slice(2)}.ts`)
    return require(name)
  }
  new Function('require', 'module', 'exports', code)(localRequire, loaded, loaded.exports)
  return loaded.exports
}

const types = loadTs('src/lib/branding-types.ts')
const crop = loadTs('src/lib/branding-crop.ts')
const ico = loadTs('src/lib/ico.ts')
const validation = loadTs('src/lib/branding-validation.ts')

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])

test('detectImageMime validates magic bytes and rejects unsupported formats', () => {
  assert.equal(validation.detectImageMime(PNG_MAGIC), 'image/png')
  assert.equal(validation.detectImageMime(JPEG_MAGIC), 'image/jpeg')
  assert.equal(validation.detectImageMime(Buffer.from('<svg></svg>')), null)
  assert.equal(validation.detectImageMime(Buffer.from('RIFF1234WEBP')), null)
  assert.equal(validation.detectImageMime(Buffer.from('GIF89a')), null)
  assert.equal(validation.detectImageMime(Buffer.alloc(0)), null)
})

test('sanitizeCropSettings clamps out-of-range values and sanitizes colors', () => {
  const s = validation.sanitizeCropSettings({
    zoom: 99,
    panX: -5,
    panY: 'NaN',
    rotation: 45,
    paddingPct: 80,
    fitMode: 'fill',
    bgMode: 'color',
    bgColor: 'not-a-hex',
  })
  assert.deepEqual(s, {
    zoom: 4,
    panX: -1,
    panY: 0,
    rotation: 0,
    paddingPct: 30,
    fitMode: 'fill',
    bgMode: 'color',
    bgColor: '#00291e',
  })
  assert.equal(validation.sanitizeCropSettings({ zoom: 0.1, rotation: 270, bgColor: '#FFFFFF' }).zoom, 0.25)
  assert.equal(validation.sanitizeCropSettings({ rotation: 270 }).rotation, 270)
  assert.equal(validation.sanitizeCropSettings({ bgColor: '#ABCDEF' }).bgColor, '#abcdef')
})

test('crop transform and left/right/top/bottom alignment handle wide images and rotation', () => {
  const wide = { naturalWidth: 1000, naturalHeight: 500, outputSize: 200 }
  const fit = crop.computeDrawTransform({ ...wide, crop: types.DEFAULT_LOGO_CROP })
  assert.equal(fit.drawWidth, 200)
  assert.equal(fit.drawHeight, 100)

  const rotated = crop.computeDrawTransform({
    ...wide,
    crop: { ...types.DEFAULT_LOGO_CROP, rotation: 90 },
  })
  assert.equal(rotated.effectiveWidth, 100)
  assert.equal(rotated.effectiveHeight, 200)

  assert.equal(crop.computeFillZoom(1000, 500, 0), 2)
  assert.equal(crop.computeFillZoom(1000, 500, 90), 2)

  // At 100% zoom, a rotated tall logo (100x200) can snap left (-0.25) and right (+0.25)
  const leftPan = crop.computeAlignmentPan({
    ...wide,
    crop: { ...types.DEFAULT_LOGO_CROP, rotation: 90 },
    axis: 'x',
    edge: 'start',
  })
  const rightPan = crop.computeAlignmentPan({
    ...wide,
    crop: { ...types.DEFAULT_LOGO_CROP, rotation: 90 },
    axis: 'x',
    edge: 'end',
  })
  const centerPan = crop.computeAlignmentPan({
    ...wide,
    crop: { ...types.DEFAULT_LOGO_CROP, rotation: 90 },
    axis: 'x',
    edge: 'center',
  })
  assert.equal(leftPan, -0.25)
  assert.equal(rightPan, 0.25)
  assert.equal(centerPan, 0)

  // Rotation helpers cycle cleanly
  assert.equal(crop.rotateClockwise(270), 0)
  assert.equal(crop.rotateCounterClockwise(0), 270)
})

test('selectStaleBrandingPaths purges all legacy paths and old versions', () => {
  const all = [
    'logo/company-logo.png',
    'logo/company-logo.jpg',
    'branding/v-100/logo-512.png',
    'branding/v-200/logo-512.png',
    'branding/v-200/favicon.ico',
    'stray.png',
  ]
  assert.deepEqual(
    validation.selectStaleBrandingPaths(all, 'branding/v-200/'),
    ['logo/company-logo.png', 'logo/company-logo.jpg', 'branding/v-100/logo-512.png', 'stray.png']
  )
  assert.deepEqual(validation.selectStaleBrandingPaths(all, null).length, all.length)
})

test('buildIcoFromPngs produces a valid multi-size ICO header and directory', () => {
  const p16 = Buffer.concat([PNG_MAGIC, Buffer.from('16px-data')])
  const p32 = Buffer.concat([PNG_MAGIC, Buffer.from('32px-data')])
  const p48 = Buffer.concat([PNG_MAGIC, Buffer.from('48px-data')])
  const out = ico.buildIcoFromPngs([
    { size: 16, png: p16 },
    { size: 32, png: p32 },
    { size: 48, png: p48 },
  ])
  assert.equal(out.readUInt16LE(0), 0)
  assert.equal(out.readUInt16LE(2), 1)
  assert.equal(out.readUInt16LE(4), 3)

  // Check directory entries
  assert.equal(out.readUInt8(6), 16)
  assert.equal(out.readUInt32LE(6 + 8), p16.length)
  assert.equal(out.readUInt32LE(6 + 12), 6 + 48)
  assert.equal(out.readUInt8(6 + 16), 32)
  assert.equal(out.readUInt8(6 + 32), 48)

  // Verify embedded PNG signature at entry 0 offset
  const firstOffset = out.readUInt32LE(6 + 12)
  assert.ok(out.subarray(firstOffset, firstOffset + p16.length).equals(p16))

  assert.throws(() => ico.buildIcoFromPngs([]))
  assert.throws(() => ico.buildIcoFromPngs([{ size: 16, png: Buffer.from('nope') }]))
})

test('getBrandInitials and buildIconUrls generate safe fallbacks', () => {
  assert.equal(types.getBrandInitials(''), 'B')
  assert.equal(types.getBrandInitials('Bhuwanta Developers'), 'BD')
  assert.equal(types.getBrandInitials('Apex'), 'A')
  assert.equal(types.buildIconUrls('123').faviconIco, '/api/branding/asset/favicon.ico?v=123')
  assert.equal(types.buildIconUrls('default').faviconIco, '/api/branding/asset/favicon.ico')
})
