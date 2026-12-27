/** One look and one sender name for every CRM account email: setup, admin reset and "Forgot password?". */

const LOGO_URL = 'https://bhuwanta.com/api/branding/asset/logo.png'

const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;')

/** "Bhuwanta CRM" is the name shown in the inbox instead of the bare address. */
export function crmSender(): string {
  const address = (process.env.RESEND_FROM_EMAIL || 'info@bhuwanta.com').replace(/^.*<|>.*$/g, '')
  return `Bhuwanta CRM <${address}>`
}

/** Plain text in, safe HTML out. `**words**` become bold. */
export function crmAccountEmail({ title, paragraphs, button, link, note }: {
  title: string
  paragraphs: string[]
  button: string
  link: string
  note: string
}): string {
  const url = escapeHtml(link)
  const text = (value: string) => escapeHtml(value).replace(/\*\*(.+?)\*\*/g, '<strong style="color: #0f1d33;">$1</strong>')
  return `
    <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto; border: 1px solid #e8ecf2; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
      <div style="background-color: #0f1d33; padding: 24px; text-align: center;">
        <img src="${LOGO_URL}" alt="Bhuwanta" width="76" height="76" style="height: 76px; width: 76px; display: inline-block; margin-bottom: 14px;" />
        <h2 style="color: #ffffff; margin: 0; font-size: 24px;">${escapeHtml(title)}</h2>
      </div>

      <div style="padding: 32px 24px;">
        ${paragraphs.map((p) => `<p style="color: #5a6a82; font-size: 16px; line-height: 1.5; margin: 0 0 16px;">${text(p)}</p>`).join('\n        ')}

        <div style="text-align: center; margin: 32px 0;">
          <a href="${url}" style="background-color: #c4a55a; color: #ffffff; font-weight: 600; padding: 14px 28px; border-radius: 8px; text-decoration: none; display: inline-block;">${escapeHtml(button)}</a>
        </div>

        <p style="color: #5a6a82; font-size: 13px; line-height: 1.5; margin: 0 0 16px;">
          If the button doesn't work, copy and paste this link into your browser:<br/>
          <a href="${url}" style="color: #8a6d2b; word-break: break-all;">${url}</a>
        </p>
        <p style="color: #5a6a82; font-size: 13px; line-height: 1.5; margin: 0;">${text(note)}</p>
      </div>

      <div style="background-color: #f8fafc; border-top: 1px solid #e8ecf2; padding: 16px 24px; text-align: center;">
        <p style="color: #5a6a82; font-size: 12px; margin: 0;">&copy; ${new Date().getFullYear()} Bhuwanta. All rights reserved.</p>
      </div>
    </div>
  `
}
