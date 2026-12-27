/**
 * Turns the evidence saved for an incoming WhatsApp message (see evidence.ts) into what staff read in the CRM.
 * Pure: safe on client and server.
 */

export interface IncomingMedia { mediaId: string; type: string; mime: string }
export interface IncomingView {
  /** 'notice' = WhatsApp itself reported something; the customer typed nothing. */
  kind: 'message' | 'notice'
  text: string
  media: IncomingMedia | null
}

const NO_TEXT = '(no text content)'

// Lines evidence.ts writes after the message. Only a trailing run of these is evidence;
// the same words typed by a customer earlier in the message stay part of the message.
const TRAILING = [
  'Media ID: ', 'MIME: ', 'Selection: ', 'Button payload: ', 'Ad headline: ',
  'WhatsApp referral source type: ', 'WhatsApp referral source ID: ', 'Click-to-WhatsApp ID: ',
  'System type: ', 'System notice: ', 'New number: ',
  'Unsupported type: ', 'Unsupported code: ', 'Unsupported reason: ',
  'Acquisition source and buying interest require verification.',
]

function parse(details: string) {
  const lines = details.split('\n')
  const start = lines.findIndex((l) => l.startsWith('Message: '))
  let end = lines.length
  if (start >= 0) while (end > start + 1 && TRAILING.some((key) => lines[end - 1].startsWith(key))) end--
  const evidence = start >= 0 ? [...lines.slice(0, start), ...lines.slice(end)] : lines
  const field = (key: string) => evidence.find((l) => l.startsWith(key))?.slice(key.length).trim() || ''
  let message = start >= 0 ? lines.slice(start, end).join('\n').slice('Message: '.length).trim() : ''
  if (message.length > 1 && message.startsWith('"') && message.endsWith('"')) message = message.slice(1, -1)
  return { hasMessage: start >= 0, message: message === NO_TEXT ? '' : message, field, type: field('Type: ').toLowerCase() }
}

const UNSUPPORTED_KIND: Record<string, string> = {
  poll_creation: 'Sent a poll', poll_update: 'Voted in a poll', edit: 'Edited a message', reaction: 'Reacted to a message',
  pin: 'Pinned a message', keep_in_chat: 'Kept a message', group_invite: 'Sent a group invite', gif: 'Sent a GIF',
  image: 'Sent a photo', location: 'Sent a location', order: 'Sent an order', product: 'Sent a product', link_preview: 'Sent a link',
}

function unsupportedText(kind: string, code: string, reason: string): string {
  if (code === '131060') return 'First message hidden by WhatsApp (common with ad clicks)'
  if (UNSUPPORTED_KIND[kind]) return `${UNSUPPORTED_KIND[kind]}. WhatsApp does not share its content`
  if (code || kind) return `WhatsApp did not share this message${reason ? ` (${reason})` : ''}`
  // Saved before the reason was recorded.
  return 'WhatsApp did not share this message (often an ad click)'
}

function noticeText(notice: string, kind: string, newNumber: string): string {
  if (notice) return newNumber && !notice.includes(newNumber) ? `${notice} (new number: +${newNumber})` : notice
  if (kind === 'user_changed_number') return `Customer changed their WhatsApp number${newNumber ? ` to +${newNumber}` : ''}`
  if (kind === 'user_changed_user_id') return 'Customer’s WhatsApp account ID changed'
  return 'number or account change (customer did not type anything)'
}

export function readIncoming(details: string | null | undefined): IncomingView {
  if (!details) return { kind: 'message', text: NO_TEXT, media: null }
  const { hasMessage, message, field, type } = parse(details)

  if (type === 'system') {
    return { kind: 'notice', text: `WhatsApp notice: ${noticeText(field('System notice: '), field('System type: '), field('New number: '))}`, media: null }
  }

  const mediaId = field('Media ID: ')
  const media = mediaId ? { mediaId, type, mime: field('MIME: ').toLowerCase() } : null
  const view = (text: string): IncomingView => ({ kind: 'message', text, media })

  const fromAd = !!field('WhatsApp referral source type: ') || !!field('Click-to-WhatsApp ID: ')
  if (type === 'unsupported') {
    const kind = field('Unsupported type: '), code = field('Unsupported code: ')
    // An ad headline saved as the message is real content; the old guessed label is not.
    if (message && !message.startsWith('Chat Initiated (')) return view(message)
    if (fromAd && !kind && !code) return view('Ad Interaction (Click-to-WhatsApp)')
    return view(unsupportedText(kind, code, field('Unsupported reason: ')))
  }

  if (message) return view(message)
  // Older records kept only the id of the menu option.
  const selection = field('Selection: ').replace(/^(area_|proj_|action_)/, '').replace(/_/g, ' ')
  if (selection) return view(`Selected: ${selection}`)
  if (fromAd) return view('Ad Interaction (Click-to-WhatsApp)')
  if (type && type !== 'text') return view(`[${type.charAt(0).toUpperCase()}${type.slice(1)} message]`)
  return view(hasMessage ? NO_TEXT : details.trim() || NO_TEXT)
}
