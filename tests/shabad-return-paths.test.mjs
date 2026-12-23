import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const shabadForm = '/shabad-open-plots#book-visit'

function load(path, mocks = {}) {
  const source = readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  })
  const exports = {}
  new Function('require', 'exports', outputText)(id => mocks[id] ?? require(id), exports)
  return exports
}

const visibility = load('lib/project-contact-visibility.ts')
const links = load('lib/project-links.ts', { '@/lib/project-contact-visibility': visibility })

test('Collaborate County listing and navigation use the Shabad form while project contact stays off', () => {
  const slug = 'collaborate-county'
  assert.equal(visibility.contactButtonsOff(slug), true)
  assert.equal(links.projectEnquiryHref('COLLABORATE COUNTY', slug), shabadForm)
  assert.equal(links.projectVisitHref(`/projects/${slug}`), shabadForm)
  assert.equal(links.projectVisitHref(`/projects/${slug}/videos`), shabadForm)
  assert.equal(links.projectEnquiryHref('VIAN VALLEY', 'vian-valley'), '/projects/vian-vally#book-visit')
  assert.equal(links.projectEnquiryHref('RPL COUNTY'), '/?project=RPL%20COUNTY#book-visit')
})

// Render both real enquiry links and the footer, replacing the CMS and media widgets only.
async function videoPageLinks(slug, name, withMedia = false) {
  const blank = () => null
  const { default: page } = load('app/(public)/projects/[slug]/videos/page.tsx', {
    '@/lib/project-links': links,
    '@/lib/project-contact-visibility': visibility,
    '@/lib/sanity': { sanityFetch: async () => ({
      name, projectVideos: withMedia ? [{ title: 'Walkthrough', source: 'upload' }] : [],
    }) },
    '@/lib/site-url': { getSiteUrl: () => 'https://example.test' },
    '@/lib/utils': {},
    '@/components/seo/JsonLd': { JsonLd: blank, buildBreadcrumbSchema: blank },
    '@/components/ui/PageBanner': { PageBanner: blank },
    '@/components/ui/CtaSection': load('components/ui/CtaSection.tsx', { 'next/link': 'a' }),
    '@/components/ui/ProjectVideosGrid': { ProjectVideosGrid: blank },
    '@/components/ui/ProjectHighlightImages': { ProjectHighlightImages: blank },
    '@/components/ui/ProjectHighlightsTabs': { ProjectHighlightsTabs: blank },
    'next/link': 'a',
    'next/navigation': { notFound: () => assert.fail('Expected a project') },
  })
  const html = renderToStaticMarkup(await page({ params: Promise.resolve({ slug }) }))
  return [...JSDOM.fragment(html).querySelectorAll('a')]
    .filter(a => ['Enquire Now', 'Book a Free Site Visit'].includes(a.textContent.trim()))
    .map(a => a.getAttribute('href'))
}

test('Collaborate County highlights link to Shabad with and without media', async () => {
  for (const withMedia of [false, true]) {
    assert.deepEqual(await videoPageLinks('collaborate-county', 'COLLABORATE COUNTY', withMedia), [shabadForm, shabadForm])
  }
})

test('other highlights retain their existing project and home form destinations', async () => {
  const arudra = '/projects/arudra#book-visit'
  assert.deepEqual(await videoPageLinks('arudra', 'ARUDRA'), [arudra, arudra])
  assert.deepEqual(await videoPageLinks('rpl-county', 'RPL COUNTY  '), ['/?project=RPL%20COUNTY#book-visit', '/#book-visit'])
})
