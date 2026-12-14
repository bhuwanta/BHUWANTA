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

// The Collaborate County listing graphic, replaced everywhere by the Shabad poster.
const ccAsset = 'https://cdn.sanity.io/images/dx02e75g/production/13576863588442c05ff826aa0dc97e4ba6092ed7-1428x728.jpg'
const poster = '/images/shabad-isha-yoga-centre.jpg'
const otherAsset = 'https://cdn.sanity.io/images/dx02e75g/production/0a1b2c3d4e5f60718293a4b5c6d7e8f901234567-1600x900.png'

test('displayImageUrl swaps the Collaborate County graphic for the poster, with or without a query', () => {
  assert.equal(displayImageUrl(ccAsset), poster)
  assert.equal(displayImageUrl(`${ccAsset}?w=800`), poster)
})

test('displayImageUrl leaves every other image untouched', () => {
  assert.equal(displayImageUrl(otherAsset), otherAsset)
  assert.equal(displayImageUrl('/images/hero.jpg'), '/images/hero.jpg')
})

test('displayImageUrl returns undefined for a missing image', () => {
  assert.equal(displayImageUrl(undefined), undefined)
  assert.equal(displayImageUrl(null), undefined)
  assert.equal(displayImageUrl(''), undefined)
})

test('displayImageSize and displayImagePosition describe the image as shown', () => {
  assert.deepEqual(displayImageSize(ccAsset), { width: 1122, height: 1402 })
  assert.deepEqual(displayImageSize(poster), { width: 1122, height: 1402 })
  assert.deepEqual(displayImageSize(otherAsset), { width: 1600, height: 900 })
  assert.equal(displayImageSize('/images/hero.jpg'), null)
  assert.equal(displayImagePosition(ccAsset), '50% 30%')
  assert.equal(displayImagePosition(otherAsset), undefined)
})

test('correctImageUrls swaps the asset anywhere in a CMS result and leaves everything else as it was', () => {
  const result = correctImageUrls({ images: [ccAsset, otherAsset], hero: { asset: { url: ccAsset } }, heading: '', plots: 296, brochure: null, note: `Photo: ${ccAsset}` })
  assert.deepEqual(result, { images: [poster, otherAsset], hero: { asset: { url: poster } }, heading: '', plots: 296, brochure: null, note: `Photo: ${ccAsset}` })
  assert.deepEqual(correctImageUrls(result), result)
})

test('sanityImageAtWidth sizes Sanity URLs and leaves local ones alone', () => {
  const url = new URL(sanityImageAtWidth(otherAsset, 640))
  assert.equal(url.searchParams.get('w'), '640')
  assert.equal(sanityImageAtWidth(poster, 640), poster)
})
