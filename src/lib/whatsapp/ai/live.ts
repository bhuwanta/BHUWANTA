import { client } from '@/lib/sanity'
import { redis } from '@/lib/redis'
import { displayProjectName } from '@/lib/project-links'
import { getLeadContext, logLeadActivity, recordProjectChoice } from '@/lib/whatsapp/crm'
import { setSession, type WhatsAppSession } from '@/lib/whatsapp/state'
import { botProjectsQuery, type BotFactsProject } from './facts'
import { hidePrivate } from './guard'
import { planIncoming, type IncomingMessage } from './incoming'
import { getGroqKey } from './key'
import { checkLimits } from './limits'
import { saveUsage } from './quota'
import { askBot, type BotAction } from './reply'

/** Runs the smart bot for one real WhatsApp message. The webhook supplies the functions that send. */

/** Button id of "Yes, call me"; the project name follows it. */
export const CALL_ME_ID = 'ai_call_'

export interface SmartBotSend {
  text(body: string): Promise<void>
  callButton(body: string, buttonId: string): Promise<void>
  document(url: string, filename: string): Promise<void>
  projectList(body: string): Promise<boolean>
}

/**
 * done: the customer was answered, or should not be.
 * menu: a greeting or similar, show the project list.
 * rules: the smart bot could not answer (Groq's requests or tokens are used up, it is down, or a limit was reached),
 *        so the menu bot handles the message as if the smart bot were off.
 */
export type SmartBotOutcome = 'done' | 'menu' | 'rules'

const stopKey = (phone: string) => `wa_ai:stop:${phone}`

const FILES: Partial<Record<BotAction, { url: keyof BotFactsProject; label: string; activity: string }>> = {
  send_brochure: { url: 'brochureUrl', label: 'Brochure', activity: 'Downloaded Brochure' },
  send_layout: { url: 'layoutUrl', label: 'Layout', activity: 'Downloaded Layout' },
  send_location: { url: 'googleMapsUrl', label: 'Location', activity: 'Viewed Location' },
}

export async function runSmartBot({ message, phone, leadId, session, policyLine, send }: {
  message: IncomingMessage
  phone: string
  leadId: string
  session: WhatsAppSession
  /** Added to the first reply of a chat. */
  policyLine: string
  send: SmartBotSend
}): Promise<SmartBotOutcome> {
  let answered = false
  try {
    if (!redis) return 'rules'
    const history = session.aiHistory ?? []
    const newChat = session.step === 'INIT' && !history.length
    const stopped = Boolean(await redis.get(stopKey(phone)))
    const plan = planIncoming(message, { newChat, stopped })

    if (plan.do === 'menu') {
      if (stopped) await redis.del(stopKey(phone))
      return 'menu'
    }
    if (plan.do === 'quiet') return 'done'

    const remember = async (customer: string, bot: string) => {
      session.aiHistory = [...history, { from: 'customer' as const, text: hidePrivate(customer) }, { from: 'bot' as const, text: bot }].slice(-8)
      await setSession(phone, session)
    }
    const firstTime = newChat ? policyLine : ''

    if (plan.do === 'say') {
      answered = true
      await send.callButton(plan.reply + firstTime, CALL_ME_ID)
      await remember(`[${message.type}]`, plan.reply)
      return 'done'
    }

    if (plan.do === 'ask') {
      const limit = await checkLimits(redis, phone)
      if (limit !== 'ok') {
        console.warn(`Smart bot limit (${limit}): menu bot is answering`)
        return 'rules'
      }
    }

    const text = plan.do === 'ask' ? plan.text : 'stop'
    const [projects, lead, apiKey] = await Promise.all([
      client.fetch<BotFactsProject[] | null>(botProjectsQuery),
      getLeadContext(leadId, newChat),
      getGroqKey(),
    ])
    const usage: Parameters<typeof saveUsage>[0] = []
    const result = await askBot({
      message: text, history, projects: projects ?? [], apiKey, onUsage: item => usage.push(item),
      // A project picked in the menu a moment ago beats the one saved on the lead.
      origin: { enquiredProject: session.selectedProject || lead.project, lastMessageFromUs: lead.lastMessageFromUs },
    })
    await saveUsage(usage)
    if (result.problems.length) console.warn('Smart bot:', result.problems.join(' | '))
    if (!result.ok) return 'rules'

    if (result.action === 'stop') {
      await redis.set(stopKey(phone), 1)
      answered = true
      await send.text(result.reply)
      await remember(text, result.reply)
      return 'done'
    }

    const project = (projects ?? []).find(p => p.name === result.project)
    const reply = result.reply + firstTime
    answered = true
    if (result.action === 'show_projects') {
      if (await send.projectList(reply)) session.step = 'AWAITING_PROJECT'
    } else if (result.action === 'offer_callback') {
      await send.callButton(reply, CALL_ME_ID + (project?.name.trim() ?? ''))
    } else {
      await send.text(reply)
    }

    const file = FILES[result.action]
    const url = file && project?.[file.url]
    if (file && project && typeof url === 'string') {
      const name = displayProjectName(project.name)
      if (result.action === 'send_location') await send.text(`📍 *${name}*\n${url}`)
      else await send.document(url, `${name} ${file.label}.pdf`)
      await logLeadActivity(phone, file.activity, project.name)
      await recordProjectChoice(leadId, project.name, project.area)
    }
    await remember(text, file && project ? `${result.reply}\n[${file.label} sent]` : result.reply)
    return 'done'
  } catch (error) {
    console.error('Smart bot failed:', error instanceof Error ? error.message : 'unknown error')
    // Once something was sent, a second reply from the menu bot would only confuse the customer.
    return answered ? 'done' : 'rules'
  }
}
