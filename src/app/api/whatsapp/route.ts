import { verifyWhatsAppSignature, incomingEvidence } from '@/lib/whatsapp/evidence'
import { NextResponse } from 'next/server'
import { applyTemplateWebhookChange } from '@/lib/whatsapp-templates'
import { getSession, setSession, clearSession, type WhatsAppSession } from '@/lib/whatsapp/state'
import { upsertWhatsAppLead, logLeadActivity, recordIncomingWhatsApp, recordProjectChoice, recordShabadInterest, recordWhatsAppNotice, getLeadContext } from '@/lib/whatsapp/crm'
import { applyReportStatuses } from '@/lib/whatsapp/report-log'
import { getActiveProjects, getProjectDetails, type BotProject } from '@/lib/whatsapp/sanity'
import { displayProjectName, displayProjectPlace } from '@/lib/project-links'
import { COLLABORATE_COMMON_SIZES, COLLABORATE_COUNTY as county } from '@/data/collaborateCounty'
import { isProjectHidden } from '@/lib/project-visibility'
import { sendContactNotification } from '@/lib/resend'
import { parseShabadPlot, shabadWhatsAppMessage } from '@/lib/shabad-plot'
import { getSmartBotEnabled } from '@/lib/whatsapp/ai/switch'
import { CALL_ME_ID, runSmartBot } from '@/lib/whatsapp/ai/live'

// The smart bot may try two AI models before the menu bot takes over.
export const maxDuration = 60

const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'bhuwanta_verify_2026'
const ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN
const PHONE_NUMBER_ID = process.env.WHATSAPP_PHONE_NUMBER_ID

// Shown once, in the first message of a chat.
const POLICY_LINE = '\n\nBy chatting with us you agree to our privacy policy: https://bhuwanta.com/policies'

// Only the complete website and ad prefills imply a project choice. Never infer
// consent to a callback from a greeting, attribution tag or project keyword.
const shabadGreetings = [
  shabadWhatsAppMessage(null),
  "Hi Bhuwanta, I'm interested in investor pricing for Collaborate County plots in Shabad. Please share details.",
  'Hi Bhuwanta, please share available plot sizes, total prices and site visit timings for Collaborate County in Shabad.',
]
const isCounty = (name?: string) => name?.trim().toUpperCase() === county.sanityName
const isShabad = (area?: string | null) => area?.trim().toLowerCase() === county.locality.toLowerCase()

function shabadPrefill(text: string) {
  const greeting = text.replace(/\s+/g, ' ').replace(/ \[Bhuwanta website source: Google Ads\]$/, '')
  if (shabadGreetings.includes(greeting)) return { plot: undefined }
  const plot = parseShabadPlot(greeting.match(/ Selected plot: (\d{2,3})\.$/)?.[1] ?? null)
  if (plot && greeting === shabadWhatsAppMessage(plot)) return { plot }
}

// Prices are not shown on WhatsApp (Bhuwanta's decision, 2027-01-02): buyers contact the team for them.
// A plot number is an enquiry reference only and does not establish area or availability.
function shabadReply(plot?: string, size?: number) {
  const visitUrl = new URL('https://bhuwanta.com/shabad-open-plots?via=whatsapp#site-visit')
  if (plot) visitUrl.searchParams.set('plot', plot)
  else if (size) visitUrl.searchParams.set('size', String(size))
  return [
    `*${county.name}, ${county.locality}*`,
    `Plots from ${county.minSqYds} to ${county.maxSqYds} sq yd. Common sizes are ${COLLABORATE_COMMON_SIZES.map(({ sqYds }) => sqYds).join(', ').replace(/, (\d+)$/, ' and $1')} sq yd.`,
    '',
    `For price details${plot ? ` of Plot ${plot}` : size ? ` of a ${size} sq yd plot` : ''}, please contact our team. Tap Select Option below, then Request Callback.`,
    '',
    '*More details and site visit*',
    visitUrl.href,
    '',
    ...(!plot && !size ? ['Which size are you looking for? Reply 150, 167 or 200.', ''] : []),
    `TG RERA ${county.reraNumber}  ${county.reraPortalUrl}`,
    `HMDA ${county.hmdaLpNumber}`,
  ].join('\n')
}

async function activeCounty() {
  try {
    if (await isProjectHidden(county)) return
    const matches = (await getActiveProjects()).filter(project => isShabad(project.area) && isCounty(project.name))
    if (matches.length === 1) return { area: matches[0].area as string, project: matches[0] }
  } catch {
    console.error('Could not verify active Shabad project')
  }
}

/** "Sadashivpet, Mumbai Highway". The area is left out when the place already says it. */
function projectPlace({ location, area }: Pick<BotProject, 'location' | 'area'>) {
  const place = displayProjectPlace(location)
  const road = displayProjectPlace(area)
  return road && !place.toLowerCase().includes(road.toLowerCase()) ? [place, road].filter(Boolean).join(', ') : place
}

const buyerName = (profile: unknown) => (typeof profile === 'string'
  ? profile.replace(/[^\p{L}\p{M}\p{N} .'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
  : '') || 'WhatsApp User'

/** Tells sales about a callback request for any project other than Collaborate County. */
async function notifyCallback(phone: string, profile: unknown, projectName: string, area?: string, referredBy?: string, smartBot = false) {
  const project = displayProjectName(projectName) || undefined
  try {
    const sent = await sendContactNotification({
      name: buyerName(profile), phone: `+${phone}`, location: displayProjectPlace(area) || undefined, project,
      enquiryType: 'Callback requested', sourcePage: `WhatsApp | ${project ?? 'Smart bot'}`, referredBy,
      message: smartBot ? 'Buyer tapped "Yes, call me" in the WhatsApp chat.' : `Buyer tapped Request Callback in the ${project} WhatsApp menu.`,
    })
    if (!sent) console.error('Callback email was not accepted. Check CRM for the request.')
  } catch {
    console.error('Callback email failed. Check CRM for the request.')
  }
}

async function notifyShabadCallback(phone: string, profile: unknown, plot?: string, size?: number, referredBy?: string, smartBot = false) {
  const validPlot = parseShabadPlot(plot ?? null)
  const validSize = COLLABORATE_COMMON_SIZES.find(item => item.sqYds === size)
  const selected = validPlot ? ` Selected plot: ${validPlot}.` : validSize ? ` Preferred size: ${validSize.sqYds} sq yd.` : ''
  try {
    const sent = await sendContactNotification({
      name: buyerName(profile), phone: `+${phone}`, location: county.locality, project: county.name,
      enquiryType: 'Callback requested', sourcePage: 'WhatsApp | Shabad', referredBy,
      message: smartBot ? `Buyer tapped "Yes, call me" in the WhatsApp chat.${selected}` : `Buyer tapped Request Callback in the Collaborate County WhatsApp menu.${selected}`,
    })
    if (!sent) console.error('Shabad callback email was not accepted. Check CRM for the request.')
  } catch {
    console.error('Shabad callback email failed. Check CRM for the request.')
  }
}

// Send a basic text message
async function sendTextMessage(to: string, body: string) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) return;
  const res = await fetch(`https://graph.facebook.com/v18.0/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'text',
      text: { body }
    })
  })
  if (!res.ok) {
    console.error('Failed to send text message:', await res.text())
  } else {
    await logLeadActivity(to, 'Outgoing WhatsApp Message', body)
  }
}

// Send an Interactive List Menu
async function sendListMenu(to: string, header: string, body: string, buttonText: string, options: { id: string, title: string, description?: string }[]) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) { console.error('❌ Missing ACCESS_TOKEN or PHONE_NUMBER_ID'); return; }
  
  // WhatsApp lists require rows grouped by sections
  const rows = options.slice(0, 10).map(opt => ({
    id: opt.id,
    title: opt.title.slice(0, 24),
    ...(opt.description ? { description: opt.description.slice(0, 72) } : {})
  }))

  const payload = {
    messaging_product: 'whatsapp',
    to,
    type: 'interactive',
    interactive: {
      type: 'list',
      header: { type: 'text', text: header.slice(0, 60) },
      body: { text: body.slice(0, 1024) },
      action: {
        button: buttonText.slice(0, 20),
        sections: [{ title: 'Options', rows }]
      }
    }
  }
  console.log('📦 List menu payload:', JSON.stringify(payload, null, 2))

  const res = await fetch(`https://graph.facebook.com/v18.0/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  })
  const responseText = await res.text()
  console.log('📨 Meta API response:', res.status, responseText)
  if (!res.ok) {
    console.error('❌ Failed to send list menu:', responseText)
  } else {
    const optionsText = options.map(o => `🔘 ${o.title}${o.description ? ` (${o.description})` : ''}`).join('\n')
    const fullMessage = `${header ? `${header}\n\n` : ''}${body}\n\n${optionsText}`
    await logLeadActivity(to, 'Outgoing WhatsApp Message', fullMessage)
  }
}


/**
 * The project list, each with its location. Returns false when there was nothing to list.
 * Every way into the bot leads here: a new chat, "Hi", All Projects, and buttons in old messages.
 */
async function sendProjectList(to: string, body: string): Promise<boolean> {
  let projects: BotProject[]
  try { projects = await getActiveProjects() } catch {
    console.error('Could not load projects for the WhatsApp list')
    await sendTextMessage(to, "Sorry, we couldn't load our projects just now. Please see them at https://bhuwanta.com/projects or type 'Hi' again in a few minutes.")
    return false
  }
  if (projects.length === 0) {
    await sendTextMessage(to, "👋 Welcome to Bhuwanta Developers!\n\nCurrently, we don't have any active projects listed. Please check back later.")
    return false
  }
  if (projects.length > 10) console.error(`WhatsApp lists hold 10 rows; ${projects.length - 10} active project(s) are not shown`)
  await sendListMenu(to, 'Bhuwanta Developers', body, 'Select Project', projects.slice(0, 10).map(project => ({
    id: `proj_${project.name}`, title: displayProjectName(project.name), description: projectPlace(project),
  })))
  return true
}

// Send Document Message
async function sendDocumentMessage(to: string, documentUrl: string, filename: string) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) return;
  const res = await fetch(`https://graph.facebook.com/v18.0/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'document',
      document: {
        link: documentUrl,
        filename
      }
    })
  })
  if (!res.ok) {
    console.error('Failed to send document:', await res.text())
  } else {
    await logLeadActivity(to, 'Outgoing WhatsApp Message', `[Document Sent: ${filename}]`)
  }
}

// Send a message with the smart bot's one button
async function sendCallButton(to: string, body: string, buttonId: string) {
  if (!ACCESS_TOKEN || !PHONE_NUMBER_ID) return;
  const title = '📞 Yes, call me'
  const res = await fetch(`https://graph.facebook.com/v18.0/${PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body.slice(0, 1024) },
        action: { buttons: [{ type: 'reply', reply: { id: buttonId.slice(0, 256), title } }] }
      }
    })
  })
  if (!res.ok) {
    console.error('Failed to send call button:', await res.text())
  } else {
    await logLeadActivity(to, 'Outgoing WhatsApp Message', `${body}\n\n🔘 ${title}`)
  }
}

// Handle Webhook Verification (GET request from Meta)
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  
  const mode = searchParams.get('hub.mode')
  const token = searchParams.get('hub.verify_token')
  const challenge = searchParams.get('hub.challenge')

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ WhatsApp Webhook verified successfully!')
    return new NextResponse(challenge, { status: 200 })
  }

  return new NextResponse('Forbidden', { status: 403 })
}

// Handle Incoming Messages (POST request from Meta)
export async function POST(request: Request) {
  try {
    const secret = process.env.WHATSAPP_APP_SECRET
    if (!secret) return new NextResponse('Webhook verification is not configured', { status: 503 })
    const rawBody = await request.text()
    if (!verifyWhatsAppSignature(rawBody, request.headers.get('x-hub-signature-256'), secret)) {
      return new NextResponse('Invalid webhook signature', { status: 401 })
    }
    const body = JSON.parse(rawBody)
    
    if (body.object === 'whatsapp_business_account') {
      // Template review results (approved / rejected / paused…) update the Message Templates list.
      let sawTemplateEvent = false
      for (const e of body.entry || []) {
        for (const c of e?.changes || []) {
          if (await applyTemplateWebhookChange(String(c?.field || ''), c?.value).catch(() => false)) sawTemplateEvent = true
        }
      }
      if (sawTemplateEvent) return new NextResponse('EVENT_RECEIVED', { status: 200 })

      const entry = body.entry?.[0]
      const changes = entry?.changes?.[0]
      const value = changes?.value
      
      // Sent / delivered / read updates: kept for our own reports, acknowledged for everything else
      await applyReportStatuses(body.entry)
      if (value?.statuses) return new NextResponse('EVENT_RECEIVED', { status: 200 })

      if (value?.messages && value?.messages[0]) {
        const message = value.messages[0]
        const senderPhone = message.from
        // WhatsApp's own notice (number or account change), not something the customer typed:
        // keep it on the lead, never reply. It can arrive without a phone number.
        if (message.type === 'system') {
          if (typeof message.id === 'string' && message.id && typeof senderPhone === 'string') {
            await recordWhatsAppNotice(senderPhone, message.id, incomingEvidence(message))
          }
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }
        if (typeof message.id !== 'string' || !message.id || typeof senderPhone !== 'string' || !/^\d{7,15}$/.test(senderPhone)) {
          return new NextResponse('Invalid message identity', { status: 400 })
        }
        
        // Discard stale delayed messages older than 5 minutes (prevents phantom replies from Meta retry queue)
        if (message.timestamp) {
          const messageAgeSec = Math.floor(Date.now() / 1000) - Number(message.timestamp)
          if (messageAgeSec > 300) {
            console.warn(`⏳ Stale WhatsApp message ${message.id} received (${messageAgeSec}s old). Saving it without triggering the bot.`)
            // Too late for a reply, but the enquiry must still reach the CRM.
            const text = message.type === 'text' ? String(message.text?.body ?? '').trim() : ''
            const lateLead = await upsertWhatsAppLead(senderPhone, value.contacts?.[0]?.profile?.name || 'WhatsApp User', text)
            if (!lateLead) throw new Error('Could not save late WhatsApp contact')
            await recordIncomingWhatsApp(lateLead.id, message.id, incomingEvidence(message))
            return new NextResponse('EVENT_RECEIVED', { status: 200 })
          }
        }

        // Extract WhatsApp Profile Name if available
        const profileName = value.contacts?.[0]?.profile?.name || 'WhatsApp User'
        
        // Extract User Input (Text or Interactive Response)
        let userInput = ''
        let isGreeting = false

        if (message.type === 'text') {
          userInput = message.text.body.trim()
          if (userInput.toLowerCase().startsWith('hi') || userInput.toLowerCase().startsWith('hello')) {
            isGreeting = true
          }
        } else if (message.type === 'button') {
          userInput = (message.button?.text || message.button?.payload || '').trim()
          if (userInput.toLowerCase().startsWith('hi') || userInput.toLowerCase().startsWith('hello')) {
            isGreeting = true
          }
        } else if (message.type === 'interactive') {
          if (message.interactive.type === 'list_reply') {
            userInput = message.interactive.list_reply.id
          } else if (message.interactive.type === 'button_reply') {
            userInput = message.interactive.button_reply.id
          }
        }

        const incomingLead = await upsertWhatsAppLead(senderPhone, profileName, userInput)
        if (!incomingLead) throw new Error('Could not save WhatsApp contact')
        
        const isNewMessage = await recordIncomingWhatsApp(incomingLead.id, message.id, incomingEvidence(message))
        if (!isNewMessage) {
          console.warn(`🔁 Duplicate WhatsApp message ${message.id} retry from Meta. Acknowledging without re-sending bot reply.`)
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }

        // 1. Get or Create Session
        // Keep an optional plot number only for the existing conversation TTL.
        const session: WhatsAppSession & { shabadPlot?: string; shabadSize?: number } = await getSession(senderPhone, profileName)

        // "Yes, call me" from the smart bot. Works even after it is switched off: the button is still on their phone.
        if (message.type === 'interactive' && message.interactive.type === 'button_reply' && userInput.startsWith(CALL_ME_ID)) {
          const wantedName = userInput.slice(CALL_ME_ID.length).trim()
          const project = wantedName ? (await getActiveProjects().catch(() => [])).find(p => p.name.trim() === wantedName) : undefined
          if (!session.aiCallback) {
            await logLeadActivity(senderPhone, 'Requested Callback', project?.name.trim() || wantedName || 'WhatsApp chat')
            const { referredBy } = await getLeadContext(incomingLead.id)
            if (isCounty(wantedName) && await activeCounty()) {
              await Promise.all([
                notifyShabadCallback(senderPhone, profileName, session.shabadPlot, session.shabadSize, referredBy, true),
                recordShabadInterest(incomingLead.id, false),
              ])
            } else {
              await notifyCallback(senderPhone, profileName, wantedName, project?.area ?? undefined, referredBy, true)
              if (project) await recordProjectChoice(incomingLead.id, project.name, project.area)
            }
            session.aiCallback = true
            await setSession(senderPhone, session)
          }
          await sendTextMessage(senderPhone, `Thank you! Our sales team will call you${project ? ` about ${displayProjectName(project.name)}` : ''} soon.`)
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }

        // Modules → Smart Bot. Taps and the website's Collaborate County messages always go to the menu below, and so
        // does everything else when the smart bot is off or cannot answer.
        if (message.type !== 'interactive' && !shabadPrefill(userInput) && await getSmartBotEnabled()) {
          const outcome = await runSmartBot({
            message, phone: senderPhone, leadId: incomingLead.id, session, policyLine: POLICY_LINE,
            send: {
              text: body => sendTextMessage(senderPhone, body),
              callButton: (body, buttonId) => sendCallButton(senderPhone, body, buttonId),
              document: (url, filename) => sendDocumentMessage(senderPhone, url, filename),
              projectList: body => sendProjectList(senderPhone, body),
            },
          })
          if (outcome === 'done') return new NextResponse('EVENT_RECEIVED', { status: 200 })
          if (outcome === 'menu') isGreeting = true
        }

        // A real tap on one of our lists. Typed text can look like an option id but never counts as one.
        const tapped = message.type === 'interactive' && message.interactive.type === 'list_reply'
        const callbackFor = tapped && userInput.startsWith('action_callback_') ? userInput.replace('action_callback_', '').trim() : ''
        // Picking a project works at any point in the chat, from any list still on the buyer's phone.
        // A callback tapped in another project's old menu opens that project first.
        const wanted = tapped && userInput.startsWith('proj_') ? userInput.replace('proj_', '').trim()
          : callbackFor && callbackFor !== session.selectedProject?.trim() ? callbackFor : ''

        // --- Global Navigation Interceptors ---
        // The area and "back" options are only in messages sent before the project list replaced them.
        if (/^(?:start_over$|area_|action_(?:all_projects|main_menu|back_to_areas)$|action_back_to_projects_)/.test(userInput)) {
          isGreeting = true
        }
        // --------------------------------------

        // 2. Show the projects if user says "hi" or it's a completely new session
        const restart = isGreeting || (session.step === 'INIT' && !wanted)
        const prefill = message.type === 'text' && isGreeting ? shabadPrefill(userInput) : undefined
        const direct = prefill ? await activeCounty() : undefined
        if (restart && !direct) {
          delete session.shabadPlot
          delete session.shabadSize
          const welcome = tapped && session.step !== 'INIT' ? '' : '👋 Welcome to Bhuwanta Developers.\n\n'
          if (await sendProjectList(senderPhone, `${welcome}Please choose a project.${welcome && POLICY_LINE}`)) {
            session.step = 'AWAITING_PROJECT'
            await setSession(senderPhone, session)
          }
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }

        // 3. Match a tapped project to an active one. WhatsApp may drop the stray spaces some names end with.
        let chosen: BotProject | undefined
        if (wanted) {
          try { chosen = (await getActiveProjects()).find(project => project.name.trim() === wanted) } catch {
            console.error('Could not load the chosen project')
          }
          if (!chosen) {
            delete session.shabadPlot
            delete session.shabadSize
            if (await sendProjectList(senderPhone, "Sorry, that project isn't available right now.\n\nPlease choose another project.")) {
              session.step = 'AWAITING_PROJECT'
              await setSession(senderPhone, session)
            }
            return new NextResponse('EVENT_RECEIVED', { status: 200 })
          }
        }

        // A typed size or price question belongs only to an active project conversation.
        // It is neither a new project enquiry nor permission to call the buyer.
        const priceQuestion = /^(?:price[s]?|pricing|cost|rate[s]?|price list|plot price|how much)(?: please)?[?.!]*$/i.test(userInput)
        const sizeReply = !session.shabadPlot && userInput.match(/^(150|167|200)(?:\s*(?:sq\.?\s*yds?\.?|square yards?))?(?:\s+(?:price|cost|rate))?[?.!]*$/i)
        const followUp = message.type === 'text' && session.step === 'AWAITING_ACTION'
          && isCounty(session.selectedProject) && (priceQuestion || sizeReply)
          ? await activeCounty() : undefined

        // 4. Handle Project Selection
        if (direct || followUp || chosen) {
          const selectedProjectName = direct?.project.name ?? followUp?.project.name ?? chosen!.name
          if (direct) {
            session.selectedArea = direct.area
            await recordShabadInterest(incomingLead.id, true)
          } else if (chosen) {
            session.selectedArea = chosen.area || undefined
            // The WhatsApp page in the CRM reads the area from its own entry.
            if (chosen.area) await logLeadActivity(senderPhone, 'Area Selected', chosen.area)
            await logLeadActivity(senderPhone, 'Project Selected', selectedProjectName)
            await recordProjectChoice(incomingLead.id, selectedProjectName, chosen.area)
          }
          if (!followUp) {
            session.shabadPlot = direct ? prefill?.plot : undefined
            delete session.shabadSize
          } else if (sizeReply) {
            session.shabadSize = Number(sizeReply[1])
          }
          const countySelection = direct ?? followUp ?? (isCounty(selectedProjectName) ? await activeCounty() : undefined)
          const projectDetails = countySelection?.project ?? chosen
          
          const options = [
            { id: `action_brochure_${selectedProjectName}`, title: "📄 Brochure" },
            { id: `action_layout_${selectedProjectName}`, title: "🏗 Layout" }
          ]
          
          if (projectDetails?.googleMapsUrl) {
            options.push({ id: `action_location_${selectedProjectName}`, title: "📍 Location Map" })
          }
          
          options.push(
            { id: `action_callback_${selectedProjectName}`, title: "📞 Request Callback" },
            { id: 'action_all_projects', title: "⬅️ All Projects" }
          )

          await sendListMenu(
            senderPhone,
            `Project Details`,
            countySelection?.project.name === selectedProjectName
              ? shabadReply(session.shabadPlot, session.shabadSize) + (direct ? POLICY_LINE : '')
              : `You selected *${displayProjectName(selectedProjectName)}*.\n\nPlease tap the *Select Option* button below to choose an option.`,
            "Select Option",
            options
          )

          session.selectedProject = selectedProjectName
          session.step = 'AWAITING_ACTION'
          await setSession(senderPhone, session)
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }

        // 5. Handle Final Action (Brochure, Layout, Callback)
        if (session.step === 'AWAITING_ACTION' && userInput.startsWith('action_')) {
          const action = userInput.split('_')[1] // 'brochure', 'layout', 'callback'
          const projectName = userInput.split('_').slice(2).join('_')
          
          if (action === 'callback') {
            const shabadCallback = isCounty(projectName)
            // Only an actual tap in the open project's menu can request an internal alert.
            if (!tapped || (shabadCallback && !isShabad(session.selectedArea))) {
              return new NextResponse('EVENT_RECEIVED', { status: 200 })
            }
            await logLeadActivity(senderPhone, 'Requested Callback', projectName)
            const { referredBy } = await getLeadContext(incomingLead.id)
            if (!shabadCallback) {
              await notifyCallback(senderPhone, profileName, projectName, session.selectedArea, referredBy)
            } else if (await activeCounty()) {
              await Promise.all([
                notifyShabadCallback(senderPhone, profileName, session.shabadPlot, session.shabadSize, referredBy),
                recordShabadInterest(incomingLead.id, false),
              ])
            }
            await sendTextMessage(senderPhone, "Thank you! A sales executive will contact you shortly regarding " + projectName + ".\n\nType 'Hi' anytime to start over.")
            await clearSession(senderPhone)
          } 
          else if (action === 'location') {
            const projectDetails = await getProjectDetails(projectName)
            if (projectDetails?.googleMapsUrl) {
              await sendTextMessage(senderPhone, `📍 Here is the Google Maps location for *${projectName}*:\n\n${projectDetails.googleMapsUrl}`)
              await logLeadActivity(senderPhone, 'Viewed Location', projectName)
            } else {
              await sendTextMessage(senderPhone, `Sorry, we don't have a Google Maps link for ${projectName} at the moment.`)
            }
          }
          else if (action === 'brochure' || action === 'layout') {
            const projectDetails = await getProjectDetails(projectName)
            
            if (action === 'brochure' && projectDetails?.brochureUrl) {
              await sendDocumentMessage(senderPhone, projectDetails.brochureUrl, `${projectName} Brochure.pdf`)
              await logLeadActivity(senderPhone, 'Downloaded Brochure', projectName)
            } else if (action === 'layout' && projectDetails?.layoutUrl) {
              await sendDocumentMessage(senderPhone, projectDetails.layoutUrl, `${projectName} Layout.pdf`)
              await logLeadActivity(senderPhone, 'Downloaded Layout', projectName)
            } else {
              await sendTextMessage(senderPhone, "Sorry, this document is currently unavailable.")
            }
            
            // Let them know they can reuse the menu
            await sendTextMessage(senderPhone, "💡 Tip: You can open the 'Select Option' menu above again to view other documents or go back.")
          }
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }

        // 6. Handle "Start Over"
        if (userInput === 'start_over') {
          await clearSession(senderPhone)
          await sendTextMessage(senderPhone, "Session restarted. Type 'Hi' to see our projects again.")
          return new NextResponse('EVENT_RECEIVED', { status: 200 })
        }

        // Fallback for unknown input
        await sendTextMessage(
          senderPhone, 
          "To explore more about our projects, please visit our website:\nhttps://bhuwanta.com\n\nYou can also type 'Hi' anytime to explore our projects directly on WhatsApp!"
        )
      }
      
      return new NextResponse('EVENT_RECEIVED', { status: 200 })
    }
    
    return new NextResponse('Not a WhatsApp event', { status: 404 })
  } catch (error) {
    console.error('❌ Error processing webhook:', error)
    return new NextResponse('Internal Server Error', { status: 500 })
  }
}
