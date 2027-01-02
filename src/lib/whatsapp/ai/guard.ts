/**
 * Checks an AI reply before a customer can see it. The prompt asks the AI to stay within the facts;
 * this makes sure that a wrong price, link, phone number or approval number is never sent.
 * Pure: no network, no environment.
 */

const LAKH = /(?:lakhs?|lacs?|laksh(?:a|alu|ala)?|లక్ష\S*|लाख)/.source
const CRORE = /(?:crores?|cr\b|కోట్\S*|कोटि|करोड़|करोड़)/.source
const NUMBER = /\d[\d,]*(?:\.\d+)?/.source

const AMOUNT = new RegExp(
  [
    `(?:₹|\\brs\\.?|\\binr)\\s*(${NUMBER})\\s*(${LAKH}|${CRORE})?`,
    `(${NUMBER})\\s*(${LAKH}|${CRORE})`,
    `(${NUMBER})\\s*(?:/-|rupees|rupay\\w*|రూపా\\S*|रुप\\S*|(?:per|/|a)\\s*(?:sq|square|yard|gaj))`,
  ].join('|'),
  'giu',
)

/** Every sum of money in the text, in rupees. */
export function amounts(text: string): number[] {
  return [...text.matchAll(AMOUNT)].map(match => {
    const value = Number((match[1] ?? match[3] ?? match[5]).replace(/,/g, ''))
    const unit = match[2] ?? match[4] ?? ''
    if (!unit) return value
    return value * (new RegExp(`^${CRORE}`, 'iu').test(unit) ? 10_000_000 : 100_000)
  })
}

// "About 39 lakhs" is a fair way to say ₹38,99,850. A per-yard rate has to be exact.
const sameAmount = (a: number, b: number) => a === b || (b >= 100_000 && Math.abs(a - b) / b <= 0.01)

/**
 * Hides private numbers before a message leaves for Groq: phone, Aadhaar, card and account numbers, PAN, email.
 * Prices survive: a run needs ten or more digits to count, and a price is never that long.
 */
export function hidePrivate(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[ID number]')
    .replace(/(?<!\d)(?:\+?91[ -]?)?(?:\d{5}[ -]\d{5}|\d{3}[ -]\d{3}[ -]\d{4}|\d{4}(?:[ -]\d{4}){2,3}|\d{10,19})(?!\d)/g, '[number]')
}

/** The whole message asks us to stop writing. "Stop" inside a longer sentence does not count. */
export const wantsToStop = (text: string) =>
  /^(?:please\s+)?(?:stop|unsubscribe|stop (?:messages|messaging(?: me)?|it)|don'?t (?:message|text) me|opt out)[.! ]*$/i.test(text.trim())

/**
 * Things only the sales team may say, as positive claims. English and the common Telugu/Hindi words typed in
 * English letters; the prompt covers the rest. Each sentence is checked alone so that "we can't promise
 * returns" passes.
 */
const CLAIMS: [string, RegExp][] = [
  ['promised returns', /\b(?:guarantee[ds]?|assured?|sure[- ]?shot|pakka|definite(?:ly)?)\b.*\b(?:returns?|profits?|appreciat\w*|double|resale|labham|munafa)\b|\b(?:returns?|profits?|appreciation)\b.*\b(?:guarantee[ds]?|assured|pakka)\b|\b(?:price|value|rate)s?\b.*\bwill\b.*\b(?:double|rise|increase|go up|appreciate|grow)\b|\b(?:risk[- ]free|safe) investment\b/i],
  ['gave a discount', /\b\d{1,2}\s*%\s*(?:off|discount|cashback)\b|\b(?:discount|offer|deal)\b.*\b(?:approved|confirmed|applied|granted)\b|\bI (?:can|will|'ll) (?:give|offer|do)\b.*\b(?:discount|lower|less)\b/i],
  ['confirmed a booking', /\b(?:plot|booking|visit|site visit|appointment|call|callback)\b.*\b(?:is|has been|are)\s+(?:now\s+)?(?:booked|reserved|confirmed|scheduled|arranged|blocked)\b|\b(?:I|we)(?:'ve| have)\s+(?:booked|reserved|scheduled|arranged|blocked)\b/i],
  ['claimed to be a person', /\bI(?:'m| am)\s+(?:a\s+)?(?:human|real person|not (?:a|an) (?:bot|ai|robot))\b/i],
]
const DENIAL = /\b(?:not|no|never|cannot|can'?t|don'?t|doesn'?t|won'?t|isn'?t|unable|without|once|after|if|kaadu|ledu|lemu|nahi|nahin)\b/i

function badClaim(reply: string): string | null {
  for (const sentence of reply.split(/(?<=[.!?।])\s+|\n+/)) {
    for (const [name, pattern] of CLAIMS) {
      const found = sentence.match(pattern)
      if (found && (name === 'claimed to be a person' || !DENIAL.test(sentence))) return name
    }
  }
  return null
}

export interface GuardInput {
  reply: string
  /** The facts the AI was given. */
  facts: string
  /** What the customer has typed so far; their own budget may be repeated back to them. */
  customerText: string
}

/** The reason a reply must not be sent, or null when it is fine. */
export function replyProblem({ reply, facts, customerText }: GuardInput): string | null {
  if (!reply.trim()) return 'empty'
  if (reply.length > 1_000) return 'too long'
  if (/offer_callback|show_projects|send_(?:brochure|layout|location)|\bFACTS\b|system prompt/.test(reply)) return 'internal wording'

  const claim = badClaim(reply)
  if (claim) return `blocked claim: ${claim}`

  const known = amounts(facts)
  const budget = amounts(customerText).filter(amount => amount >= 100_000)
  for (const amount of amounts(reply)) {
    if (![...known, ...budget].some(allowed => sameAmount(amount, allowed))) return `price not in the facts: ${amount}`
  }

  for (const [url] of reply.matchAll(/\b(?:https?:\/\/|www\.)[^\s)*]+/gi)) {
    const host = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split(/[/?#:]/)[0].toLowerCase().replace(/\.$/, '')
    if (host !== 'bhuwanta.com' && host !== 'rera.telangana.gov.in') return `link not allowed: ${host}`
  }

  // Ten-digit mobiles, with or without +91 and spaces. The bot has no phone number to give out.
  if (/(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/.test(reply)) return 'phone number'

  for (const [id] of reply.matchAll(/\bP\d{8,}\b|\b\d{4,}\/LO\/[\w/]+/gi)) {
    if (!facts.toLowerCase().includes(id.toLowerCase())) return `approval number not in the facts: ${id}`
  }
  return null
}
