import { COLLABORATE_ROAD_LABELS } from '@/data/projects3d/collaborateRoadLabels'
import { COLLABORATE_PLOT_ROADS } from '@/data/projects3d/collaborateRoads'
import { COLLABORATE_PLOT_DETAILS } from '@/data/projects3d/collaborateDetails'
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
    googleMapsUrl: 'https://maps.app.goo.gl/cb3cxGViRk7PY2Nk6',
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
    googleMapsUrl: 'https://maps.app.goo.gl/44NdqNmcNEPn3e1q9',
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
    regionUrl: '/data/layouts/rpl-county-region.json',
    layoutOnly: true,
    pdfLayoutUrl: 'https://cdn.sanity.io/files/dx02e75g/production/7bd10b2b9201d465665d7d989a57c0a1065bfe8d.pdf',
    googleMapsUrl: 'https://maps.app.goo.gl/goRyp7nBr8QkefEi8',
    whatsappNumber: WHATSAPP,
    ventures: [{ key: 'RPL', name: 'RPL County', shortName: 'RPL' }],
    annotations: [{ id: 'rpl', label: 'RPL County', sublabel: '146 plots', kind: 'venture', venture: 'RPL' }],
  },
  {
    slug: 'arudra',
    projectName: 'Arudra Exotica',
    location: 'Theegapur, near Kothur, Bengaluru Highway',
    district: 'Ranga Reddy',
    datasetUrl: '/data/layouts/arudra.json',
    regionUrl: '/data/layouts/arudra-region.json',
    satelliteGround: true,
    pdfLayoutUrl: 'https://cdn.sanity.io/files/dx02e75g/production/cb2ab81814124a6585d35a67d7c0dafd4998b48d.pdf',
    googleMapsUrl: 'https://maps.app.goo.gl/ugioWZV4F4p5QyXG8?g_st=awb',
    whatsappNumber: WHATSAPP,
    ventures: [{ key: 'ARD', name: 'Arudra Exotica', shortName: 'Arudra' }],
    annotations: [{ id: 'ard', label: 'Arudra Exotica', sublabel: '154 plots', kind: 'venture', venture: 'ARD' }],
    // All plots are presented as available (green) with no booked or sold statuses.
    inventory: { available: [], booked: [], defaultStatus: 'available' },
  },
  {
    slug: 'collaborate-county',
    plotRoads: COLLABORATE_PLOT_ROADS,
    plotDetails: COLLABORATE_PLOT_DETAILS,
    projectName: 'Collaborate County',
    // Not "near Shamshabad ORR": the layout is about 38 km from ORR Exit 16 (src/data/collaborateCounty.ts).
    location: 'Shabad, southwest of Hyderabad',
    district: 'Ranga Reddy',
    datasetUrl: '/data/layouts/collaborate-county.json',
    regionUrl: '/data/layouts/collaborate-county-region.json',
    satelliteGround: true,
    pdfLayoutUrl: '/documents/collaborate_county_layout.pdf',
    googleMapsUrl: 'https://maps.app.goo.gl/AMEVD9psdRcqU1iy7',
    whatsappNumber: WHATSAPP,
    // From the brochure legend: the four residential sizes are the plots on sale (all shown green), yellow plots are
    // mortgage plots, and the 'other sizes' (lilac) plots are the commercial plots
    plotTypes: [
      { key: 's50', label: "30'×50'", color: '#22c55e', group: 'Available' },
      { key: 's46', label: "30'×46'", color: '#22c55e', group: 'Available' },
      { key: 's45', label: "30'×45'", color: '#22c55e', group: 'Available' },
      { key: 's60', label: "30'×60'", color: '#22c55e', group: 'Available' },
      { key: 'mort', label: 'Mortgage plots', color: '#f2d21b', group: 'Mortgage' },
      { key: 'sold', label: 'Sold', color: '#ef4444', group: 'Sold' },
      { key: 'other', label: 'Other sizes', color: '#22c55e', group: 'Available' },
      { key: 'comm', label: 'Commercial plots (plots 1-39)', color: '#a55fc4', group: 'Commercial' },
    ],
    ventures: [{ key: 'CC', name: 'Collaborate County', shortName: 'Collaborate' }],
    annotations: [{ id: 'cc', label: 'Collaborate County', sublabel: '296 plots', kind: 'venture', venture: 'CC' }, ...COLLABORATE_ROAD_LABELS],
  },
]
