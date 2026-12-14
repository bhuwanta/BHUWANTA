import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import ts from 'typescript'

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function loadImageDisplay() {
  const filename = resolve(repositoryRoot, 'src/lib/image-display.ts')
  const loadedModule = { exports: {} }
  const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  new Function('module', 'exports', code)(loadedModule, loadedModule.exports)
  return loadedModule.exports
}

const { displayImageUrl, displayImageSize, correctImageUrls, sanityImageAtWidth, displayImagePosition } = loadImageDisplay()

// The Collaborate County listing graphic, uploaded with its bottom stat-card row already cut.
const trimmedAsset = 'https://cdn.sanity.io/images/dx02e75g/production/13576863588442c05ff826aa0dc97e4ba6092ed7-1428x728.jpg'
const otherAsset = 'https://cdn.sanity.io/images/dx02e75g/production/0a1b2c3d4e5f60718293a4b5c6d7e8f901234567-1600x900.png'

test('displayImageUrl trims the cut stat-card strip off the Collaborate County listing graphic', () => {
  const url = new URL(displayImageUrl(trimmedAsset))
  assert.equal(url.searchParams.get('rect'), '0,0,1428,640')
  assert.equal(url.pathname, new URL(trimmedAsset).pathname)
})

test('displayImageUrl keeps existing query parameters and replaces an earlier rect', () => {
  const url = new URL(displayImageUrl(`${trimmedAsset}?w=800&rect=0,0,10,10`))
  assert.equal(url.searchParams.get('w'), '800')
  assert.equal(url.searchParams.get('rect'), '0,0,1428,640')
  assert.equal(url.searchParams.getAll('rect').length, 1)
})

test('displayImageUrl leaves every other image untouched', () => {
  assert.equal(displayImageUrl(otherAsset), otherAsset)
  assert.equal(displayImageUrl('/images/hero.jpg'), '/images/hero.jpg')
  assert.equal(displayImageUrl('https://img.youtube.com/vi/abc/hqdefault.jpg'), 'https://img.youtube.com/vi/abc/hqdefault.jpg')
})

test('displayImageUrl returns undefined for a missing image', () => {
  assert.equal(displayImageUrl(undefined), undefined)
  assert.equal(displayImageUrl(null), undefined)
  assert.equal(displayImageUrl(''), undefined)
})

test('displayImageSize reports the trimmed shape, the file shape, or null', () => {
  assert.deepEqual(displayImageSize(trimmedAsset), { width: 1428, height: 640 })
  assert.deepEqual(displayImageSize(displayImageUrl(trimmedAsset)), { width: 1428, height: 640 })
  assert.deepEqual(displayImageSize(otherAsset), { width: 1600, height: 900 })
  assert.equal(displayImageSize('/images/hero.jpg'), null)
  assert.equal(displayImageSize(undefined), null)
})

test('correctImageUrls trims the asset anywhere in a CMS result and leaves everything else as it was', () => {
  const result = correctImageUrls({
    name: 'COLLABORATE COUNTY',
    images: [trimmedAsset, otherAsset],
    hero: { asset: { url: trimmedAsset } },
    heading: '',
    plots: 296,
    hidden: false,
    brochure: null,
    note: `Photo: ${trimmedAsset}`,
  })
  const trimmed = displayImageUrl(trimmedAsset)
  assert.deepEqual(result, {
    name: 'COLLABORATE COUNTY',
    images: [trimmed, otherAsset],
    hero: { asset: { url: trimmed } },
    heading: '',
    plots: 296,
    hidden: false,
    brochure: null,
    note: `Photo: ${trimmedAsset}`,
  })
  assert.equal(correctImageUrls(null), null)
  assert.deepEqual(correctImageUrls([]), [])
})

test('correctImageUrls gives the same result when run twice', () => {
  const once = correctImageUrls([trimmedAsset])
  assert.deepEqual(correctImageUrls(once), once)
})

test('sanityImageAtWidth adds a width without breaking a trim already in the URL', () => {
  const url = new URL(sanityImageAtWidth(displayImageUrl(trimmedAsset), 640))
  assert.equal(url.searchParams.get('rect'), '0,0,1428,640')
  assert.equal(url.searchParams.get('w'), '640')
  assert.equal(url.searchParams.get('auto'), 'format')
  assert.equal(sanityImageAtWidth('/images/hero.jpg', 640), '/images/hero.jpg')
})

test('displayImagePosition keeps the family in view for the Collaborate County graphic only', () => {
  assert.equal(displayImagePosition(trimmedAsset), '5% 40%')
  assert.equal(displayImagePosition(displayImageUrl(trimmedAsset)), '5% 40%')
  assert.equal(displayImagePosition(otherAsset), undefined)
  assert.equal(displayImagePosition(undefined), undefined)
})
