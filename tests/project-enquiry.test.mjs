import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, afterEach, test } from 'node:test'
import { JSDOM } from 'jsdom'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'https://example.test/projects/arudra',
})
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.navigator = dom.window.navigator
globalThis.IS_REACT_ACT_ENVIRONMENT = true

// Initialise React DOM after the document, so controlled input events work.
const React = require('react')
const { act } = React
const { createRoot } = require('react-dom/client')
const originalFetch = globalThis.fetch
globalThis.fetch = async () => {
  throw new Error('Project enquiry regression tests must never call a live API')
}

let root
let container

// These are the six CMS project identities. TJR deliberately includes trailing
// whitespace to protect exact lead attribution from presentation normalisation.
const projects = [
  { name: 'ARUDRA EXOTICA EARTHSTAY VILLAS', location: 'Banglore Highway near to Kothur', cmsSlug: 'arudra', pageSlug: 'arudra', dynamic: true },
  { name: 'RPL COUNTY', location: 'Banglore Highway near kothur', cmsSlug: 'rpl-county', pageSlug: 'rpl-county', dynamic: true },
  { name: 'S.V.KANAKA MAPLE HOMES', location: 'Yadigiri Gutta Temple near Mallapur village', cmsSlug: 's-v-kanaka-maple-homes', pageSlug: 'sv-kanaka-maple-homes' },
  { name: 'VIAN VALLEY', location: 'SHABAD', cmsSlug: 'vian-valley', pageSlug: 'vian-vally' },
  { name: 'TJR TownShip  ', location: 'SANGAREDDY JUNCTION ', cmsSlug: 'tjr-township', pageSlug: 'tjr-township' },
  { name: 'VAIBHAV COUNTY', location: 'SADASHIVPET', cmsSlug: 'vaibhav-county', pageSlug: 'vaibhav-county' },
]

function sourceLoader(mocks = {}) {
  const modules = new Map()
  function loadSource(relativePath) {
    const filename = resolve(repositoryRoot, relativePath)
    if (modules.has(filename)) return modules.get(filename).exports
    const loadedModule = { exports: {} }
    modules.set(filename, loadedModule)
    const code = ts.transpileModule(readFileSync(filename, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true,
      },
    }).outputText
    function localRequire(name) {
      if (Object.hasOwn(mocks, name)) return mocks[name]
      if (name.startsWith('@/')) {
        const stem = `src/${name.slice(2)}`
        const source = ['.ts', '.tsx'].map(extension => stem + extension)
          .find(candidate => existsSync(resolve(repositoryRoot, candidate)))
        assert.ok(source, `Cannot resolve source module ${name}`)
        return loadSource(source)
      }
      return require(name)
    }
    new Function('require', 'module', 'exports', code)(localRequire, loadedModule, loadedModule.exports)
    return loadedModule.exports
  }
  return loadSource
}

async function mountProjectPage(project, { otpEnabled = false, otpReject = false, tracking } = {}) {
  const calls = { formProps: [], detailProps: [], leads: [], navigation: [], sms: [], verifications: [] }
  const cmsProject = {
    ...project,
    slug: { current: project.cmsSlug },
    description: 'Project information supplied by the CMS.',
    googleMapsUrl: `https://maps.example.test/${project.cmsSlug}`,
  }
  const mocks = {
    'next/navigation': {
      useRouter: () => ({ push: url => calls.navigation.push(url) }),
      notFound: () => { throw new Error('Fixture project unexpectedly returned notFound') },
    },
    'next/link': {
      __esModule: true,
      default: ({ prefetch, ...props }) => React.createElement('a', { ...props, 'data-prefetch': prefetch }),
    },
    '@/lib/sanity': {
      projectByNameQuery: 'project-by-name',
      projectBySlugQuery: 'project-by-slug',
      projectSlugsQuery: 'project-slugs',
      sanityFetch: async ({ query, params }) => {
        if (query === 'project-by-name') assert.ok(project.name.startsWith(params.name))
        else assert.equal(params.slug, project.cmsSlug)
        return cmsProject
      },
    },
    '@/lib/hooks/useOtpConfig': {
      useOtpConfig: () => ({
        isOtpEnabled: otpEnabled,
        isLoading: false,
        hasError: false,
        retryOtpConfig() {},
      }),
    },
    '@/lib/lead-submission': {
      submitContactLead: async data => {
        calls.leads.push(data)
        return { leadId: 'offline-regression-lead' }
      },
    },
    '@/lib/gtag': tracking ?? { fireLeadConversion() {}, trackEnquiryStep() {} },
    '@/lib/firebase/phone-otp': {
      loadPhoneAuth: async () => ({
        auth: {},
        RecaptchaVerifier: class { clear() {} },
        signInWithPhoneNumber: async (_auth, phone) => {
          calls.sms.push(phone)
          return { confirm: async code => {
            calls.verifications.push(code)
            if (otpReject) throw new Error('Offline verification rejection')
            return {}
          } }
        },
      }),
    },
    // Media and download behaviour is separate from this regression. Preserve
    // the enquiry destination passed by the real page for the routing assertion.
    '@/components/ui/ProjectDetailActions': {
      ProjectDetailActions: props => {
        calls.detailProps.push(props)
        return React.createElement('a', { href: props.enquiryLink }, 'Enquire Now')
      },
    },
  }
  const loadSource = sourceLoader(mocks)
  const { ContactForm } = loadSource('src/components/ui/ContactForm.tsx')
  mocks['@/components/ui/ContactForm'] = {
    ContactForm: props => {
      calls.formProps.push(props)
      return React.createElement(ContactForm, props)
    },
  }

  let page
  if (project.areaPage) {
    const { default: AreaPage } = loadSource(`src/app/(public)/${project.areaPage}/page.tsx`)
    page = await AreaPage()
  } else if (project.dynamic) {
    const { default: ProjectPage } = loadSource('src/app/(public)/projects/[slug]/page.tsx')
    page = await ProjectPage({ params: Promise.resolve({ slug: project.cmsSlug }) })
  } else {
    const { default: ProjectPage } = loadSource(`src/app/(public)/projects/${project.pageSlug}/page.tsx`)
    const serverComponent = await ProjectPage() // async: it 404s first when the project is switched off in Sanity
    page = await serverComponent.type(serverComponent.props)
  }

  dom.reconfigure({ url: `https://example.test/${project.areaPage || 'projects/' + project.pageSlug}${project.query || ''}` })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(page))
  return { calls, cmsProject }
}

async function submitCurrentForm() {
  await act(async () => {
    container.querySelector('form').dispatchEvent(
      new dom.window.Event('submit', { bubbles: true, cancelable: true }),
    )
  })
}

async function fillAndSubmit({ phone = '9000000000', country } = {}) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
  if (country) {
    await act(async () => {
      const select = container.querySelector('[name="phoneCountry"]')
      select.value = country
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
    })
  }
  await act(async () => {
    for (const [name, value] of [['name', 'Offline regression test'], ['phone', phone]]) {
      const input = container.querySelector(`[name="${name}"]`)
      setter.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    }
    container.querySelector('[name="agree"]').click()
  })
  assert.equal(container.querySelector('form').checkValidity(), true)
  await submitCurrentForm()
}

afterEach(async () => {
  if (root) await act(async () => root.unmount())
  root = null
  container?.remove()
  container = null
})

after(() => {
  globalThis.fetch = originalFetch
  dom.window.close()
})

for (const project of projects) {
  test(`${project.pageSlug}: the page sends an enquiry for its exact CMS project`, async () => {
    const { calls, cmsProject } = await mountProjectPage(project)

    assert.equal(container.querySelectorAll('#book-visit').length, 1, 'Only one local enquiry target is allowed')
    assert.equal(container.querySelectorAll('form').length, 1, 'Every project must expose exactly one inline form')
    const section = container.querySelector('#book-visit')
    const heading = section.querySelector(`#${section.getAttribute('aria-labelledby')}`)
    assert.equal(heading?.tagName, 'H2')
    assert.match(heading.textContent, /quote.*site visit/i)

    const props = calls.formProps.at(-1)
    assert.equal(props.initialProject, project.name)
    assert.deepEqual(props.projectsList, [{ name: project.name, location: project.location }])
    assert.equal(props.compact, true)
    assert.deepEqual(
      Array.from(section.querySelectorAll('input, select, textarea'), field => field.name).sort(),
      project.pageSlug === 'arudra' ? ['agree', 'name', 'phone', 'phoneCountry'] : ['agree', 'name', 'phone'],
      'Only Arudra adds an optional country-code selector',
    )
    assert.deepEqual(
      Array.from(section.querySelectorAll('[required]'), field => field.name).sort(),
      ['agree', 'name', 'phone'],
    )
    assert.equal(section.querySelector('[name="agree"]').checked, false, 'Consent must remain opt-in')
    assert.ok(section.querySelector('a[href="/policies"]'))

    const enquiryLinks = Array.from(container.querySelectorAll('a[href*="#book-visit"]'))
    assert.ok(enquiryLinks.length >= 3, 'Hero, project actions and footer must all lead to the form')
    assert.ok(enquiryLinks.every(link => link.getAttribute('href') === '#book-visit'))
    assert.equal(calls.detailProps.at(-1).enquiryLink, '#book-visit')
    assert.equal(
      container.querySelector('.editorial-banner a[target="_blank"]')?.getAttribute('href'),
      cmsProject.googleMapsUrl,
      'The hero location link must retain the current CMS map',
    )

    await fillAndSubmit()
    assert.equal(calls.leads.length, 1)
    assert.equal(calls.leads[0].project, project.name, 'The saved identity must not be a formatted display name')
    assert.equal(calls.leads[0].location, project.location)
    assert.equal(calls.leads[0].enquiryType, 'Pricing Details', 'Keep existing compact-form attribution')
    assert.match(calls.leads[0].sourcePage, new RegExp(`/projects/${project.pageSlug}`))
    assert.deepEqual(calls.navigation, ['/thank-you'])

    if (project.pageSlug === 'arudra') {
      const pricing = container.querySelector('[aria-labelledby="arudra-pricing-title"]')
      assert.ok(pricing)
      assert.match(pricing.textContent, /₹21,XXX/)
      assert.match(pricing.textContent, /₹32,XX,XXX/)
      assert.match(pricing.textContent, /150\s*sq\. yd\./)
    }
  })
}

test('Shabad compact form submits a Collaborate County enquiry with the correct location', async () => {
  const { calls } = await mountProjectPage({
    name: 'COLLABORATE COUNTY', cmsSlug: 'collaborate-county', areaPage: 'shabad-open-plots',
  })
  assert.doesNotMatch(container.textContent, /optional message|choose vian valley in the enquiry form/i)
  assert.equal(container.querySelector('#book-visit button[type="submit"]').textContent, 'Request a callback')
  await fillAndSubmit()
  assert.equal(calls.leads.length, 1)
  assert.equal(calls.leads[0].project, 'COLLABORATE COUNTY')
  assert.equal(calls.leads[0].location, 'Shabad')
  assert.match(calls.leads[0].sourcePage, /\/shabad-open-plots/)
  assert.deepEqual(calls.navigation, ['/thank-you'])
})

test('3D price links match the residential plots in the Collaborate County dataset only', () => {
  const { shabadPlotHref, parseShabadPlot } = sourceLoader()('src/lib/shabad-plot.ts')
  const { plots } = JSON.parse(readFileSync('public/data/layouts/collaborate-county.json', 'utf8'))
  for (const { n, cat } of plots) {
    const residential = ['s45', 's46', 's50', 's60', 'other'].includes(cat)
    assert.equal(parseShabadPlot(n), residential ? n : null)
    assert.equal(shabadPlotHref('collaborate-county', n, 'Available'),
      residential ? `/shabad-open-plots?plot=${n}#book-visit` : null)
  }
  for (const invalid of [null, '0', '150.1', '150x', '0150', '150&email=x', '999']) {
    assert.equal(parseShabadPlot(invalid), null)
  }
  assert.equal(shabadPlotHref('arudra', '150', 'Available'), null)
  assert.equal(shabadPlotHref('collaborate-county', '150', 'Sold'), null)
})

for (const otpEnabled of [false, true]) {
  test(`3D Shabad plot is visible and reaches WhatsApp and the saved lead (OTP ${otpEnabled})`, async t => {
    const load = sourceLoader()
    const { shabadPlotHref } = load('src/lib/shabad-plot.ts')
    const href = shabadPlotHref('collaborate-county', '150', 'Available')
    dom.reconfigure({ url: 'https://example.test/projects/collaborate-county/3d?gclid=offline-click' })
    t.after(() => window.sessionStorage.clear())
    const { LeadAttributionCapture } = sourceLoader({
      'next/navigation': { usePathname: () => window.location.pathname },
    })('src/components/ui/LeadAttributionCapture.tsx')
    const capture = createRoot(document.createElement('div'))
    await act(async () => capture.render(React.createElement(LeadAttributionCapture)))
    await act(async () => capture.unmount())
    const { calls } = await mountProjectPage({
      name: 'COLLABORATE COUNTY', cmsSlug: 'collaborate-county', areaPage: 'shabad-open-plots',
      query: href.slice(href.indexOf('?')),
    }, { otpEnabled })
    const card = container.querySelector('#book-visit')
    assert.match(card.textContent, /Ask about Plot 150/)
    const prefill = new URL(card.querySelector('a[href^="https://wa.me/"]').href).searchParams.get('text')
    assert.match(prefill, /Selected plot: 150\.$/)
    assert.doesNotMatch(prefill, /offline-click/)
    assert.equal(calls.leads.length, 0)
    await fillAndSubmit()
    if (otpEnabled) {
      assert.equal(calls.leads.length, 0)
      await act(async () => {
        const input = container.querySelector('#otp')
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, '123456')
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      })
      await submitCurrentForm()
    }
    assert.equal(calls.leads.length, 1)
    assert.equal(calls.leads[0].project, 'COLLABORATE COUNTY')
    assert.equal(calls.leads[0].attribution.gclid, 'offline-click')
    assert.match(calls.leads[0].message, /Plot 150 at Collaborate County, Shabad/)
  })
}

test('Clearing the plot restores the general form and WhatsApp message without losing the paid source', async t => {
  t.after(() => window.sessionStorage.clear())
  const { calls } = await mountProjectPage({
    name: 'COLLABORATE COUNTY', cmsSlug: 'collaborate-county', areaPage: 'shabad-open-plots',
    query: '?plot=150&utm_source=google#book-visit',
  })
  const card = container.querySelector('#book-visit')
  await act(async () => card.querySelector('button[type="button"]').click())
  assert.equal(window.location.search, '?utm_source=google')
  assert.equal(window.location.hash, '#book-visit')
  assert.doesNotMatch(card.textContent, /Plot 150/)
  assert.doesNotMatch(new URL(card.querySelector('a[href^="https://wa.me/"]').href).searchParams.get('text'), /Selected plot/)
  await fillAndSubmit()
  assert.equal(calls.leads.length, 1)
  assert.equal(calls.leads[0].message, undefined)
})

test('Shabad shows plot costs before registration and links the comparison to the existing form', async () => {
  const { calls } = await mountProjectPage({
    name: 'COLLABORATE COUNTY', cmsSlug: 'collaborate-county', areaPage: 'shabad-open-plots',
  })
  const hero = container.querySelector('h1').closest('section')
  assert.match(hero.querySelector('h1').textContent, /Shabad open plots for sale.*Collaborate County/)
  assert.match(hero.textContent, /Ranga Reddy, Telangana/)
  assert.match(hero.textContent, /150 to 731 sq. yds/)
  assert.match(hero.textContent, /From ₹25,999 per sq. yd./)
  const compare = hero.querySelector('a[href="#plot-prices"]')
  assert.equal(hero.querySelectorAll('a[href="#plot-prices"]').length, 1)
  assert.match(compare.textContent, /Compare prices by plot size/)
  assert.ok(compare.compareDocumentPosition(hero.querySelector('#book-visit')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING)
  assert.match(hero.textContent, /3 km from Shabad Mandal headquarters and 18 km from Shadnagar/)
  const prices = container.querySelector('#plot-prices')
  assert.match(prices.textContent, /Registration and other charges are extra/)
  assert.deepEqual([...prices.querySelectorAll('tbody tr')].map(row => [
    row.querySelector('th').textContent, row.lastElementChild.textContent,
  ]), [['150 sq. yds', '₹38,99,850'], ['167 sq. yds', '₹43,41,833'], ['200 sq. yds', '₹51,99,800']])
  assert.ok(prices.querySelector('a[href="#book-visit"]'))
  assert.equal(calls.leads.length, 0)
})

test('Shabad gallery requests one photo at a time, and the video only on demand', async () => {
  const { ShabadMedia } = sourceLoader({
    'next/image': { __esModule: true, default: ({ src, alt, loading }) => React.createElement('img', { src, alt, loading }) },
  })('src/app/(public)/shabad-open-plots/ShabadMedia.tsx')
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(React.createElement(ShabadMedia, {
    images: ['/first.jpg', '/second.jpg'], videoUrl: '/site.mp4',
  })))
  assert.equal(container.querySelectorAll('img').length, 1)
  assert.equal(container.querySelector('img').getAttribute('loading'), 'lazy')
  assert.equal(container.querySelector('video, iframe'), null)
  await act(async () => container.querySelector('[aria-label="Next project photo"]').click())
  assert.equal(container.querySelector('img').getAttribute('src'), '/second.jpg')
  const toggle = () => [...container.querySelectorAll('button')].find(b => /Play site video|Back to photos/.test(b.textContent))
  await act(async () => toggle().click())
  assert.equal(container.querySelector('video').getAttribute('src'), '/site.mp4')
  await act(async () => toggle().click())
  assert.equal(container.querySelector('video, iframe'), null)
  assert.equal(container.querySelector('img').getAttribute('src'), '/second.jpg')
})

test('Shabad offers the approved contact options before the layout, without counting a dial as a lead', async t => {
  const { calls } = await mountProjectPage({
    name: 'COLLABORATE COUNTY', cmsSlug: 'collaborate-county', areaPage: 'shabad-open-plots',
  })
  const card = container.querySelector('#book-visit')
  assert.equal(container.querySelectorAll('#book-visit').length, 1)
  assert.equal(container.querySelectorAll('form').length, 1)
  const dial = card.querySelector('a[href^="tel:"]')
  assert.equal(dial.getAttribute('href'), 'tel:+919000008479')
  assert.equal(new URL(card.querySelector('a[href^="https://wa.me/"]').href).pathname, '/919666504405')
  assert.match(card.textContent, /Collaborate County, Shabad/)
  const layout = container.querySelector('a[href="/projects/collaborate-county/3d"]')
  assert.ok(card.compareDocumentPosition(layout) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING)
  assert.equal(layout.target, '')
  assert.equal(layout.getAttribute('data-prefetch'), 'false')
  assert.match(container.textContent, /₹38,99,850 before registration/)
  const events = []
  const originalTag = window.gtag
  t.after(() => { window.gtag = originalTag })
  window.gtag = (...args) => events.push(args)
  dial.addEventListener('click', e => e.preventDefault())
  dial.click()
  assert.deepEqual(events.map(e => e[1]), ['phone_click'])
  assert.doesNotMatch(JSON.stringify(events), /9000008479|AW-/)
  assert.equal(calls.leads.length, 0)
})

test('Shabad sends one Ads event for the saved ID and waits for tag processing before navigation', async t => {
  const tracking = sourceLoader()('src/lib/gtag.ts')
  const originalTag = window.gtag
  t.after(() => { window.gtag = originalTag })
  const conversions = []
  window.gtag = (command, name, params) => {
    if (command === 'event' && name === 'conversion') conversions.push(params)
  }
  const { calls } = await mountProjectPage({
    name: 'COLLABORATE COUNTY', cmsSlug: 'collaborate-county', areaPage: 'shabad-open-plots',
  }, { tracking })
  await tracking.fireLeadConversion(' ')
  assert.equal(conversions.length, 0)
  await fillAndSubmit()
  assert.equal(calls.leads.length, 1)
  assert.equal(conversions.length, 1)
  assert.equal(conversions[0].send_to, 'AW-18301435119/N10ICO3ygPscEO_55pZE')
  assert.equal(conversions[0].transaction_id, 'offline-regression-lead')
  assert.deepEqual(calls.navigation, [])
  await act(async () => { conversions[0].event_callback() })
  assert.deepEqual(calls.navigation, ['/thank-you'])
})

test('blocked or unresponsive tags cannot prevent a saved enquiry from completing', async t => {
  const { fireLeadConversion } = sourceLoader()('src/lib/gtag.ts')
  const originalTag = window.gtag
  t.after(() => { window.gtag = originalTag })
  window.gtag = () => { throw new Error('blocked') }
  await fireLeadConversion('saved-1')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  window.gtag = () => {}
  const fallback = fireLeadConversion('saved-2')
  t.mock.timers.tick(1200)
  await fallback
})

test('Shabad and Collaborate County enquiries share a GA4 group without relabelling other projects', t => {
  const { trackEnquiryStep } = sourceLoader()('src/lib/gtag.ts')
  const gtag = t.mock.fn()
  const originalTag = window.gtag
  t.after(() => { window.gtag = originalTag })
  window.gtag = gtag
  for (const [path, group] of [
    ['/shabad-open-plots?utm_source=google#book-visit', 'collaborate_county'],
    ['/projects/collaborate-county/', 'collaborate_county'],
    ['/projects/arudra', 'arudra'],
    ['/shadnagar-open-plots', 'other'],
  ]) {
    dom.reconfigure({ url: `https://example.test${path}` })
    trackEnquiryStep('submission_succeeded', 'contact')
    assert.deepEqual(gtag.mock.calls.at(-1).arguments, ['event', 'enquiry_submission_succeeded', {
      send_to: 'G-98QJJZ5DCG', form_id: 'contact', project_group: group,
    }])
  }
})

test('Shabad keeps the floating shortcut clear of its contact card', async t => {
  dom.reconfigure({ url: 'https://example.test/shabad-open-plots' })
  const originalObserver = globalThis.IntersectionObserver
  let report
  globalThis.IntersectionObserver = class {
    constructor(callback) { report = callback }
    observe(card) { assert.equal(card.id, 'book-visit') }
    disconnect() {}
  }
  t.after(() => { globalThis.IntersectionObserver = originalObserver })
  const { WhatsAppFloat } = sourceLoader({
    'next/navigation': { usePathname: () => window.location.pathname },
  })('src/components/ui/WhatsAppFloat.tsx')
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(React.createElement('main', null,
    React.createElement('div', { id: 'book-visit' }), React.createElement(WhatsAppFloat))))
  await act(async () => report([{ isIntersecting: true }]))
  assert.equal(container.querySelector('button'), null)
  await act(async () => report([{ isIntersecting: false }]))
  assert.ok(container.querySelector('button'))
})

test('Shabad floating WhatsApp prefill names Collaborate County and keeps the paid source', async t => {
  dom.reconfigure({ url: 'https://example.test/shabad-open-plots?utm_source=google&utm_medium=cpc&utm_id=1234' })
  const open = t.mock.method(window, 'open', () => null)
  t.after(() => window.sessionStorage.clear())
  const { WhatsAppFloat } = sourceLoader({
    'next/navigation': { usePathname: () => window.location.pathname },
  })('src/components/ui/WhatsAppFloat.tsx')
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(React.createElement(WhatsAppFloat)))
  container.querySelector('button').click()
  const message = new URL(open.mock.calls[0].arguments[0]).searchParams.get('text')
  assert.match(message, /Collaborate County plots in Shabad/)
  assert.match(message, /website source: Google Ads/)
  assert.doesNotMatch(message, /Vian|1234/i)
  dom.reconfigure({ url: 'https://example.test/shabad-open-plots?plot=150' })
  container.querySelector('button').click()
  const selected = new URL(open.mock.calls[1].arguments[0]).searchParams.get('text')
  assert.match(selected, /Selected plot: 150\.\n\[Bhuwanta website source: Google Ads\]$/)
  assert.doesNotMatch(selected, /1234/)
})

test('Arudra accepts a UAE national mobile and stores its complete country code with OTP disabled', async () => {
  const { calls } = await mountProjectPage(projects[0])
  assert.deepEqual(
    Array.from(container.querySelectorAll('[name="phoneCountry"] option'), option => option.value),
    ['IN', 'AE', 'SA', 'QA', 'OM', 'KW'],
  )
  await fillAndSubmit({ phone: '050 123 4567', country: 'AE' })
  assert.equal(calls.leads.length, 1)
  assert.equal(calls.leads[0].phone, '+971501234567')
  assert.equal(calls.leads[0].project, projects[0].name)
  assert.deepEqual(calls.sms, [])
})

test('Arudra requires successful OTP verification at the full international number when enabled', async () => {
  const { calls } = await mountProjectPage(projects[0], { otpEnabled: true })
  await fillAndSubmit({ phone: '+971 50 123 4567' })
  assert.deepEqual(calls.sms, ['+971501234567'])
  assert.equal(calls.leads.length, 0)
  assert.match(container.querySelector('form').textContent, /\+971501234567/)
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    const input = container.querySelector('#otp')
    setter.call(input, '123456')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await submitCurrentForm()
  assert.deepEqual(calls.verifications, ['123456'])
  assert.equal(calls.leads.length, 1)
  assert.equal(calls.leads[0].phone, '+971501234567')
})

test('Arudra cannot save an international enquiry after OTP verification fails', async () => {
  const { calls } = await mountProjectPage(projects[0], { otpEnabled: true, otpReject: true })
  await fillAndSubmit({ phone: '+971 50 123 4567' })
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    const input = container.querySelector('#otp')
    setter.call(input, '123456')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  await submitCurrentForm()
  assert.equal(calls.leads.length, 0)
  assert.deepEqual(calls.navigation, [])
})

test('Arudra rejects truncated international input without silently changing or submitting it', async () => {
  const { calls } = await mountProjectPage(projects[0])
  await fillAndSubmit({ phone: '+97150123456' })
  assert.equal(container.querySelector('[name="phone"]').value, '+97150123456')
  assert.ok(container.querySelector('#phone-error'))
  assert.equal(calls.leads.length, 0)
  assert.deepEqual(calls.sms, [])
})

test('project enquiry links use canonical local pages and preserve the unknown-project fallback', () => {
  const { projectEnquiryHref, matchEnquiryProject } = sourceLoader()('src/lib/project-links.ts')
  for (const project of projects) {
    assert.equal(
      projectEnquiryHref(project.name, project.cmsSlug),
      `/projects/${project.pageSlug}#book-visit`,
    )
  }

  const projectName = 'New Project & Phase 2 '
  const fallback = new URL(projectEnquiryHref(projectName), 'https://example.test')
  assert.equal(fallback.pathname, '/')
  assert.equal(fallback.hash, '#book-visit')
  assert.equal(fallback.searchParams.get('project'), projectName)
  assert.equal(projectEnquiryHref(projectName, ''), projectEnquiryHref(projectName))
  assert.equal(matchEnquiryProject(projects, projectName), undefined, 'Unknown names must not select another project')
  assert.strictEqual(matchEnquiryProject(projects, 'TJR Township'), projects[4])
  assert.strictEqual(matchEnquiryProject(projects, 'Vian Vally'), projects[3])
})

test('site navigation keeps project and video visitors on the matching enquiry path', () => {
  const { projectVisitHref } = sourceLoader()('src/lib/project-links.ts')
  for (const project of projects) {
    assert.equal(projectVisitHref(`/projects/${project.pageSlug}`), '#book-visit')
    assert.equal(
      projectVisitHref(`/projects/${project.cmsSlug}/videos`),
      `/projects/${project.pageSlug}#book-visit`,
    )
  }
  assert.equal(projectVisitHref('/projects'), '/#book-visit')
  assert.equal(projectVisitHref('/shabad-open-plots'), '#book-visit')
  assert.equal(projectVisitHref('/blog/buying-plots'), '/#book-visit')
})

test('a project with its enquiry form switched off sends the site-visit button to a form that exists', () => {
  const { projectVisitHref } = sourceLoader()('src/lib/project-links.ts')
  // Collaborate County's own page has no #book-visit form; the Shabad page's form lists it.
  assert.equal(projectVisitHref('/projects/collaborate-county'), '/shabad-open-plots#book-visit')
  assert.equal(projectVisitHref('/projects/collaborate-county/videos'), '/shabad-open-plots#book-visit')
})
