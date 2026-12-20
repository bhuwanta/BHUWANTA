import { personalize, type OutreachLead } from './outreach'

/**
 * Message templates (Modules → Message Templates). Pure helpers shared by client and server.
 *
 * Staff write friendly text with {name}, {full_name} and {project}. Meta needs numbered
 * variables ({{1}}, {{2}}…) plus example values, so this file converts between the two,
 * validates against Meta's rules before submitting, and builds the payloads for both
 * creating a template and sending it.
 */

export type TemplateCategory = 'MARKETING' | 'UTILITY'
export type TemplateStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAUSED' | 'DISABLED' | 'IN_APPEAL' | 'LIMIT_EXCEEDED'
export type HeaderType = 'NONE' | 'TEXT' | 'IMAGE' | 'VIDEO' | 'DOCUMENT'
export type TemplateChannel = 'whatsapp' | 'email' | 'sms'

export interface TemplateButton {
  type: 'QUICK_REPLY' | 'URL' | 'PHONE_NUMBER'
  text: string
  url?: string
  phone_number?: string
}

export interface TemplateSpec {
  name: string
  category: TemplateCategory
  language: string
  body: string
  header_type: HeaderType
  header_text?: string | null
  header_media_url?: string | null
  header_media_handle?: string | null
  footer?: string | null
  buttons: TemplateButton[]
}

export const TEMPLATE_VARIABLES = [
  { token: 'name', label: 'First name', sample: 'Ravi' },
  { token: 'full_name', label: 'Full name', sample: 'Ravi Kumar' },
  { token: 'project', label: 'Project', sample: 'Vaibhav County' },
] as const

export const TEMPLATE_LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'te', label: 'Telugu' },
  { code: 'hi', label: 'Hindi' },
  { code: 'en_US', label: 'English (US)' },
] as const

export const MEDIA_RULES: Record<'IMAGE' | 'VIDEO' | 'DOCUMENT', { accept: string; mimes: string[]; label: string }> = {
  IMAGE: { accept: 'image/jpeg,image/png', mimes: ['image/jpeg', 'image/png'], label: 'JPG or PNG image' },
  VIDEO: { accept: 'video/mp4', mimes: ['video/mp4'], label: 'MP4 video' },
  DOCUMENT: { accept: 'application/pdf', mimes: ['application/pdf'], label: 'PDF document' },
}
/** Sample uploads go through a serverless route (4.5 MB request cap), so keep samples small. */
export const MEDIA_MAX_BYTES = 4 * 1024 * 1024

const TOKEN_RE = /\{(name|full_name|project)\}/gi

/** "Site Visit Reminder!" → "site_visit_reminder". Meta names are lowercase letters, digits and underscores, and can never be changed. */
export function slugifyTemplateName(input: string): string {
  return String(input || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100)
}

/** Variables used in the text, in order of appearance (one entry per occurrence). */
export function extractTokens(text: string): string[] {
  return Array.from(String(text || '').matchAll(TOKEN_RE)).map((m) => m[1].toLowerCase())
}

/** {name} → {{1}}, {project} → {{2}} … one number per occurrence. */
export function toMetaText(text: string): { text: string; tokens: string[] } {
  const tokens: string[] = []
  const out = String(text || '').replace(TOKEN_RE, (_, t: string) => { tokens.push(t.toLowerCase()); return `{{${tokens.length}}}` })
  return { text: out, tokens }
}

const sampleFor = (token: string) => TEMPLATE_VARIABLES.find((v) => v.token === token)?.sample || 'Sample'

/** Meta rejects bodies that start or end with a variable, or have no text around it. Returns an error message or null. */
export function validateTemplate(spec: TemplateSpec): string | null {
  if (!/^[a-z0-9_]{1,100}$/.test(spec.name)) return 'The name can only have lowercase letters, numbers and underscores.'
  if (!['MARKETING', 'UTILITY'].includes(spec.category)) return 'Pick a category.'
  const body = String(spec.body || '').trim()
  if (!body) return 'Write the message body.'
  if (body.length > 1024) return 'The body can be at most 1024 characters.'
  if (/\{\{|\}\}/.test(body)) return 'Use {name}, {full_name} or {project} for personal details, not {{ }}.'
  if (/^\{(name|full_name|project)\}/i.test(body) || /\{(name|full_name|project)\}[\s.!?,:;]*$/i.test(body)) return 'WhatsApp does not allow the body to start or end with a {variable}. Add a few words before or after it.'
  if (/\n{3,}/.test(body)) return 'Use at most one blank line in a row.'
  if (spec.header_type === 'TEXT') {
    const h = String(spec.header_text || '').trim()
    if (!h) return 'Write the header text, or choose no header.'
    if (h.length > 60) return 'The header can be at most 60 characters.'
    if (extractTokens(h).length || /\{\{/.test(h)) return 'The header cannot have {variables}.'
  }
  if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(spec.header_type) && !spec.header_media_url) return 'Upload a sample file for the header.'
  const footer = String(spec.footer || '').trim()
  if (footer.length > 60) return 'The footer can be at most 60 characters.'
  if (footer && (extractTokens(footer).length || /\{\{/.test(footer))) return 'The footer cannot have {variables}.'
  if (spec.buttons.length > 3) return 'Use at most 3 buttons.'
  if (spec.buttons.filter((b) => b.type === 'URL').length > 2) return 'Use at most 2 link buttons.'
  if (spec.buttons.filter((b) => b.type === 'PHONE_NUMBER').length > 1) return 'Use at most 1 call button.'
  for (const b of spec.buttons) {
    const t = String(b.text || '').trim()
    if (!t) return 'Every button needs a label.'
    if (t.length > 25) return 'A button label can be at most 25 characters.'
    if (b.type === 'URL' && !/^https:\/\/[^\s{}]+$/i.test(String(b.url || ''))) return 'A link button needs a full https:// link.'
    if (b.type === 'PHONE_NUMBER' && !/^\+?\d{8,15}$/.test(String(b.phone_number || '').replace(/[\s-]/g, ''))) return 'A call button needs a phone number with country code.'
  }
  return null
}

/** `components` array for Meta's create / edit call. */
export function buildMetaComponents(spec: TemplateSpec): any[] {
  const components: any[] = []
  if (spec.header_type === 'TEXT') components.push({ type: 'HEADER', format: 'TEXT', text: String(spec.header_text || '').trim() })
  else if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(spec.header_type)) components.push({ type: 'HEADER', format: spec.header_type, example: { header_handle: [spec.header_media_handle] } })
  const { text, tokens } = toMetaText(spec.body.trim())
  const bodyC: any = { type: 'BODY', text }
  if (tokens.length) bodyC.example = { body_text: [tokens.map(sampleFor)] }
  components.push(bodyC)
  const footer = String(spec.footer || '').trim()
  if (footer) components.push({ type: 'FOOTER', text: footer })
  if (spec.buttons.length) {
    components.push({
      type: 'BUTTONS',
      buttons: spec.buttons.map((b) => b.type === 'URL' ? { type: 'URL', text: b.text.trim(), url: b.url }
        : b.type === 'PHONE_NUMBER' ? { type: 'PHONE_NUMBER', text: b.text.trim(), phone_number: String(b.phone_number).replace(/[\s-]/g, '') }
        : { type: 'QUICK_REPLY', text: b.text.trim() }),
    })
  }
  return components
}

/** `components` array for sending one approved template to one lead. */
export function buildSendComponents(spec: Pick<TemplateSpec, 'body' | 'header_type' | 'header_media_url'>, lead: Pick<OutreachLead, 'name' | 'project'>): any[] {
  const components: any[] = []
  const kind = String(spec.header_type || '').toLowerCase()
  if (['image', 'video', 'document'].includes(kind) && spec.header_media_url) {
    components.push({ type: 'header', parameters: [{ type: kind, [kind]: { link: spec.header_media_url } }] })
  }
  const tokens = extractTokens(spec.body)
  if (tokens.length) components.push({ type: 'body', parameters: tokens.map((t) => ({ type: 'text', text: personalize(`{${t}}`, lead).slice(0, 200) })) })
  return components
}

/** Plain text of the body for one lead (WhatsApp preview, activity log, email/SMS reuse). */
export function renderBody(body: string, lead: Pick<OutreachLead, 'name' | 'project'>): string {
  return personalize(body, lead)
}

/** Turns a template read back from Meta into editable fields. Variables are kept as {{1}} because Meta does not store what they mean. */
export function parseMetaComponents(components: any[]): Pick<TemplateSpec, 'body' | 'header_type' | 'header_text' | 'footer' | 'buttons'> & { hasNumberedVariables: boolean } {
  const list = Array.isArray(components) ? components : []
  const header = list.find((c) => c?.type === 'HEADER')
  const body = list.find((c) => c?.type === 'BODY')
  const footer = list.find((c) => c?.type === 'FOOTER')
  const buttons = list.find((c) => c?.type === 'BUTTONS')?.buttons || []
  const headerType: HeaderType = header ? (['TEXT', 'IMAGE', 'VIDEO', 'DOCUMENT'].includes(header.format) ? header.format : 'NONE') : 'NONE'
  const bodyText = String(body?.text || '')
  return {
    body: bodyText,
    header_type: headerType,
    header_text: headerType === 'TEXT' ? String(header?.text || '') : null,
    footer: footer?.text ? String(footer.text) : null,
    buttons: buttons.filter((b: any) => ['QUICK_REPLY', 'URL', 'PHONE_NUMBER'].includes(b?.type)).map((b: any) => ({ type: b.type, text: String(b.text || ''), url: b.url, phone_number: b.phone_number })),
    hasNumberedVariables: /\{\{\d+\}\}/.test(bodyText),
  }
}

export const STATUS_META: Record<string, { label: string; cls: string; hint: string }> = {
  DRAFT: { label: 'Draft', cls: 'bg-slate-100 text-slate-700', hint: 'Not sent to WhatsApp yet.' },
  PENDING: { label: 'Pending', cls: 'bg-amber-50 text-amber-800', hint: 'WhatsApp is reviewing it. Usually minutes, up to 24 hours.' },
  IN_APPEAL: { label: 'In appeal', cls: 'bg-amber-50 text-amber-800', hint: 'WhatsApp is re-reviewing it.' },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700', hint: 'Ready to send.' },
  REJECTED: { label: 'Rejected', cls: 'bg-red-50 text-red-700', hint: 'WhatsApp refused it. Edit and submit again.' },
  PAUSED: { label: 'Paused', cls: 'bg-orange-50 text-orange-800', hint: 'WhatsApp paused it because of low quality. It cannot be sent now.' },
  DISABLED: { label: 'Disabled', cls: 'bg-red-50 text-red-700', hint: 'WhatsApp disabled it permanently.' },
  LIMIT_EXCEEDED: { label: 'Limit reached', cls: 'bg-red-50 text-red-700', hint: 'Your WhatsApp number hit its template limit.' },
}

/** "3h 12m" / "5m" / "40s" for a pending timer. */
export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ${m % 60}m`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

/**
 * Templates the CRM's own code sends with its own variables. Editing them here would break those
 * features, so they stay read-only in Modules → Message Templates.
 */
export const SYSTEM_TEMPLATES: Record<string, string> = {
  crm_bulk_message: 'Bulk Sender “write my own message” (bot mode)',
  crm_leads_report: 'WhatsApp leads report',
  payment_invoice: 'Payment receipts',
}

/** Distinct {{n}} numbers in a Meta body, in ascending order. */
export function numberedVariables(text: string): number[] {
  return Array.from(new Set(Array.from(String(text || '').matchAll(/\{\{(\d+)\}\}/g)).map((m) => Number(m[1])))).sort((a, b) => a - b)
}

/** {{1}} → {name} etc. using the staff member's choice for each number. Unmapped numbers are left as they are. */
export function applyVariableMapping(text: string, map: Record<number, string>): string {
  return String(text || '').replace(/\{\{(\d+)\}\}/g, (all, n: string) => (map[Number(n)] ? `{${map[Number(n)]}}` : all))
}
