// Local test chat for the WhatsApp AI bot. Nothing here reaches WhatsApp, the CRM or email.
//   node --env-file=.env.local scripts/whatsapp-ai/chat.mjs   ->   http://localhost:3100
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { askBot, displayProjectName, getBotKeys, loadProjects, planIncoming, saveUsage } from './load.mjs'

const PORT = Number(process.env.BOT_TEST_PORT) || 3100
const page = readFileSync(new URL('./chat.html', import.meta.url))
const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))

createServer(async (req, res) => {
  try {
    // Only this page may spend the AI quota.
    if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host ?? '')) return json(res, 403, { error: 'Local use only' })
    if (req.method === 'GET' && req.url === '/') return res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page)
    if (req.method !== 'POST' || req.url !== '/ask' || req.headers['content-type'] !== 'application/json') return json(res, 404, { error: 'Not found' })
    let body = ''
    for await (const chunk of req) if ((body += chunk).length > 50_000) return json(res, 413, { error: 'Too long' })
    const { message, history = [], origin = {}, stopped = false } = JSON.parse(body)
    const projects = await loadProjects()
    const names = projects.map(p => displayProjectName(p.name))
    const plan = planIncoming(message, { newChat: !history.length, stopped })
    const fixed = (reply, action, note) => json(res, 200, { ok: true, reply, action, model: note, problems: [], ms: 0, tokens: 0, projects: names })
    if (plan.do === 'quiet') return fixed('', 'quiet', `no reply: ${plan.why}`)
    if (plan.do === 'menu') return fixed('👋 Welcome to Bhuwanta Developers.\n\nPlease choose a project.', 'show_projects', 'menu, no AI used')
    if (plan.do === 'say') return fixed(plan.reply, 'offer_callback', 'fixed reply, no AI used')
    // The same keys as the real bot: saved in Modules, or else from .env.local. The requests count in the same quota.
    const usage = []
    const result = await askBot({ message: plan.do === 'stop' ? 'stop' : plan.text, history, projects, origin, keys: await getBotKeys(), onUsage: item => usage.push(item) })
    await saveUsage(usage)
    const about = projects.find(p => p.name === result.project)
    json(res, 200, {
      ...result,
      projectLabel: about ? displayProjectName(about.name) : null,
      file: { send_brochure: about?.brochureUrl, send_layout: about?.layoutUrl, send_location: about?.googleMapsUrl }[result.action] ?? null,
      projects: names,
    })
  } catch (error) {
    console.error(error)
    if (!res.headersSent) json(res, 500, { error: 'The test server hit an error. See the terminal.' })
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Bot test chat: http://localhost:${PORT}`))
