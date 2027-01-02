'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Upload, X } from 'lucide-react'
import { toast } from 'sonner'
import CrmSelect from '@/components/ui/CrmSelect'
import { checkImportRow, importBatches, leadIdentity, readImportFile, IMPORT_MAX_FILE_MB, IMPORT_MAX_ROWS, type ImportLead } from '@/lib/leads-import'
import { findExistingLeads, importLeads } from '../import-actions'
import BackCloses from '@/components/BackCloses'

const plural = (n: number) => `${n} lead${n === 1 ? '' : 's'}`
const TEMPLATE = `data:text/csv;charset=utf-8,${encodeURIComponent('Name,Phone,Email,Project,Location,Source,Status,Notes,Date\r\n')}`

interface Review {
  fileName: string
  leads: ImportLead[]
  existing: number
  repeated: number
  problems: { line: number; text: string }[]
  /** Imported, but with a value that was not understood */
  badStatuses: string[]
  badDates: number
  noSource: number
  unusedHeadings: string[]
  hasAgents: boolean
}

/** Adds leads from an Excel or CSV file. Shows what will happen before anything is saved. */
export default function ImportLeadsDialog({ statuses, sources, defaultSource, canAssign, onClose, onDone }: {
  statuses: { key: string; name: string }[]
  sources: { key: string; name: string }[]
  /** Opened from a source's own page */
  defaultSource?: string
  /** Super Admin: the agent column also gives the lead to that agent */
  canAssign: boolean
  onClose: () => void
  /** Leads were added: load the list again */
  onDone: () => void
}) {
  const [review, setReview] = useState<Review | null>(null)
  const [source, setSource] = useState(() => defaultSource || sources.find((s) => s.key === 'unassigned')?.name || 'Unassigned')
  const [reading, setReading] = useState(false)
  const [progress, setProgress] = useState<number | null>(null)
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const running = useRef(false)
  const busy = reading || progress !== null
  const sourceOptions = useMemo(() => {
    const names = sources.map((s) => s.name)
    return (names.includes('Unassigned') ? names : ['Unassigned', ...names]).map((n) => ({ value: n, label: n }))
  }, [sources])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    window.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = before }
  }, [busy, onClose])

  async function open(file: File | undefined) {
    if (!file || running.current) return
    running.current = true
    setReading(true); setError(''); setReview(null)
    try {
      const table = await readImportFile(file)
      const leads = new Map<string, ImportLead>()
      const r: Review = { fileName: file.name, leads: [], existing: 0, repeated: 0, problems: [], badStatuses: [], badDates: 0, noSource: 0, unusedHeadings: table.unusedHeadings, hasAgents: false }
      const unclear = new Map<string, { badStatus: string; badDate: string }>()
      for (const { line, row } of table.rows) {
        const { lead, problem, badStatus, badDate } = checkImportRow(row, statuses)
        if (!lead) { r.problems.push({ line, text: problem }); continue }
        const who = leadIdentity(lead)
        if (leads.has(who)) { r.repeated++; continue }
        leads.set(who, lead)
        unclear.set(who, { badStatus, badDate })
      }
      if (leads.size) {
        const known = await findExistingLeads([...leads.keys()])
        if (!known.ok) { setError(known.error); return }
        known.existing.forEach((who) => leads.delete(who))
        r.existing = known.existing.length
      }
      // Counted only for leads that will really be added
      for (const [who, lead] of leads) {
        const u = unclear.get(who)
        if (u?.badStatus && !r.badStatuses.includes(u.badStatus)) r.badStatuses.push(u.badStatus)
        if (u?.badDate) r.badDates++
        if (!lead.source) r.noSource++
        if (lead.referred_by) r.hasAgents = true
      }
      r.leads = [...leads.values()]
      setReview(r)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'This file could not be read.')
    } finally {
      running.current = false
      setReading(false)
      // The same file can be chosen again after it was corrected
      if (input.current) input.current.value = ''
    }
  }

  async function save() {
    if (!review?.leads.length || running.current) return
    running.current = true
    setError(''); setProgress(0)
    let added = 0, sent = 0
    let failed = ''
    try {
      for (const batch of importBatches(review.leads)) {
        const r = await importLeads(batch, source)
        if (!r.ok) { failed = r.error; break }
        added += r.added; sent += batch.length
        setProgress(sent)
      }
    } catch { failed = 'The connection was lost.' }
    running.current = false
    setProgress(null)
    if (added) onDone()
    if (failed) {
      setError(`${failed} ${added ? `${plural(added)} were added before it stopped.` : 'No leads were added as far as we know.'} Choose the same file again to continue: leads already added are skipped.`)
      setReview(null)
      return
    }
    toast.success(`${plural(added)} imported`)
    onClose()
  }

  const skipped = review ? review.existing + review.repeated + review.problems.length : 0

  return (
    <div onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose() }} className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-3 sm:p-4">
      <BackCloses onBack={() => { if (!busy) onClose() }} />
      <div role="dialog" aria-modal="true" aria-labelledby="import-title" className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#e8ecf2] px-4 py-3.5 sm:px-5">
          <h2 id="import-title" className="text-lg font-bold text-[#0f1d33]">Import leads</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="Close" className="rounded-md p-1.5 text-[#5a6a82] hover:bg-[#f3f5f8] hover:text-[#0f1d33] disabled:opacity-50"><X className="h-5 w-5" /></button>
        </div>

        <div className="space-y-4 overflow-y-auto px-4 py-4 text-sm text-[#0f1d33] sm:px-5">
          <input ref={input} type="file" accept=".xlsx,.xls,.csv" aria-label="Excel or CSV file" onChange={(e) => open(e.target.files?.[0])} className="hidden" />

          {!review && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => input.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); open(e.dataTransfer.files[0]) }}
                className={`flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-9 text-center transition-colors ${dragging ? 'border-[#1e3a5f] bg-[#f0f4f9]' : 'border-[#d6e0ee] hover:bg-[#f7f8fa]'}`}
              >
                {reading ? <Loader2 className="h-7 w-7 animate-spin text-[#1e3a5f]" /> : <FileSpreadsheet className="h-7 w-7 text-[#1e3a5f]" />}
                <span className="font-semibold">{reading ? 'Checking the file…' : 'Choose an Excel or CSV file'}</span>
                <span className="text-xs text-[#5a6a82]">{reading ? 'Nothing is saved yet.' : `Or drop it here. Up to ${IMPORT_MAX_ROWS} leads and ${IMPORT_MAX_FILE_MB} MB.`}</span>
              </button>
              <div className="space-y-1.5 text-[#5a6a82]">
                <p>The first row needs headings. <b className="text-[#0f1d33]">Name</b> and <b className="text-[#0f1d33]">Phone</b> (or Email) are needed. Project, Location, Source, Status, Notes and Date are optional.</p>
                <p>You can also use an Excel or CSV file made with Export. <a href={TEMPLATE} download="leads-import-template.csv" className="font-semibold text-[#1e3a5f] underline">Download an empty template</a></p>
              </div>
            </>
          )}

          {review && (
            <>
              <div className="flex items-center justify-between gap-3 rounded-lg border border-[#e8ecf2] px-3 py-2.5">
                <span className="flex min-w-0 items-center gap-2"><FileSpreadsheet className="h-4 w-4 shrink-0 text-[#5a6a82]" /><span className="truncate font-medium">{review.fileName}</span></span>
                <button type="button" disabled={busy} onClick={() => input.current?.click()} className="shrink-0 font-semibold text-[#1e3a5f] underline disabled:opacity-50">Change file</button>
              </div>

              <div className={`rounded-lg border p-3 ${review.leads.length ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-orange-200 bg-orange-50 text-orange-800'}`}>
                <p className="flex items-center gap-2 font-semibold">
                  {review.leads.length ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertTriangle className="h-4 w-4 shrink-0" />}
                  {review.leads.length ? `${plural(review.leads.length)} will be added` : 'There is nothing new to add from this file'}
                </p>
              </div>

              {review.leads.length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-[#e8ecf2]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f7f8fa] text-[#5a6a82]"><tr>{['Name', 'Contact', 'Project', 'Status'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
                    <tbody className="divide-y divide-[#e8ecf2]">
                      {review.leads.slice(0, 5).map((l) => (
                        <tr key={leadIdentity(l)}>
                          <td className="px-3 py-2 font-medium">{l.name}</td>
                          <td className="break-all px-3 py-2">{l.phone || l.email}</td>
                          <td className="px-3 py-2">{l.project || '–'}</td>
                          <td className="px-3 py-2">{statuses.find((s) => s.key === l.status)?.name || 'New'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {review.leads.length > 5 && <p className="border-t border-[#e8ecf2] px-3 py-2 text-xs text-[#5a6a82]">and {review.leads.length - 5} more</p>}
                </div>
              )}

              {review.leads.length > 0 && review.noSource > 0 && (
                <div>
                  <p className="mb-1.5 font-semibold">Source for {review.noSource === review.leads.length ? 'these leads' : `the ${plural(review.noSource)} without one`}</p>
                  <CrmSelect value={source} onChange={setSource} options={sourceOptions} ariaLabel="Source" disabled={busy} />
                </div>
              )}

              {skipped > 0 && (
                <div>
                  <p className="mb-1 font-semibold">{skipped} will be skipped</p>
                  <ul className="list-disc space-y-0.5 pl-5 text-[#5a6a82]">
                    {review.existing > 0 && <li>{review.existing} already in the CRM. They stay as they are.</li>}
                    {review.repeated > 0 && <li>{review.repeated} repeated in the file. The first one is used.</li>}
                    {review.problems.length > 0 && <li>{review.problems.length} with a problem:</li>}
                  </ul>
                  {review.problems.length > 0 && (
                    <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto rounded-lg border border-orange-200 bg-orange-50 p-3 text-xs text-orange-800">
                      {review.problems.slice(0, 100).map((p) => <li key={p.line} className="break-words"><b>Row {p.line}:</b> {p.text}</li>)}
                      {review.problems.length > 100 && <li>and {review.problems.length - 100} more</li>}
                    </ul>
                  )}
                </div>
              )}

              {review.leads.length > 0 && (review.badStatuses.length > 0 || review.badDates > 0 || review.unusedHeadings.length > 0 || review.hasAgents) && (
                <div>
                  <p className="mb-1 font-semibold">Good to know</p>
                  <ul className="list-disc space-y-0.5 break-words pl-5 text-[#5a6a82]">
                    {review.badStatuses.length > 0 && <li>Saved as New, because we don’t have this status: {review.badStatuses.slice(0, 5).join(', ')}{review.badStatuses.length > 5 && ` and ${review.badStatuses.length - 5} more`}</li>}
                    {review.badDates > 0 && <li>{plural(review.badDates)} will get today’s date, because the date in the file was not clear or is in the future.</li>}
                    {review.unusedHeadings.length > 0 && <li>Columns not imported: {review.unusedHeadings.join(', ')}</li>}
                    {review.hasAgents && <li>{canAssign ? 'Leads with an agent’s name go to that agent, if the name is the same as in Modules → Agent Names.' : 'The agent column is not imported. Only the Super Admin can give leads to agents.'}</li>}
                  </ul>
                </div>
              )}
            </>
          )}

          {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
        </div>

        {review && (
          <div className="flex items-center justify-end gap-2 border-t border-[#e8ecf2] px-4 py-3.5 sm:px-5">
            <button type="button" onClick={onClose} disabled={busy} className="rounded-lg px-4 py-2 text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] disabled:opacity-50">Cancel</button>
            <button type="button" onClick={save} disabled={busy || !review.leads.length} className="inline-flex items-center justify-center rounded-lg bg-[#1e3a5f] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0f1d33] disabled:opacity-50">
              {progress !== null ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Upload className="mr-2 h-4 w-4" />}
              <span aria-live="polite">{progress !== null ? `Importing ${progress} of ${review.leads.length}` : `Import ${plural(review.leads.length)}`}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
