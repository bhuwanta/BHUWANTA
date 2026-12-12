// Break-glass for multi-factor authentication. Run from the project root on a
// machine that has .env.local (service key). Use only if IT is locked out.
//
//   node scripts/mfa-emergency.mjs reset-user someone@example.com
//       Removes that person's authenticator app + backup codes.
//   node scripts/mfa-emergency.mjs mode off|optional|required
//       Sets the MFA mode directly (takes effect within ~30 seconds).
import fs from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  fs.readFileSync('.env.local', 'utf8').split('\n').filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf('='); return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')] })
)
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } })
const [cmd, arg] = process.argv.slice(2)

if (cmd === 'mode' && ['off', 'optional', 'required'].includes(arg)) {
  const { error } = await sb.from('s_security_settings').upsert({ id: 1, mfa_mode: arg, updated_at: new Date().toISOString() })
  if (error) throw error
  console.log(`MFA mode set to "${arg}". Allow ~30 seconds for the cache to expire.`)
} else if (cmd === 'reset-user' && arg) {
  let found = null
  for (let page = 1; !found; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    found = data.users.find((u) => u.email?.toLowerCase() === arg.toLowerCase())
    if (data.users.length < 1000) break
  }
  if (!found) { console.error('No user with that email.'); process.exit(1) }
  const { data } = await sb.auth.admin.mfa.listFactors({ userId: found.id })
  for (const f of data?.all ?? []) await sb.auth.admin.mfa.deleteFactor({ id: f.id, userId: found.id })
  await sb.from('s_mfa_backup_codes').delete().eq('user_id', found.id)
  console.log(`Removed ${data?.all?.length ?? 0} factor(s) for ${arg}.`)
} else {
  console.error('Usage:\n  node scripts/mfa-emergency.mjs reset-user <email>\n  node scripts/mfa-emergency.mjs mode off|optional|required')
  process.exit(1)
}
