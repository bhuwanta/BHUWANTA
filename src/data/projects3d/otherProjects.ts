import type { LayoutProjectConfig } from '@/lib/layout3d/types'

/**
 * 3D layouts built from each project's layout PDF in Sanity (see scripts/layout3d/generic).
 * No `inventory`: these projects show no Sold / Available status until the lists are provided,
 * so every plot offers "Ask availability" instead.
 */
const WHATSAPP = '919666504405'

export const OTHER_LAYOUTS: LayoutProjectConfig[] = [
  {
    slug: 'tjr-township',
    projectName: 'TJR Township',
    location: 'Sangareddy, Mumbai Highway',
    district: 'Sangareddy',
    datasetUrl: '/data/layouts/tjr-township.json',
    pdfLayoutUrl: 'https://cdn.sanity.io/files/dx02e75g/production/fed09b5ace0fc1757da952c861c95490bcf8ef07.pdf',
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.586525,78.088632',
    whatsappNumber: WHATSAPP,
    ventures: [{ key: 'TJR', name: 'TJR Township', shortName: 'TJR' }],
    annotations: [{ id: 'tjr', label: 'TJR Township', sublabel: '585 plots', kind: 'venture', venture: 'TJR' }],
  },
  {
    slug: 'sv-kanaka-maple-homes',
    sanitySlug: 's-v-kanaka-maple-homes',
    projectName: 'S.V. Kanaka Maple Homes',
    location: 'Mallapur, near Yadagirigutta',
    district: 'Yadadri Bhuvanagiri',
    datasetUrl: '/data/layouts/s-v-kanaka-maple-homes.json',
    pdfLayoutUrl: 'https://cdn.sanity.io/files/dx02e75g/production/800d87c0f3235291cd7be7294aeb90dfa487fa36.pdf',
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.625177,78.903841',
    whatsappNumber: WHATSAPP,
    ventures: [{ key: 'MH', name: 'Maple Homes', shortName: 'Maple' }],
    annotations: [{ id: 'mh', label: 'Maple Homes', sublabel: '297 plots', kind: 'venture', venture: 'MH' }],
  },
  {
    slug: 'rpl-county',
    projectName: 'RPL County',
    location: 'Nandigama, Bengaluru Highway',
    district: 'Ranga Reddy',
    datasetUrl: '/data/layouts/rpl-county.json',
    pdfLayoutUrl: 'https://cdn.sanity.io/files/dx02e75g/production/7bd10b2b9201d465665d7d989a57c0a1065bfe8d.pdf',
    googleMapsUrl: 'https://www.google.com/maps/search/?api=1&query=17.1274888,78.2973946',
    whatsappNumber: WHATSAPP,
    ventures: [{ key: 'RPL', name: 'RPL County', shortName: 'RPL' }],
    annotations: [{ id: 'rpl', label: 'RPL County', sublabel: '146 plots', kind: 'venture', venture: 'RPL' }],
  },
]
