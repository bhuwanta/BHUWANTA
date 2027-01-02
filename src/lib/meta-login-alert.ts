import { createHash } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { escapeHtml, sendSystemMonitoringAlert } from '@/lib/monitoring/alerts'

/** Facebook's error code for a login that no longer works */
export const LOGIN_ENDED = 190

/** Facebook's subcodes for why it ended. The password one is 460. */
const REASONS: Record<number, string> = {
  458: 'The Bhuwanta app was removed from the Facebook account.',
  459: 'Facebook is asking this person to log in and confirm their account.',
  460: 'The Facebook password was changed.',
  463: 'The Facebook login expired.',
  492: 'This person no longer has a role on the Facebook page.',
}
const UNKNOWN = 'Facebook ended the login. The usual causes are a changed password, logging out of all devices, or removed access.'

/** Short and readable on a phone; the monitoring table is too wide for one. */
function emailHtml(page: string, reason: string, person?: string): string {
  const step = (text: string) => `<li style="margin:0 0 8px;">${text}</li>`
  return `<!DOCTYPE html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:16px;background:#f1f5f9;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#0f172a;font-size:15px;line-height:1.5;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
    <div style="background:#b91c1c;color:#ffffff;padding:16px 20px;font-size:18px;font-weight:700;">New Facebook leads are not reaching the CRM</div>
    <div style="padding:20px;">
      <p style="margin:0 0 12px;"><b>Why:</b> ${escapeHtml(reason)}</p>
      <p style="margin:0 0 16px;"><b>Page:</b> ${escapeHtml(page)}${person ? `<br><b>Connected by:</b> ${escapeHtml(person)}` : ''}</p>
      <p style="margin:0 0 8px;"><b>How to fix it</b></p>
      <ol style="margin:0 0 20px;padding-left:20px;">
        ${step('Open the Meta page in the CRM and press <b>Connect again</b>.')}
        ${step(`Log in to Facebook${person ? ` as ${escapeHtml(person)}` : ''} and choose the same page.`)}
        ${step('Use <b>Pull Past Leads</b> to bring in the leads you missed.')}
      </ol>
      <a href="https://bhuwanta.com/crm/meta" style="display:inline-block;background:#002935;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:600;">Open the Meta page</a>
      <p style="margin:20px 0 0;font-size:13px;color:#64748b;">You get this once a day until the page is connected again. Change who gets it in CRM → Modules → Alerts.</p>
    </div>
  </div>
</body></html>`
}

export interface LoginPage { project_id: string; page_name?: string | null; access_token: string | null; connection_lost_at?: string | null }

/**
 * Facebook refused a page's saved login: marks the page as "Connection lost" and emails the alert recipients
 * (Modules → Alerts). Called on every failed check; the email goes out at once, then once a day until someone connects again.
 * Never throws. Server only.
 */
export async function reportLostLogin(db: SupabaseClient, page: LoginPage, subcode?: number): Promise<void> {
  try {
    if (!page.access_token) return
    // Only if the login was not replaced in the meantime by connecting again
    const { data: current, error } = await db.from('project_integrations')
      .select('connection_lost_at, meta_accounts(fb_name)').eq('project_id', page.project_id).eq('access_token', page.access_token).maybeSingle()
    if (!error && !current) return
    if (!current?.connection_lost_at) {
      await db.from('project_integrations').update({ connection_lost_at: new Date().toISOString() }).eq('project_id', page.project_id).eq('access_token', page.access_token)
    }

    const name = page.page_name || 'Facebook page'
    const person = (current?.meta_accounts as { fb_name?: string } | null | undefined)?.fb_name
    const reason = (subcode && REASONS[subcode]) || UNKNOWN
    await sendSystemMonitoringAlert({
      title: `Connect Facebook again: ${name}`,
      triggeredBy: 'Facebook login check',
      // A new login has a new token, so losing that one too is a new alert
      cooldownKey: `meta-login:${createHash('sha256').update(page.access_token).digest('hex').slice(0, 16)}`,
      cooldownSeconds: 23 * 3600,
      email: { subject: `🚨 Facebook disconnected: new leads are not coming in (${name})`, html: emailHtml(name, reason, person) },
      items: [{
        service: name,
        status: 'CRITICAL',
        message: 'New Facebook and Instagram leads are not reaching the CRM.',
        details: reason,
        actionRequired: `Connect again on the CRM's Meta page${person ? ` with ${person}'s Facebook account` : ''}.`,
      }],
    })
  } catch (err) {
    console.error('[Meta login] Could not report a lost login:', err instanceof Error ? err.message : err)
  }
}
