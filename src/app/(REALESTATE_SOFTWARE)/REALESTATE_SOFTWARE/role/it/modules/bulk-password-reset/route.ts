// Streaming counterpart to the (now-removed) bulkResetPasswordsAction
// Server Action, reached from the Bulk Change Passwords button on User
// Management. IT only, company-wide (see requireBulkPasswordAccess; the
// middleware also refuses everyone else, as for all of role/it).
// A plain Server Action can only return ONE
// value at the very end — there's no way to tell the caller "37 of
// 1,094 done" while it's still running. This is a Route Handler
// instead, returning a newline-delimited JSON stream: one `progress`
// line per batch as it completes, so the popup can show a live
// "X / Y done" count instead of a static spinner.

import { after } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { validatePassword } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/policies/password-policy'
import { requireBulkPasswordAccess } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/bulk-password-reset/actions'
import { sendBulkPasswordChangeNotifications } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/bulk-password-reset/notifications'

// Thousands of accounts take minutes, not the default few seconds.
export const maxDuration = 300
// Stop starting new batches here, leaving time to report what is left.
const TIME_BUDGET_MS = 270_000

/** Sets one account's password and ends every session opened with the old
 * one. Tried twice, so one dropped request doesn't leave someone behind. */
async function resetOne(supabaseAdmin: ReturnType<typeof createServiceClient>, id: string, password: string): Promise<string | null> {
  let message = ''
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(id, { password })
      if (error) {
        message = error.message
        continue
      }
      const { error: revokeError } = await supabaseAdmin.rpc('s_revoke_user_sessions', { target: id })
      if (!revokeError) return null
      message = `Password changed, but their old logins could not be ended: ${revokeError.message}`
    } catch (error: any) {
      message = error?.message || 'Unknown error'
    }
  }
  return message
}

export async function POST(req: Request) {
  // Re-derived from the real session here, never trusted from the
  // client, same as every other access check in this app.
  const access = await requireBulkPasswordAccess()
  if (!access.ok) {
    return new Response(JSON.stringify({ error: access.error }), { status: 403, headers: { 'Content-Type': 'application/json' } })
  }

  let body: { userIds?: unknown; password?: unknown; sendEmail?: unknown }
  try {
    body = await req.json()
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body.' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  }

  const userIds = Array.isArray(body.userIds) ? (body.userIds as unknown[]).filter((v): v is string => typeof v === 'string') : []
  const password = typeof body.password === 'string' ? body.password : ''

  // The popup's "Email new login details" toggle. Only an explicit false
  // skips the emails, so a tab opened before the toggle existed keeps
  // sending them as it promised its user.
  const sendEmail = body.sendEmail !== false

  const passwordError = validatePassword(password)
  if (passwordError) {
    return new Response(JSON.stringify({ error: passwordError }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  }

  // Never the caller, whatever the client sent — a bulk reset that swept
  // up whoever's running it would change their own password mid-run.
  const targets = [...new Set(userIds)].filter((id) => id && id !== access.id)
  if (targets.length === 0) {
    return new Response(JSON.stringify({ error: 'No accounts selected.' }), { status: 400, headers: { 'Content-Type': 'application/json' } })
  }

  const supabaseAdmin = createServiceClient()
  const encoder = new TextEncoder()

  const deadline = Date.now() + TIME_BUDGET_MS

  // The work does not belong to the response: closing the popup or the tab
  // only ends the progress updates, and after() keeps the server running
  // until every password is changed.
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null
  const send = (obj: Record<string, unknown>) => {
    try {
      controller?.enqueue(encoder.encode(JSON.stringify(obj) + '\n'))
    } catch {
      controller = null // nobody is listening any more
    }
  }
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c
    },
    cancel() {
      controller = null
    },
  })

  const run = async () => {
    const total = targets.length
    const failures: { id: string; error: string }[] = []
    const succeededIds: string[] = []
    // Same batching the old Server Action used — a thousand
    // simultaneous Auth admin calls would rate-limit and half-apply,
    // leaving an unknowable mix of old and new passwords.
    const CONCURRENCY = 10

    send({ type: 'start', total })

    for (let i = 0; i < total; i += CONCURRENCY) {
      if (Date.now() > deadline) {
        targets.slice(i).forEach((id) => failures.push({ id, error: 'Not reached in time' }))
        console.error(`Bulk password reset ran out of time: ${total - i} of ${total} not reached`)
        break
      }
      const slice = targets.slice(i, i + CONCURRENCY)
      const errors = await Promise.all(slice.map((id) => resetOne(supabaseAdmin, id, password)))
      slice.forEach((id, n) => {
        const error = errors[n]
        if (error) failures.push({ id, error })
        else succeededIds.push(id)
      })
      send({ type: 'progress', done: Math.min(i + CONCURRENCY, total), total })
    }

    send({
      type: 'done',
      updated: succeededIds.length,
      failed: failures.length,
      failures,
      message: `Password reset for ${succeededIds.length} account${succeededIds.length === 1 ? '' : 's'}${failures.length > 0 ? `; ${failures.length} failed` : ''}.`,
    })
    try {
      controller?.close()
    } catch {
      // already closed by the browser
    }

    // After the stream (and the password changes it reported) has already
    // reached the caller — Resend's own pace shouldn't hold up confirming
    // the reset itself succeeded.
    if (sendEmail) await sendBulkPasswordChangeNotifications(supabaseAdmin, succeededIds)
  }
  after(run())

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
