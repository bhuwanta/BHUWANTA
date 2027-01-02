// A lead's source is text such as "Website - /projects/arudra - Book Your Visit". The list in Modules → Lead Sources
// says which words belong to which source. One lead can belong to two: a website visitor who later wrote on WhatsApp is in both.

export interface SourceRule { key: string; name: string; match_terms?: string[] }
interface LeadSourceInfo { source_page?: string | null; whatsapp_at?: string | null; form_id?: string | null }

/** Same rule as the database filter in crm/leads/actions.ts (sourceParts). */
export function leadMatchesSource(lead: LeadSourceInfo, source: SourceRule): boolean {
  const text = (lead.source_page || '').toLowerCase()
  if ((source.match_terms || [source.key]).some((t) => t.trim() && text.includes(t.trim().toLowerCase()))) return true
  // Someone who first came from elsewhere and later wrote on WhatsApp belongs there too
  if (source.key === 'whatsapp') return !!lead.whatsapp_at
  return source.key === 'unassigned' && (!text || text === 'contact')
}

/** The form or page a lead came from inside its source: "form:<Meta form id>", "text:<start of the source text>", or null when nothing is known. */
export function leadOrigin(lead: LeadSourceInfo, sourceName: string): string | null {
  const text = (lead.source_page || '').trim()
  if (!text) return null
  if (/^meta\b|^meta_/i.test(text)) {
    const form = /\((\d{6,})\)/.exec(text)?.[1] || lead.form_id
    if (form) return `form:${form}`
    if (/^meta_[a-z]+_/i.test(text)) return 'meta-unknown'
  }
  // What follows is the campaign and ad. When the first part is only the source's own name, the next part is kept too.
  const parts = text.split(' | ')
  return `text:${parts.slice(0, parts[1] && parts[0].trim().toLowerCase() === sourceName.toLowerCase() ? 2 : 1).join(' | ')}`
}

/** "Website - /projects/arudra - Book Your Visit" → "Arudra - Book Your Visit". Short, so the lead count after it stays visible in the list. */
export function originLabel(origin: string): string {
  if (origin === 'meta-unknown') return 'Form not known'
  return origin.replace(/^(text|form):/, '').replace(/^website( - | )(?=\S)/i, ' ').replace(/\s\/(\S*)/g, (_, path: string) => {
    const last = path.split('/').filter(Boolean).pop()
    return ` ${last ? last.replace(/-/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()) : 'Home page'}`
  }).trim()
}

/** Text inside a database filter: quotes keep commas and brackets from ending it early. */
const quoted = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
const literal = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`)

/** The database filter for one origin, as an "or" list. Null = not an origin we made. */
export function originFilter(origin: string): string | null {
  if (origin === 'meta-unknown') return 'and(source_page.ilike.meta\\_%,form_id.is.null)'
  const form = /^form:(\d{1,30})$/.exec(origin)?.[1]
  if (form) return `and(source_page.ilike.meta%,form_id.eq.${form}),source_page.ilike.${quoted(`%(${form})%`)}`
  if (!origin.startsWith('text:') || origin.length > 400) return null
  const text = origin.slice(5)
  return `source_page.eq.${quoted(text)},source_page.ilike.${quoted(`${literal(text)} | %`)}`
}

/** A lead's source in two short lines for the list: "Website" + "Arudra · Book Your Visit". The full text goes in the tooltip. */
export function sourceLines(source?: string | null): { title: string; detail: string; isMeta: boolean } {
  const text = (source || '').trim()
  if (!text) return { title: 'Unassigned', detail: '', isMeta: false }
  const [first, ...rest] = text.split(' | ').map((p) => p.trim())
  if (/^meta:/i.test(first)) {
    const named = (label: string) => rest.find((p) => p.toLowerCase().startsWith(label))?.slice(label.length).trim()
    return { title: first.slice(5).replace(/\s*\(\d{6,}\)$/, '').trim() || 'Meta form', detail: named('ad:') || named('campaign:') || '', isMeta: true }
  }
  if (/^meta_/i.test(text)) return { title: 'Meta', detail: 'Form not known', isMeta: true }
  const words = [first, ...rest].flatMap((p) => p.split(' - ')).map((w) => w.trim()).filter(Boolean).map((w) => (w.startsWith('/') ? originLabel(` ${w}`) : w))
  return { title: words[0], detail: words.slice(1).join(' · '), isMeta: false }
}
