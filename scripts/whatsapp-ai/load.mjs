// Lets plain Node run the bot's TypeScript files: resolves "@/..." and extensionless imports.
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'

const src = new URL('../../src/', import.meta.url)
registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith('@/') ? new URL(specifier.slice(2), src)
      : specifier.startsWith('.') && context.parentURL?.startsWith(src.href) ? new URL(specifier, context.parentURL) : null
    if (local) {
      const file = `${fileURLToPath(local)}.ts`
      if (existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true }
    }
    return next(specifier, context)
  },
})

const { createClient } = await import('@sanity/client')
export const { askBot } = await import('../../src/lib/whatsapp/ai/reply.ts')
export const { getBotKeys } = await import('../../src/lib/whatsapp/ai/key.ts')
export const { saveUsage } = await import('../../src/lib/whatsapp/ai/quota.ts')
export const { planIncoming } = await import('../../src/lib/whatsapp/ai/incoming.ts')
const { botProjectsQuery } = await import('../../src/lib/whatsapp/ai/facts.ts')
export const { displayProjectName } = await import('../../src/lib/project-links.ts')

/** The same live, active projects the real bot lists. Read-only. */
export function loadProjects() {
  return createClient({
    projectId: process.env.NEXT_PUBLIC_SANITY_PROJECT_ID, dataset: process.env.NEXT_PUBLIC_SANITY_DATASET,
    apiVersion: '2024-01-01', useCdn: true,
  }).fetch(botProjectsQuery)
}
