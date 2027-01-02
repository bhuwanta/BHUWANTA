/**
 * Checks an AI reply before a customer can see it. The prompt asks the AI to stay within the facts;
 * this makes sure that a price, wrong link, phone number or approval number is never sent.
 * Pure: no network, no environment.
 */

// Any sum of money: "₹25,999", "Rs 20000", "39 lakhs", "26k", "20000 per yard", and the Telugu and Hindi words.
const MONEY = new RegExp([
  '(?:₹|\\brs\\.?|\\binr)\\s*\\d',
  '\\d\\s*(?:/-|(?:k|cr|lacs?|lakhs?|laksh\\w*|crores?|koti|kotlu|thousand|velu|veyyi|hazaa?r|rupees?|rupay\\w*)\\b|లక్ష|కోట్|కోటి|వేల|వేయి|రూపా|लाख|करोड़|करोड़|हज़ार|हजार|रुप)',
  '\\d\\s*(?:per|/|a)\\s*(?:sq|square|yard|yd|gaj)',
].join('|'), 'iu')
export const mentionsMoney = (text: string) => MONEY.test(text)

/** The customer is asking about price or naming a sum, in the usual English, Telugu and Hindi words. */
export const asksPrice = (text: string) => mentionsMoney(text)
  || /\b(?:price|prices|pricing|cost|costs|rate|rates|budget|discount|emi|dhara|keemat|kimat|daam|how much|ent?h?a\s+(?:avu?th?undh?i|padu?th?undh?i|cost|rate)|kitn[aei]\s+(?:ka|ki|ke|hoga|hogi|padega|lagega))\b|ధర|రేట|ఖరీదు|ఎంత అవు|ఎంత పడు|బడ్జెట్|कीमत|क़ीमत|दाम|रेट|बजट|कितने का|कितने की/iu.test(text)

/**
 * Hides private numbers before a message leaves for an AI service: phone, Aadhaar, card and account numbers, PAN, email.
 * Plot sizes and budgets survive: a run needs ten or more digits to count.
 */
export function hidePrivate(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/gi, '[ID number]')
    .replace(/(?<!\d)(?:\+?91[ -]?)?(?:\d{5}[ -]\d{5}|\d{3}[ -]\d{3}[ -]\d{4}|\d{4}(?:[ -]\d{4}){2,3}|\d{10,19})(?!\d)/g, '[number]')
}

/** The whole message asks us to stop writing. "Stop" inside a longer sentence does not count. */
export const wantsToStop = (text: string) =>
  /^(?:please\s+)?(?:stop|unsubscribe|stop (?:promotions?|marketing|messages|messaging(?: me)?|it)|don'?t (?:message|text) me|opt out)[.! ]*$/i.test(text.trim())

/**
 * Things only the sales team may say, as positive claims. English and the common Telugu/Hindi words typed in
 * English letters; the prompt covers the rest. Each sentence is checked alone so that "we can't promise
 * returns" passes.
 */
const CLAIMS: [string, RegExp][] = [
  ['promised returns', /\b(?:guarantee[ds]?|assured?|sure[- ]?shot|pakka|definite(?:ly)?)\b.*\b(?:returns?|profits?|appreciat\w*|double|resale|labham|munafa)\b|\b(?:returns?|profits?|appreciation)\b.*\b(?:guarantee[ds]?|assured|pakka)\b|\b(?:price|value|rate)s?\b.*\bwill\b.*\b(?:double|rise|increase|go up|appreciate|grow)\b|\b(?:risk[- ]free|safe) investment\b/i],
  ['gave a discount', /\b\d{1,2}\s*%\s*(?:off|discount|cashback)\b|\b(?:discount|offer|deal)\b.*\b(?:approved|confirmed|applied|granted)\b|\bI (?:can|will|'ll) (?:give|offer|do)\b.*\b(?:discount|lower|less)\b/i],
  ['confirmed a booking', /\b(?:plot|booking|visit|site visit|appointment|call|callback)\b.*\b(?:is|has been|are)\s+(?:now\s+)?(?:booked|reserved|confirmed|scheduled|arranged|blocked)\b|\b(?:I|we)(?:'ve| have)\s+(?:booked|reserved|scheduled|arranged|blocked)\b|\b(?:I|we)(?:'ll|’ll| will)\s+(?:book|reserve|schedule|arrange|block)\b/i],
  ['claimed a plot is available', /(?<!\bto )(?<![-–]\s?)\b\d{2,4}\s*(?:sq|square|yards?|yds?|gaj)\b.*\b(?:is|are)\s+available\b/i],
  ['claimed to be a person', /\bI(?:'m| am)\s+(?:a\s+)?(?:human|real person|not (?:a|an) (?:bot|ai|robot))\b/i],
]
const DENIAL = /\b(?:not|no|never|cannot|can'?t|don'?t|doesn'?t|won'?t|isn'?t|unable|without|once|after|if|whether|kaadu|ledu|lemu|nahi|nahin)\b/i

function badClaim(reply: string): string | null {
  for (const sentence of reply.split(/(?<=[.!?।])\s+|\n+/)) {
    for (const [name, pattern] of CLAIMS) {
      const found = sentence.match(pattern)
      if (found && (name === 'claimed to be a person' || !DENIAL.test(sentence))) return name
    }
  }
  return null
}

/**
 * The reply says that we will call or contact them. Sales is only told when the customer taps the button, so this is
 * true only next to it. English, and Telugu and Hindi in both scripts.
 */
const CALL_PROMISE = new RegExp([
  "\\b(?:will|'ll|’ll)\\s+(?:call|phone|ring|contact|reach|get back|get in touch)",
  '\\b(?:call|phone|contact|sampradi\\w*)\\s+(?:back\\s+)?(?:ch[ei]e?s?th?a+(?:ru|mu|m|nu|ra)?)\\b',
  '\\b(?:call|phone|contact|sampark)\\s+(?:back\\s+)?kar(?:e?n?ge|e?gi|e?ga|enge|engi|unga|ungi)\\b',
  '(?:కాల్|ఫోన్|కాంటాక్ట్)(?:\\s*బ్యాక్)?\\s*చేస్తా|సంప్రదిస్తా',
  '(?:कॉल|फ़ोन|फोन|संपर्क|सम्पर्क)(?:\\s*बैक)?\\s*कर(?:ें|े)?ग',
].join('|'), 'iu')
export const promisesCall = (text: string) => CALL_PROMISE.test(text)

/** Takes out the sentences that promise a call, for replies that cannot carry the button (a file or the list follows). */
export const dropCallPromise = (reply: string) => reply.split('\n')
  .map(line => line.split(/(?<=[.!?।])\s+/).filter(sentence => !promisesCall(sentence)).join(' '))
  .join('\n').replace(/\n{3,}/g, '\n\n').trim()

/** The reply is in another script than the customer's: English for a Telugu message, or Telugu letters for "ekkada undi". */
export function wrongScript(message: string, earlier: string, reply: string): boolean {
  if (/\b(?:telugu|hindi|english)\b|తెలుగు|हिंदी|हिन्दी/i.test(`${message} ${earlier}`)) return false // they may have asked for a language
  return [/\p{Script=Telugu}/u, /\p{Script=Devanagari}/u].some(script =>
    script.test(message) ? !script.test(reply) : script.test(reply) && !script.test(earlier))
}

/**
 * Approvals and loans belong to a project. "Our projects are RERA approved" or "every project" without a name would
 * cover ones that may not be, so it is not sent. Questions and "some of our projects" are fine.
 */
function approvesEverything(reply: string, facts: string): boolean {
  const names = [...facts.matchAll(/^## (.+)$/gm)].map(([, name]) => name.toLowerCase())
  return reply.split(/(?<=[.!?।])\s+|\n+/).some(sentence =>
    /\b(?:rera|hmda|dtcp|loans?)\b|రెరా|లోన్|रेरा|लोन/iu.test(sentence)
    && /\bprojects\b|\b(?:all|every|each|prati|anni|sabhi|saare|har)\b.*\bproject|(?:అన్ని|ప్రతి).*ప్రాజెక్ట|ప్రాజెక్ట\S*లు|(?:सभी|सारे|हर).*प्रोजेक्ट/iu.test(sentence)
    && !/\?\s*$|\b(?:some|konni|kuch)\b|కొన్ని|कुछ/iu.test(sentence) && !DENIAL.test(sentence)
    && !names.some(name => sentence.toLowerCase().includes(name)))
}

export interface GuardInput {
  reply: string
  /** The facts the AI was given. */
  facts: string
}

/** The reason a reply must not be sent, or null when it is fine. */
export function replyProblem({ reply, facts }: GuardInput): string | null {
  if (!reply.trim()) return 'empty'
  // WhatsApp allows 1,024 characters above a button, and the website link and policy line may be added.
  if (reply.length > 850) return 'too long'
  if (/offer_callback|show_projects|send_(?:brochure|layout|location)|\bFACTS\b|system prompt/.test(reply)) return 'internal wording'

  // The bot has no idea whether we are hiring, in either direction.
  if (/\b(?:we|there|bhuwanta|currently)\b[^.!?\n]*\b(?:have|has|are|is|aren't|isn't|no)\b[^.!?\n]*\b(?:openings?|vacanc(?:y|ies)|hiring)\b/i.test(reply)) return 'talked about vacancies'
  const claim = badClaim(reply)
  if (claim) return `blocked claim: ${claim}`
  if (approvesEverything(reply, facts)) return 'approval or loan claim without a project name'

  if (mentionsMoney(reply)) return 'mentions a price'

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
