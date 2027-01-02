import { fetchPageLeadForms } from '@/lib/meta'

/** Facebook's error code for a login that no longer works: password changed, access removed or expired */
const LOGIN_ENDED = 190

export interface SyncedPage { project_id: string; page_id: string | null; page_name?: string | null; access_token: string | null; connection_lost_at?: string | null }

/**
 * Brings a page's lead forms up to date with Facebook: new forms, names and statuses.
 * Also records when Facebook refuses the saved login, so the Meta page can ask to connect again.
 * Used when a page is connected, when the Meta page is opened, by Refresh Forms and by the daily job. Server only.
 */
export async function syncPageForms(db: any, page: SyncedPage, projectName?: string): Promise<{ success: boolean; lost?: boolean; count: number; forms: { id: string; name: string; status: string }[]; error?: string }> {
  const none = { success: false, count: 0, forms: [] }
  if (!page.page_id || !page.access_token) return { ...none, error: 'Facebook Page is not connected for this project.' }

  const live = await fetchPageLeadForms(page.page_id, page.access_token)
  if (!live.success) {
    const lost = live.errorCode === LOGIN_ENDED
    // Only if the login was not replaced in the meantime by connecting again
    if (lost && !page.connection_lost_at) {
      await db.from('project_integrations').update({ connection_lost_at: new Date().toISOString() }).eq('project_id', page.project_id).eq('access_token', page.access_token)
    }
    return { ...none, lost, error: lost ? 'Facebook ended this login. Connect the page again.' : live.error || 'Facebook did not answer. Please try again.' }
  }

  if (live.forms.length) {
    const { data: saved, error: readError } = await db.from('meta_forms').select('form_id, is_active, status').in('form_id', live.forms.map((f) => f.id))
    if (readError) return { ...none, error: readError.message }
    const before = new Map<string, { is_active: boolean | null; status: string | null }>((saved || []).map((f: any) => [f.form_id, f]))
    const { error } = await db.from('meta_forms').upsert(live.forms.map((f) => {
      const old = before.get(f.id)
      return {
        project_id: page.project_id, project_name: projectName || page.page_name, form_id: f.id, name: f.name, form_name: f.name,
        status: f.status, leads_count: f.leads_count || 0, updated_at: new Date().toISOString(),
        // The CRM on/off switch is the user's choice. Only a new form, or one switched off by disconnecting, follows Facebook.
        is_active: old && old.status !== 'DISCONNECTED' ? old.is_active !== false : f.status === 'ACTIVE',
      }
    }), { onConflict: 'form_id' })
    if (error) return { ...none, error: `Error saving forms: ${error.message}` }
  }
  await db.from('project_integrations').update({ last_synced_at: new Date().toISOString(), connection_lost_at: null }).eq('project_id', page.project_id).eq('access_token', page.access_token)
  return { success: true, count: live.forms.length, forms: live.forms }
}
