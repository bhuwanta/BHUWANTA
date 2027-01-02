'use client'

import { useState, useMemo, useEffect, useCallback } from 'react'
import { Plus, Edit2, Trash2, X, Search, Globe, FilterX, Download, MessageCircle, Megaphone, Settings, Upload, ArrowUp, ArrowDown, ArrowUpDown, Check, AlertTriangle, Loader2, ChevronLeft, ChevronRight, ChevronDown, NotebookPen, Phone, PhoneIncoming, Play, SlidersHorizontal, UserPlus } from 'lucide-react'


import { createClient } from '@/lib/supabase/client'
import { canonicalPhoneNumber } from '@/lib/phone-input'
import FollowUpButton from '@/components/FollowUpButton'
import FollowUpDialog from '@/components/FollowUpDialog'
import CallDialog from '@/components/calls/CallDialog'
import CallHistoryDialog from '@/components/calls/CallHistoryDialog'
import LeadNotesDialog from '@/components/LeadNotesDialog'
import MyPhone from '@/components/calls/MyPhone'
import DownloadApp from '@/components/calls/DownloadApp'
import { getCallSummaries, getLeadCalls, type LeadCallSummary } from './call-actions'
import { getNoteSummaries } from './note-actions'
import { noteDateTime, type LeadNoteSummary } from '@/lib/lead-notes'
import WhatsAppChatTimeline from '@/components/WhatsAppChatTimeline'
import { formatFollowUpShort, isFollowUpActivity } from '@/lib/lead-follow-up'
import { leadInteractions } from '@/lib/lead-activity'
import { leadMatchesSource, leadOrigin } from '@/lib/lead-sources'
import { AGENT_LEAD_SOURCE } from '@/lib/agent-lead'
import CrmSelect from '@/components/ui/CrmSelect'
import { getLeadFormOptions } from './lead-form-options'
import { normalizeIndianPhoneInput } from '@/lib/phone-input'
import { createLead, updateLead, deleteLead, deleteMultipleLeads, updateLeadStatus, getLeadActivities, getLeadOrigins, getLeads } from './actions'
import { useRouter } from 'next/navigation'
import { useRef } from 'react'
import { toast } from 'sonner'
import ExportLeadsModal from './components/ExportLeadsModal'
import ImportLeadsDialog from './components/ImportLeadsDialog'
import AssignLeadsDialog from './components/AssignLeadsDialog'
import { getLeadAssignments, type Assignee } from './assign-actions'

/** Who the lead came through: an agent (lead form) or the name typed on the website form. Not shown when that agent also has the lead. */
const broughtBy = (lead: any, assigned: { name: string }[] = []) =>
  !lead.referred_by || assigned.some((a) => a.name === lead.referred_by) ? null : `${lead.source_page === AGENT_LEAD_SOURCE ? 'Brought by' : 'Referred by'}: ${lead.referred_by}`

const LeadInteractions = ({ lead }: { lead: { created_at: string; last_active_at?: string | null } }) => {
  const { first, last } = leadInteractions(lead)
  return (
    <dl className="text-xs text-[#5a6a82]">
      <dt>First interaction</dt>
      <dd className="font-medium text-[#0f1d33]">{first}</dd>
      {last && <><dt className="mt-1">Last interaction</dt><dd className="font-semibold text-emerald-700">{last}</dd></>}
    </dl>
  )
}

const FacebookIcon = (props: any) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>
  </svg>
)

const InstagramIcon = (props: any) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <rect width="20" height="20" x="2" y="2" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" x2="17.51" y1="6.5" y2="6.5"/>
  </svg>
)

const SourceBadge = ({ source }: { source: string }) => {
  if (!source) return <span className="inline-flex items-center rounded-full bg-[#f3f5f8] px-2.5 py-0.5 text-[10px] font-medium text-[#1e3a5f]">contact</span>;
  
  if (source.startsWith('Meta:')) {
    const parts = source.split(' | ');
    return (
      <div className="flex flex-col gap-1 items-start">
        {parts.map((part, index) => {
          if (part.startsWith('Meta:')) {
            const raw = part.replace('Meta:', '').trim();
            const match = raw.match(/^(.*?)\s+\((.*?)\)$/);
            
            if (match) {
              const name = match[1];
              const id = match[2];
              return (
                <div key={index} className="flex flex-col gap-1 items-start">
                  <span className="inline-flex items-center rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 border border-blue-200 max-w-[180px] sm:max-w-xs truncate" title={name}>
                    <FacebookIcon className="w-3 h-3 mr-1 flex-shrink-0" />
                    <span className="truncate">Form: {name}</span>
                  </span>
                  <span className="inline-flex items-center rounded bg-slate-50 px-1.5 py-0.5 text-[9px] font-medium text-slate-500 border border-slate-200 max-w-[180px] sm:max-w-xs truncate" title={id}>
                    <span className="truncate">ID: {id}</span>
                  </span>
                </div>
              );
            }

            return (
              <span key={index} className="inline-flex items-center rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-medium text-blue-700 border border-blue-200 max-w-[180px] sm:max-w-xs truncate" title={part}>
                <FacebookIcon className="w-3 h-3 mr-1 flex-shrink-0" />
                <span className="truncate">Form: {raw}</span>
              </span>
            );
          }
          if (part.startsWith('Campaign:')) {
            return (
              <span key={index} className="inline-flex items-center rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 border border-indigo-200 max-w-[180px] sm:max-w-xs truncate" title={part}>
                <Megaphone className="w-3 h-3 mr-1 flex-shrink-0" />
                <span className="truncate">{part.replace('Campaign:', 'Cmp:').trim()}</span>
              </span>
            );
          }
          if (part.startsWith('Ad:')) {
            return (
              <span key={index} className="inline-flex items-center rounded bg-purple-50 px-1.5 py-0.5 text-[10px] font-medium text-purple-700 border border-purple-200 max-w-[180px] sm:max-w-xs truncate" title={part}>
                <span className="truncate">{part.trim()}</span>
              </span>
            );
          }
          return (
            <span key={index} className="inline-flex items-center rounded bg-[#f3f5f8] px-1.5 py-0.5 text-[10px] font-medium text-[#1e3a5f] max-w-[180px] sm:max-w-xs truncate">
              {part.trim()}
            </span>
          );
        })}
      </div>
    );
  }
  
  return (
    <span className="inline-flex items-center rounded-lg bg-[#f3f5f8] px-2.5 py-0.5 text-[10px] font-medium text-[#1e3a5f] max-lg:text-[11px] lg:rounded-full">
      {source}
    </span>
  );
};

export default function LeadsClient({ 
  initialLeads, 
  totalCount = 0, 
  userRole = 'Admin',
  initialStatuses = [],
  initialSources = [],
  source,
  canEdit = false,
  canViewWhatsapp = false,
  canListen = false,
  canManageRecordings = false,
  userId = '',
  ownLeadsOnly = false,
  assignees = []
}: { 
  initialLeads: any[]
  totalCount?: number
  userRole?: string
  initialStatuses?: any[]
  /** Leads → Edit Access: add, edit, change status and follow ups. Deleting stays Super Admin only. */
  canEdit?: boolean
  canViewWhatsapp?: boolean
  /** Call Recordings → View: play recordings here */
  canListen?: boolean
  /** Call Recordings → Edit: also download and delete them */
  canManageRecordings?: boolean
  userId?: string
  /** This person sees only the leads assigned to them: they call and update the status, nothing else */
  ownLeadsOnly?: boolean
  /** The agents in Modules → Agent Names, who leads can be given to. Super Admin only. */
  assignees?: Assignee[]
  initialSources?: { id: string; name: string; key: string; is_system: boolean; match_terms?: string[] }[]
  /** This page shows the leads of one source only (side menu → Leads) */
  source?: { name: string; key: string; match_terms?: string[] }
}) {
  const router = useRouter()
  const canDelete = userRole === 'Super Admin'
  /** Giving leads to agents: the Assigned to filter and field, and the Assign button */
  const canAssign = userRole === 'Super Admin'
  /** Add Lead and the Edit popup */
  const canEditDetails = canEdit && !ownLeadsOnly
  const [leads, setLeads] = useState(initialLeads)
  const [statuses, setStatuses] = useState<any[]>(initialStatuses)
  const [currentPage, setCurrentPage] = useState(1)
  const [totalLeadsCount, setTotalLeadsCount] = useState(totalCount || initialLeads.length)
  const [isPageLoading, setIsPageLoading] = useState(false)
  const pageSize = 50
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingLead, setEditingLead] = useState<any | null>(null)
  const [formOptions, setFormOptions] = useState<{ locations: string[]; projects: { name: string; location: string }[] }>({ locations: [], projects: [] })
  const [formLocation, setFormLocation] = useState('')
  const [formProject, setFormProject] = useState('')
  const [formPhone, setFormPhone] = useState('')
  const [formStatus, setFormStatus] = useState('new')
  const [formSource, setFormSource] = useState('Unassigned')
  const [formNotes, setFormNotes] = useState('')
  // The one agent the lead is with, 'keep' when it is with several, '' for nobody
  const [formAgent, setFormAgent] = useState('')
  const [formAgentBefore, setFormAgentBefore] = useState('')
  useEffect(() => { getLeadFormOptions().then(setFormOptions).catch(() => {}) }, [])
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    if (initialStatuses && initialStatuses.length > 0) {
      setStatuses(initialStatuses)
    }
  }, [initialStatuses])

  const getStatusBadgeStyle = (statusKey: string) => {
    const normalized = (statusKey || 'new').toLowerCase().trim()
    const found = statuses.find(s => s.key.toLowerCase() === normalized)
    if (found) {
      return `${found.color_bg} ${found.color_text} ${found.color_border || 'border-transparent'}`
    }
    if (normalized === 'new') return 'bg-emerald-50 text-emerald-700 border-emerald-200'
    if (normalized === 'contacted') return 'bg-blue-50 text-blue-700 border-blue-200'
    if (normalized === 'uncontacted') return 'bg-orange-50 text-orange-700 border-orange-200'
    if (normalized === 'qualified') return 'bg-purple-50 text-purple-700 border-purple-200'
    if (normalized === 'site_visit_scheduled') return 'bg-indigo-50 text-indigo-700 border-indigo-200'
    if (normalized === 'site_visit_done') return 'bg-cyan-50 text-cyan-700 border-cyan-200'
    if (normalized === 'negotiation') return 'bg-amber-50 text-amber-700 border-amber-200'
    if (normalized === 'booked') return 'bg-teal-50 text-teal-700 border-teal-200'
    if (normalized === 'rejected') return 'bg-red-50 text-red-700 border-red-200'
    if (normalized === 'closed') return 'bg-slate-100 text-slate-700 border-slate-200'
    return 'bg-[#f3f5f8] text-[#1e3a5f]'
  }

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > Math.ceil(totalLeadsCount / pageSize)) return;
    setCurrentPage(newPage);
    // Phones and tablets scroll the whole page, so start the new page of leads from its top
    if (window.matchMedia('(max-width: 1023px)').matches) listRef.current?.scrollIntoView({ block: 'start' });
  };
  const listRef = useRef<HTMLDivElement>(null)
  const [isFiltersOpen, setIsFiltersOpen] = useState(false)
  const [selectedStatus, setSelectedStatus] = useState<string>('all')
  const [selectedSources, setSelectedSources] = useState<string[]>([])
  // On a source's own page: the form or page inside that source, '' for all
  const [selectedOrigin, setSelectedOrigin] = useState('')
  const [origins, setOrigins] = useState<{ value: string; label: string; count: number }[]>([])
  const sourceKey = source?.key
  const sourceName = source?.name
  const originTitle = sourceKey === 'meta' ? 'Form' : 'Came from'
  const originName = origins.find((o) => o.value === selectedOrigin)?.label || ''
  /** Whether a lead that just arrived belongs on this page */
  const belongsHere = useRef<(lead: any) => boolean>(() => true)
  useEffect(() => { belongsHere.current = (lead) => !source || (leadMatchesSource(lead, source) && (!selectedOrigin || leadOrigin(lead, source.name) === selectedOrigin)) }, [source, selectedOrigin])
  // Who the lead is assigned to: an agent's id, 'none' for nobody, '' for everyone
  const [selectedAssignee, setSelectedAssignee] = useState('')
  const selectedAssigneeRef = useRef('')
  useEffect(() => { selectedAssigneeRef.current = selectedAssignee }, [selectedAssignee])
  const [isAssignOpen, setIsAssignOpen] = useState(false)
  const [assignedTo, setAssignedTo] = useState<Record<string, { id: string; name: string }[]>>({})
  /** Goes up when leads were assigned, to load the list again */
  const [reload, setReload] = useState(0)
  const [dateFilterType, setDateFilterType] = useState<'single' | 'range'>('single')
  const [startDate, setStartDate] = useState<string>('')
  const [endDate, setEndDate] = useState<string>('')
  const [isExportModalOpen, setIsExportModalOpen] = useState(false)
  const [isImportOpen, setIsImportOpen] = useState(false)
  const closeImport = useCallback(() => setIsImportOpen(false), [])
  
  // WhatsApp History State
  const [isWhatsappHistoryOpen, setIsWhatsappHistoryOpen] = useState(false)
  const [whatsappLead, setWhatsappLead] = useState<any | null>(null)
  // Follow ups are separate from status: the Follow up button opens this popup
  const [followUpLead, setFollowUpLead] = useState<any | null>(null)
  // Click to call: the call popup, the call history popup and the "My phone" popup
  const [callLead, setCallLead] = useState<any | null>(null)
  const [callsLead, setCallsLead] = useState<any | null>(null)
  const [isPhoneOpen, setIsPhoneOpen] = useState(false)
  const [callSummaries, setCallSummaries] = useState<Record<string, LeadCallSummary>>({})
  const [whatsappActivities, setWhatsappActivities] = useState<any[]>([])
  const [isLoadingActivities, setIsLoadingActivities] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)

  // Delete Confirmation Modals State
  const [leadToDelete, setLeadToDelete] = useState<any | null>(null)
  const [isDeletingLead, setIsDeletingLead] = useState(false)
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false)
  const [isBulkDeleting, setIsBulkDeleting] = useState(false)

  useEffect(() => {
    if (isWhatsappHistoryOpen && whatsappLead && !isLoadingActivities && whatsappActivities.length > 0) {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
      }, 80)
    }
  }, [isWhatsappHistoryOpen, whatsappLead, isLoadingActivities, whatsappActivities])
  
  // Bulk Selection State
  // Bulk Selection State
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([])
  
  
  // Mutex refs to synchronously prevent double clicks
  const isSubmittingLeadRef = useRef(false)
  const isDeletingLeadRef = useRef(false)
  const isBulkDeletingRef = useRef(false)
  const isExportingCsvRef = useRef(false)
  
  // Sort State
  type SortField = 'last_active_at' | 'name' | 'source_page' | 'status'
  const [sortField, setSortField] = useState<SortField>('last_active_at')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')

  useEffect(() => {
    const supabase = createClient()
    // An import adds hundreds of leads at once. Show them together, and keep the page at its size.
    let arrived: any[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    const showArrived = () => {
      const fresh = arrived
      arrived = []
      timer = undefined
      setLeads((currentLeads) => {
        // One agent's list must not pick up a lead that may not be theirs
        if (selectedAssigneeRef.current) return currentLeads
        // Prevent duplicates if local state was updated optimistically
        const added = fresh.filter((lead) => belongsHere.current(lead) && !currentLeads.some(l => l.id === lead.id))
        return added.length ? [...added, ...currentLeads].slice(0, Math.max(pageSize, currentLeads.length)) : currentLeads
      })
    }
    
    // Subscribe to all changes in the leads table
    const channel = supabase.channel('leads_changes')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'leads' }, (payload) => {
        arrived.unshift(payload.new)
        timer ??= setTimeout(showArrived, 1000)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'leads' }, (payload) => {
        arrived = arrived.map(lead => lead.id === payload.new.id ? payload.new : lead)
        setLeads((currentLeads) => currentLeads.map(lead => lead.id === payload.new.id ? payload.new : lead))
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'leads' }, (payload) => {
        arrived = arrived.filter(lead => lead.id !== payload.old.id)
        setLeads((currentLeads) => currentLeads.filter(lead => lead.id !== payload.old.id))
        setSelectedLeadIds((currentIds) => currentIds.filter(id => id !== payload.old.id))
      })
      .subscribe()

    return () => {
      clearTimeout(timer)
      supabase.removeChannel(channel)
    }
  }, [])

  // Leads given to this person appear on their open page. Many can arrive at once, so load the list once.
  useEffect(() => {
    if (!ownLeadsOnly || !userId) return
    const supabase = createClient()
    let timer: ReturnType<typeof setTimeout>
    const channel = supabase.channel('my_assigned_leads')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lead_assignments', filter: `user_id=eq.${userId}` }, () => {
        clearTimeout(timer)
        timer = setTimeout(() => setReload((n) => n + 1), 1000)
      })
      .subscribe()
    return () => { clearTimeout(timer); supabase.removeChannel(channel) }
  }, [ownLeadsOnly, userId])

  const toggleSourceFilter = (source: string) => {
    setSelectedSources(prev => 
      prev.includes(source) 
        ? prev.filter(s => s !== source)
        : [...prev, source]
    )
  }

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')
    } else {
      setSortField(field)
      setSortOrder('asc')
    }
  }

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 ml-1 text-[#5a6a82] opacity-50" />
    return sortOrder === 'asc' 
      ? <ArrowUp className="w-3 h-3 ml-1 text-[#1e3a5f]" />
      : <ArrowDown className="w-3 h-3 ml-1 text-[#1e3a5f]" />
  }

  const openAddModal = () => {
    setEditingLead(null)
    setFormLocation(''); setFormProject(''); setFormPhone(''); setFormNotes(''); setFormAgent(''); setFormAgentBefore(''); setFormStatus('new'); setFormSource(source?.name || 'Unassigned')
    setError('')
    setIsModalOpen(true)
  }

  const openEditModal = (lead: any) => {
    setEditingLead(lead)
    setFormLocation(lead.location || ''); setFormProject(lead.project || ''); setFormStatus(lead.status || 'new'); setFormSource(lead.source_page || 'Unassigned')
    // A number from another country keeps its whole code; cutting it to 10 digits would break it
    const phone = String(lead.phone || '').trim()
    setFormPhone(/^\+(?!91)/.test(phone) ? `+${phone.replace(/\D/g, '')}` : normalizeIndianPhoneInput(phone).slice(-10)); setFormNotes(lead.message || '')
    const mine = assignedTo[lead.id] || []
    const agent = mine.length > 1 ? 'keep' : mine[0]?.id || ''
    setFormAgent(agent); setFormAgentBefore(agent)
    setError('')
    setIsModalOpen(true)
  }

  const closeModal = () => {
    setIsModalOpen(false)
    setEditingLead(null)
  }

  // The message (WhatsApp History) icon in Actions appears on every lead with a WhatsApp chat, whatever its source
  const hasWhatsappHistory = (lead: any) => !!lead.whatsapp_at || /whatsapp/i.test(lead.source_page || '')

  // Call counts for the leads on screen. Ids only, so a status change does not load them again.
  const leadIdsOnScreen = leads.map((l: any) => l.id).join(',')
  const loadCallSummaries = useCallback(async () => {
    if (!leadIdsOnScreen) { setCallSummaries({}); return }
    try { setCallSummaries(await getCallSummaries(leadIdsOnScreen.split(','))) } catch { /* the list still works without counts */ }
  }, [leadIdsOnScreen])
  useEffect(() => { loadCallSummaries() }, [loadCallSummaries])

  // Notes of the leads on screen: how many, and the newest one
  const [noteSummaries, setNoteSummaries] = useState<Record<string, LeadNoteSummary>>({})
  const [notesLead, setNotesLead] = useState<any>(null)
  const loadNoteSummaries = useCallback(async () => {
    if (!leadIdsOnScreen) { setNoteSummaries({}); return }
    try { setNoteSummaries(await getNoteSummaries(leadIdsOnScreen.split(','))) } catch { /* the list still works without counts */ }
  }, [leadIdsOnScreen])
  useEffect(() => { loadNoteSummaries() }, [loadNoteSummaries])
  const closeNotes = useCallback(() => setNotesLead(null), [])

  // Who has the leads on screen
  useEffect(() => {
    if (ownLeadsOnly || !leadIdsOnScreen) return
    let stale = false
    getLeadAssignments(leadIdsOnScreen.split(',')).then((names) => { if (!stale) setAssignedTo(names) }).catch(() => {})
    return () => { stale = true }
  }, [ownLeadsOnly, leadIdsOnScreen, reload])

  const applyFollowUp = (leadId: string, state: { follow_up_at: string | null; follow_up_note: string | null }) =>
    setLeads((current) => current.map((l: any) => (l.id === leadId ? { ...l, ...state } : l)))
  const closeCall = useCallback(() => { setCallLead(null); loadCallSummaries(); loadNoteSummaries() }, [loadCallSummaries, loadNoteSummaries])
  const closeCalls = useCallback(() => setCallsLead(null), [])
  const callsLeadId = callsLead?.id
  const loadLeadCalls = useCallback(() => getLeadCalls(callsLeadId), [callsLeadId])

  const callButton = (lead: any, size: 'sm' | 'md') => canEdit && (
    <button
      type="button"
      onClick={() => setCallLead(lead)}
      disabled={!canonicalPhoneNumber(lead.phone || '')}
      title={canonicalPhoneNumber(lead.phone || '') ? 'Call from your phone' : 'No valid phone number'}
      className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40 ${size === 'md' ? 'min-h-[40px] px-3' : 'min-h-[30px] px-2.5'}`}
    >
      <Phone className="h-3.5 w-3.5 shrink-0" /> Call
    </button>
  )

  /** "Play (3)" for people who may listen, "Calls (3)" for everyone else. Orange = a call of mine has no note yet. */
  const callsButton = (lead: any, size: 'sm' | 'md') => {
    const s = callSummaries[lead.id]
    if (!s) return null
    const play = canListen && s.recordings > 0
    return (
      <button
        type="button"
        onClick={() => setCallsLead(lead)}
        title={s.needsNote ? 'Add a note to your call' : play ? 'Play recordings' : 'Call history'}
        className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border text-xs font-semibold transition-colors ${size === 'md' ? 'min-h-[40px] px-3' : 'min-h-[30px] px-2.5'} ${s.needsNote ? 'border-orange-200 bg-orange-50 text-orange-700' : 'border-[#d6e0ee] bg-[#f3f6fb] text-[#1e3a5f] hover:bg-[#e8ecf2]'}`}
      >
        {play ? <Play className="h-3.5 w-3.5 shrink-0" /> : <Phone className="h-3.5 w-3.5 shrink-0" />}
        {s.needsNote ? 'Add call note' : play ? `Play (${s.recordings})` : `Calls (${s.calls})`}
      </button>
    )
  }

  /** Every lead has it. With notes it shows how many, and the newest one on hover. */
  const notesButton = (lead: any, size: 'sm' | 'md') => {
    const s = noteSummaries[lead.id]
    return (
      <button
        type="button"
        onClick={() => setNotesLead(lead)}
        title={s ? `${s.latest.text}\n${s.latest.by}, ${noteDateTime(s.latest.at)}` : canEdit ? 'Add a note' : 'Notes'}
        aria-label={`Notes of ${lead.name || 'this lead'}${s ? ` (${s.count})` : ''}`}
        className={`inline-flex cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-full border text-xs font-semibold transition-colors ${size === 'md' ? 'min-h-10 px-3' : 'min-h-[30px] px-2.5'} ${s ? 'border-[#c4a55a]/40 bg-[#c4a55a]/10 text-[#7a6023] hover:bg-[#c4a55a]/20' : 'border-[#d6e0ee] bg-white text-[#1e3a5f] hover:bg-[#f3f5f8]'}`}
      >
        <NotebookPen className="h-3.5 w-3.5 shrink-0" /> {s ? `Notes (${s.count})` : 'Notes'}
      </button>
    )
  }


  const openWhatsappHistory = async (lead: any) => {
    setWhatsappLead(lead)
    setIsWhatsappHistoryOpen(true)
    setIsLoadingActivities(true)
    const { data } = await getLeadActivities(lead.id)
    // Follow-up notes live in the Follow up → History tab, not in the message history
    setWhatsappActivities((data || []).filter((a: any) => !isFollowUpActivity(a.activity_type)))
    setIsLoadingActivities(false)
  }

  const closeWhatsappHistory = () => {
    setIsWhatsappHistoryOpen(false)
    setWhatsappLead(null)
    setWhatsappActivities([])
  }

  // Global Escape key listener to close modals
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (leadToDelete) setLeadToDelete(null)
        if (isBulkDeleteModalOpen) setIsBulkDeleteModalOpen(false)
        if (isModalOpen) closeModal()
        if (isWhatsappHistoryOpen) closeWhatsappHistory()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [leadToDelete, isBulkDeleteModalOpen, isModalOpen, isWhatsappHistoryOpen])

  // Prevent background scrolling when modal overlays are active
  useEffect(() => {
    const anyModalOpen = Boolean(leadToDelete || isBulkDeleteModalOpen || isModalOpen || isWhatsappHistoryOpen)
    if (anyModalOpen) {
      const orig = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = orig
      }
    }
  }, [leadToDelete, isBulkDeleteModalOpen, isModalOpen, isWhatsappHistoryOpen])

  const toggleSelectAll = () => {
    if (selectedLeadIds.length === filteredLeads.length && filteredLeads.length > 0) {
      setSelectedLeadIds([])
    } else {
      setSelectedLeadIds(filteredLeads.map((l: any) => l.id))
    }
  }

  const toggleSelect = (id: string) => {
    if (selectedLeadIds.includes(id)) {
      setSelectedLeadIds(selectedLeadIds.filter(leadId => leadId !== id))
    } else {
      setSelectedLeadIds([...selectedLeadIds, id])
    }
  }

  const handleBulkDelete = () => {
    if (selectedLeadIds.length === 0) return
    setIsBulkDeleteModalOpen(true)
  }

  const confirmBulkDelete = async () => {
    if (isBulkDeletingRef.current) return
    if (selectedLeadIds.length === 0) return
    isBulkDeletingRef.current = true
    setIsBulkDeleting(true)
    try {
      const result = await deleteMultipleLeads(selectedLeadIds)
      if (result.error) {
        toast.error(result.error)
      } else {
        const count = selectedLeadIds.length
        setLeads(leads.filter(l => !selectedLeadIds.includes(l.id)))
        setSelectedLeadIds([])
        setIsBulkDeleteModalOpen(false)
        toast.success(`Successfully deleted ${count} leads`)
        router.refresh()
      }
    } catch {
      toast.error('Failed to delete leads.')
    } finally {
      isBulkDeletingRef.current = false
      setIsBulkDeleting(false)
    }
  }

  const exportToCSV = () => {
    if (isExportingCsvRef.current) return
    isExportingCsvRef.current = true
    try {
      const leadsToExport = filteredLeads;
      if (!leadsToExport || leadsToExport.length === 0) {
        alert('No leads to export');
        return;
      }

      const headers = ['Date', 'Name', 'Email', 'Phone', 'Source', 'Project', 'Enquiry Type', 'Property Interest', 'Location', 'Status', 'Message'];
      const csvRows = [headers.join(',')];

      for (const lead of leadsToExport) {
        const values = [
          `"${new Date(lead.created_at).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })} ${new Date(lead.created_at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}"`,
          `"${(lead.name || '').replace(/"/g, '""')}"`,
          `"${(lead.email || '').replace(/"/g, '""')}"`,
          `"${(lead.phone || '').replace(/"/g, '""')}"`,
          `"${(lead.source_page || 'contact').replace(/"/g, '""')}"`,
          `"${(lead.project || '').replace(/"/g, '""')}"`,
          `"${(lead.enquiry_type || '').replace(/"/g, '""')}"`,
          `"${(lead.property_interest || '').replace(/"/g, '""')}"`,
          `"${(lead.location || '').replace(/"/g, '""')}"`,
          `"${(lead.status || 'new').replace(/"/g, '""')}"`,
          `"${(lead.message || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`
        ];
        csvRows.push(values.join(','));
      }

      const csvContent = csvRows.join('\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `leads_export_${new Date().toISOString().split('T')[0]}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setTimeout(() => {
        isExportingCsvRef.current = false
      }, 500)
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isSubmittingLeadRef.current) return
    isSubmittingLeadRef.current = true
    setIsLoading(true)
    setError('')

    const formData = new FormData(e.currentTarget)
    // Sent only when changed, so saving a note does not touch who has the lead
    const agentChanged = canAssign && formAgent !== formAgentBefore
    if (agentChanged) formData.set('agent', formAgent)
    
    try {
      let result;
      if (editingLead) {
        result = await updateLead(editingLead.id, formData)
      } else {
        result = await createLead(formData)
      }

      if (result.error) {
        setError(result.error)
      } else {
        if ('warning' in result && result.warning) toast.error(String(result.warning))
        if (agentChanged) setReload((n) => n + 1)
        router.refresh()
        if (result.data) {
          if (editingLead) {
            setLeads(leads.map(l => l.id === editingLead.id ? result.data[0] : l))
          } else {
            if (belongsHere.current(result.data[0])) setLeads([result.data[0], ...leads])
          }
        }
        closeModal()
      }
    } catch (err) {
      setError('An unexpected error occurred.')
    } finally {
      isSubmittingLeadRef.current = false
      setIsLoading(false)
    }
  }

  const handleDelete = (lead: any) => {
    setLeadToDelete(lead)
  }

  const confirmDeleteLead = async () => {
    if (!leadToDelete) return
    if (isDeletingLeadRef.current) return
    isDeletingLeadRef.current = true
    setIsDeletingLead(true)
    try {
      const result = await deleteLead(leadToDelete.id)
      if (result.error) {
        toast.error(result.error)
      } else {
        setLeads(leads.filter(l => l.id !== leadToDelete.id))
        setSelectedLeadIds(selectedLeadIds.filter(leadId => leadId !== leadToDelete.id))
        toast.success(`Deleted lead "${leadToDelete.name || 'Lead'}"`)
        setLeadToDelete(null)
        router.refresh()
      }
    } catch {
      toast.error('Failed to delete lead.')
    } finally {
      isDeletingLeadRef.current = false
      setIsDeletingLead(false)
    }
  }

  /** Shows a new status on this lead and on its other enquiries with the same number */
  const showStatus = (id: string, newStatus: string) => {
    const targetLead = leads.find(l => l.id === id)
    const canonicalPhone = canonicalPhoneNumber(targetLead?.phone || '')

    // Compare complete identities, including historically formatted phone values.
    setLeads(prevLeads => prevLeads.map(l => {
      // A new status also answers a waiting callback request (the database does the same).
      const changed = { ...l, status: newStatus, callback_requested_at: (l.status || 'new') === newStatus ? l.callback_requested_at : null }
      if (l.id === id) return changed
      if (canonicalPhone && canonicalPhoneNumber(l.phone || '') === canonicalPhone) {
        return changed
      }
      return l
    }))
  }

  const handleStatusChange = async (id: string, newStatus: string) => {
    try {
      showStatus(id, newStatus)
      const result = await updateLeadStatus(id, newStatus)
      if (result.error) {
        toast.error('Failed to update status', { description: result.error })
        router.refresh()
      } else {
        const statusObj = statuses.find(s => s.key === newStatus)
        const statusDisplayName = statusObj?.name || newStatus

        if (result.syncedCount && result.syncedCount > 1) {
          toast.success(`Updated to "${statusDisplayName}"`, {
            description: `Synced across ${result.syncedCount} inquiries for ${result.name || 'lead'} (${result.phone || ''}).`
          })
        } else {
          toast.success(`Lead status updated to "${statusDisplayName}"`)
        }
        router.refresh()
      }
    } catch (err: any) {
      toast.error('Failed to update status', { description: err?.message || 'Please try again.' })
    }
  }

  // Debounce search query
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState(searchQuery);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const closeAssign = useCallback(() => setIsAssignOpen(false), [])

  const currentFilters = () => ({
    searchQuery: debouncedSearchQuery,
    sources: source ? [source.key] : selectedSources,
    origin: selectedOrigin || undefined,
    assignee: selectedAssignee || undefined,
    status: selectedStatus,
    startDate,
    endDate: dateFilterType === 'single' && startDate ? startDate : endDate, // getLeads will set this to 23:59:59
    sortField,
    sortOrder
  })

  /** Every lead matching the filters, over all pages, in the order shown. Fails rather than returning only a part. */
  const loadList = async (): Promise<any[]> => {
    const all = new Map<string, any>()
    let total = totalLeadsCount
    for (let page = 1; all.size < total; page++) {
      const { data, count } = await getLeads(page, 500, currentFilters())
      if (!data?.length) break
      // A lead that arrives meanwhile moves the others along, so one can come twice
      data.forEach((l: any) => all.set(l.id, l))
      total = count
    }
    if (all.size < total) throw new Error('The list did not load completely')
    return [...all.values()]
  }
  const loadListIds = async () => (await loadList()).map((l) => l.id)

  // Fetch leads on filter/page change
  useEffect(() => {
    const fetchFilteredLeads = async () => {
      setIsPageLoading(true);
      try {
        const res = await getLeads(currentPage, pageSize, currentFilters());
        setLeads(res.data);
        setTotalLeadsCount(res.count);
        setSelectedLeadIds([]);
      } catch (err) {
        console.error('Error fetching filtered leads:', err);
      } finally {
        setIsPageLoading(false);
      }
    };

    fetchFilteredLeads();
  }, [reload, currentPage, debouncedSearchQuery, selectedSources, selectedOrigin, selectedAssignee, selectedStatus, startDate, endDate, dateFilterType, sortField, sortOrder]);

  // Reset to page 1 when filters change (but not when page changes)
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearchQuery, selectedSources, selectedOrigin, selectedAssignee, selectedStatus, startDate, endDate, dateFilterType, sortField, sortOrder]);

  const assigneeLabel = selectedAssignee === 'none' ? 'Not assigned' : `Assigned to: ${assignees.find((p) => p.id === selectedAssignee)?.name || ''}`
  // The forms and pages this source's leads came from
  useEffect(() => {
    if (!sourceKey || !sourceName) return
    let stale = false
    getLeadOrigins(sourceKey, sourceName).then((list) => { if (!stale) setOrigins(list) }).catch(() => { /* the other filters still work */ })
    return () => { stale = true }
  }, [sourceKey, sourceName, reload])

  const activeFilterCount = (selectedOrigin ? 1 : 0) + (selectedStatus !== 'all' ? 1 : 0) + (selectedSources.length > 0 ? 1 : 0) + (selectedAssignee ? 1 : 0) + (startDate || endDate ? 1 : 0)
  const filteredLeads = leads; // We now use the server-filtered leads directly


  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-[#0f1d33]">{source ? source.name : 'Leads'}</h1>
          <p className="mt-2 text-sm text-[#5a6a82]">
            {ownLeadsOnly ? `${source ? `${source.name} leads` : 'Leads'} assigned to you. Call them and update the status.` : source ? `Only the leads that came from ${source.key === 'unassigned' ? 'no known source' : source.name}.` : 'Manage and view your leads from all sources.'}
          </p>
        </div>
        <div className="grid w-full grid-cols-2 items-stretch gap-2 max-sm:[&>:last-child:nth-child(odd)]:col-span-2 max-sm:[&>a]:min-h-11 max-sm:[&>button]:min-h-11 max-sm:[&>a]:px-2 max-sm:[&>button]:px-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
          {selectedLeadIds.length > 0 && canAssign && (
            <button
              type="button"
              onClick={() => setIsAssignOpen(true)}
              className="inline-flex items-center w-full sm:w-auto justify-center rounded-lg bg-[#1e3a5f] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0f1d33] transition-colors"
            >
              <UserPlus className="mr-2 h-4 w-4" />
              Assign ({selectedLeadIds.length})
            </button>
          )}

          {selectedLeadIds.length > 0 && canDelete && (
            <button
              onClick={handleBulkDelete}
              className="inline-flex items-center w-full sm:w-auto justify-center rounded-lg bg-red-50 px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-100 transition-colors"
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Delete Selected ({selectedLeadIds.length})
            </button>
          )}

          {canEdit && <DownloadApp />}
          {canEdit && <MyPhone open={isPhoneOpen} onOpen={() => setIsPhoneOpen(true)} onClose={() => setIsPhoneOpen(false)} />}

          {canEditDetails && (
            <button
              onClick={openAddModal}
              className="inline-flex items-center w-full sm:w-auto justify-center rounded-lg bg-gradient-to-r from-[#c4a55a] to-[#b3954c] px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-[#c4a55a]/20 hover:opacity-90 transition-opacity"
            >
              <Plus className="mr-2 h-4 w-4" />
              Add Lead
            </button>
          )}

          {canEditDetails && (
            <button
              type="button"
              onClick={() => setIsImportOpen(true)}
              title="Add leads from an Excel or CSV file"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#e8ecf2] bg-white px-4 py-2 text-sm font-semibold text-[#0f1d33] transition-colors hover:bg-[#f3f5f8] sm:w-auto"
            >
              <Upload className="h-4 w-4" />
              Import
            </button>
          )}

          {!ownLeadsOnly && <button
            type="button"
            onClick={() => setIsExportModalOpen(true)}
            className="inline-flex items-center w-full sm:w-auto justify-center gap-1.5 rounded-lg bg-[#002935] px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-[#003847] transition-all cursor-pointer"
            title="Export leads as PDF, Excel, or CSV with custom columns"
          >
            <Download className="h-4 w-4 text-[#c4a55a]" />
            Export
          </button>}
        </div>
      </div>

      {/* Phones: the filters stay closed so the leads come first */}
      <button
        type="button"
        onClick={() => setIsFiltersOpen((v) => !v)}
        aria-expanded={isFiltersOpen}
        aria-controls="lead-filters"
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border border-[#e8ecf2] bg-white px-4 text-sm font-semibold text-[#0f1d33] shadow-sm sm:hidden"
      >
        <span className="inline-flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-[#5a6a82]" /> Filters
          {activeFilterCount > 0 && <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1e3a5f] px-1.5 text-xs text-white">{activeFilterCount}</span>}
        </span>
        <ChevronDown className={`h-4 w-4 text-[#5a6a82] transition-transform ${isFiltersOpen ? 'rotate-180' : ''}`} />
      </button>

      <div id="lead-filters" className={`${isFiltersOpen ? 'flex' : 'hidden'} flex-col gap-3.5 bg-white p-3.5 sm:flex sm:p-4 rounded-xl border border-[#e8ecf2] shadow-sm`}>
        {/* Source filter. A source's own page has no need of it; its "Clear Filters" is in the bar above the table. */}
        <div className={`${source ? 'hidden' : 'flex'} flex-col lg:flex-row lg:items-center justify-between gap-3`}>
          {/* Source Filter Group */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 w-full lg:w-auto">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a82] shrink-0 whitespace-nowrap select-none">
              Filter by Source:
            </span>

            <div className="flex items-center gap-2 min-w-0 w-full max-sm:flex-wrap sm:w-auto">
              {/* All Sources: the default (nothing selected), fixed outside the scroll like All Statuses */}
              <button
                onClick={() => setSelectedSources([])}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 max-lg:min-h-10 rounded-full text-xs font-medium transition-all border shrink-0 select-none ${
                  selectedSources.length === 0
                    ? 'bg-[#1e3a5f] text-white border-[#1e3a5f] shadow-xs font-semibold'
                    : 'bg-[#f3f5f8] text-[#5a6a82] border-transparent hover:bg-[#e8ecf2] hover:text-[#0f1d33]'
                }`}
              >
                All Sources
              </button>
              <div className="hidden sm:block w-px h-5 bg-[#e8ecf2] shrink-0" />
            <div 
                className="max-sm:contents overflow-x-auto pb-1 pt-0 w-full sm:w-auto min-w-0"
                style={{
                  scrollbarWidth: 'thin',
                  scrollbarColor: '#94a3b8 #f1f5f9'
                }}
              >
                <div className="flex items-center gap-1.5 max-sm:contents min-w-max px-1 py-1">
                  {initialSources.map(src => {
                    const on = selectedSources.includes(src.key)
                    // Icons only for the three built-in channels; everything else is a plain text pill.
                    const tone = src.key === 'meta' ? 'bg-blue-50 border-blue-200 text-blue-700 ring-blue-300'
                      : src.key === 'website' ? 'bg-emerald-50 border-emerald-200 text-emerald-700 ring-emerald-300'
                      : src.key === 'whatsapp' ? 'bg-green-50 border-green-200 text-green-700 ring-green-300'
                      : 'bg-[#1e3a5f]/10 border-[#1e3a5f]/30 text-[#1e3a5f] ring-[#1e3a5f]/30'
                    return (
                      <button
                        key={src.key}
                        onClick={() => toggleSourceFilter(src.key)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 max-lg:min-h-10 rounded-full text-xs font-medium transition-colors border shrink-0 ${
                          on ? `${tone} font-semibold ring-1` : 'bg-[#f3f5f8] border-transparent text-[#5a6a82] hover:bg-[#e8ecf2] hover:text-[#0f1d33]'
                        }`}
                      >
                        {src.key === 'meta' && <FacebookIcon className="w-3.5 h-3.5" />}
                        {src.key === 'website' && <Globe className="w-3.5 h-3.5" />}
                        {src.key === 'whatsapp' && <MessageCircle className="w-3.5 h-3.5" />}
                        {src.name}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center lg:justify-end">
            {(selectedStatus !== 'all' || selectedSources.length > 0 || selectedOrigin || selectedAssignee || startDate || endDate || searchQuery) && (
              <button
                onClick={() => {
                  setSelectedStatus('all')
                  setSelectedSources([])
                  setSelectedOrigin('')
                  setSelectedAssignee('')
                  setStartDate('')
                  setEndDate('')
                  setSearchQuery('')
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 transition-colors border border-red-200"
                title="Reset all active filters"
              >
                <FilterX className="w-3.5 h-3.5" /> Clear All Filters
              </button>
            )}
          </div>
        </div>

        {/* Row 3: Filters Section (Horizontally Scrollable Status Filters) */}
        <div className={`flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 ${source ? '' : 'pt-2.5 border-t border-[#f0f3f7]'}`}>
          <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a82] shrink-0 whitespace-nowrap select-none">
            Filter by Status:
          </span>

          <div className="flex items-center gap-2 min-w-0 w-full flex-1 max-sm:flex-wrap">
            {/* All Statuses Button - Fixed outside scroll so it never moves */}
            <button
              onClick={() => setSelectedStatus('all')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 max-lg:min-h-10 rounded-full text-xs font-medium transition-all border shrink-0 select-none ${
                selectedStatus === 'all'
                  ? 'bg-[#1e3a5f] text-white border-[#1e3a5f] shadow-xs font-semibold'
                  : 'bg-[#f3f5f8] text-[#5a6a82] border-transparent hover:bg-[#e8ecf2] hover:text-[#0f1d33]'
              }`}
            >
              All Statuses
            </button>

            <div className="hidden sm:block w-px h-5 bg-[#e8ecf2] shrink-0" />

            {/* Dynamic Status Pills from Database (Horizontally Scrollable) */}
            <div 
              className="max-sm:contents overflow-x-auto pb-1.5 pt-0.5 flex-1 min-w-0"
              style={{
                scrollbarWidth: 'thin',
                scrollbarColor: '#94a3b8 #f1f5f9'
              }}
            >
              <div className="flex items-center gap-2 max-sm:contents min-w-max py-0.5">
                {/* Dynamic Status Pills from Database */}
                {statuses.map((st: any) => {
                  const isSelected = selectedStatus.toLowerCase() === st.key.toLowerCase()
                  return (
                    <button
                      key={st.id || st.key}
                      onClick={() => setSelectedStatus(isSelected ? 'all' : st.key)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 max-lg:min-h-10 rounded-full text-xs font-medium transition-all border shrink-0 ${
                        isSelected
                          ? `${st.color_bg || 'bg-blue-50'} ${st.color_text || 'text-blue-700'} ${st.color_border || 'border-blue-300'} ring-2 ring-current/25 font-semibold shadow-xs`
                          : 'bg-[#f3f5f8] text-[#5a6a82] border-transparent hover:bg-[#e8ecf2] hover:text-[#0f1d33]'
                      }`}
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-current' : 'bg-gray-400'}`} />
                      {st.name}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Date filter: its own row, below Status */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2.5 border-t border-[#f0f3f7] min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a82] shrink-0 whitespace-nowrap select-none">
              Date:
            </span>

            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex bg-[#f3f5f8] rounded-lg p-0.5 border border-[#e8ecf2] shrink-0">
                <button
                  onClick={() => {
                    setDateFilterType('single')
                    setEndDate('')
                  }}
                  className={`px-2.5 py-1 max-lg:min-h-9 text-xs font-medium rounded-md transition-colors ${
                    dateFilterType === 'single'
                      ? 'bg-[#0f1d33] text-white shadow-xs'
                      : 'text-[#5a6a82] hover:text-[#0f1d33]'
                  }`}
                >
                  Single Date
                </button>
                <button
                  onClick={() => setDateFilterType('range')}
                  className={`px-2.5 py-1 max-lg:min-h-9 text-xs font-medium rounded-md transition-colors ${
                    dateFilterType === 'range'
                      ? 'bg-[#0f1d33] text-white shadow-xs'
                      : 'text-[#5a6a82] hover:text-[#0f1d33]'
                  }`}
                >
                  Date Range
                </button>
              </div>

              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-2.5 py-1 max-lg:min-h-10 text-xs text-[#0f1d33] outline-none focus:border-[#1e3a5f] shrink-0 flex-1 sm:flex-initial"
              />

              {dateFilterType === 'range' && (
                <>
                  <span className="text-[#5a6a82] text-xs shrink-0">to</span>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-2.5 py-1 max-lg:min-h-10 text-xs text-[#0f1d33] outline-none focus:border-[#1e3a5f] shrink-0 flex-1 sm:flex-initial"
                  />
                </>
              )}
            </div>
          </div>

          {/* Inside one source: which form or page */}
          {source && (origins.length > 1 || selectedOrigin) && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 pt-2.5 border-t border-[#f0f3f7] sm:pt-0 sm:border-t-0 sm:pl-4 sm:ml-2 sm:border-l">
              <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a82] shrink-0 whitespace-nowrap select-none">{originTitle}:</span>
              <CrmSelect ariaLabel={`Filter by ${originTitle.toLowerCase()}`} value={selectedOrigin} onChange={setSelectedOrigin} className="w-full sm:w-64"
                buttonClassName={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 max-lg:min-h-10 text-left text-xs outline-none focus:border-[#1e3a5f] cursor-pointer ${selectedOrigin ? 'border-[#1e3a5f]/40 bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f]' : 'border-[#e8ecf2] bg-[#f3f5f8] text-[#0f1d33]'}`}
                options={[{ value: '', label: 'All' }, ...origins.map((o) => ({ value: o.value, label: `${o.label} (${o.count})` }))]} />
            </div>
          )}

          {/* Assigned to filter: the agents in Modules → Agent Names */}
          {canAssign && assignees.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 pt-2.5 border-t border-[#f0f3f7] sm:pt-0 sm:border-t-0 sm:pl-4 sm:ml-2 sm:border-l">
              <span className="text-xs font-bold uppercase tracking-wider text-[#5a6a82] shrink-0 whitespace-nowrap select-none">
                Assigned to:
              </span>
              <CrmSelect ariaLabel="Filter by who the lead is assigned to" value={selectedAssignee} onChange={setSelectedAssignee} className="w-full sm:w-48"
                buttonClassName={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 max-lg:min-h-10 text-left text-xs outline-none focus:border-[#1e3a5f] cursor-pointer ${selectedAssignee ? 'border-[#1e3a5f]/40 bg-[#1e3a5f]/10 font-semibold text-[#1e3a5f]' : 'border-[#e8ecf2] bg-[#f3f5f8] text-[#0f1d33]'}`}
                options={[{ value: '', label: 'Anyone' }, { value: 'none', label: 'Not assigned' }, ...assignees.map((p) => ({ value: p.id, label: p.removed ? `${p.name} (removed)` : p.name }))]} />
            </div>
          )}
        </div>
      </div>

      {/* Active filters (the lead count itself now sits in the table header) */}
      {(selectedStatus !== 'all' || selectedSources.length > 0 || selectedOrigin || selectedAssignee || startDate || endDate || debouncedSearchQuery) && (
      <div className="flex items-center justify-between px-4 py-2.5 bg-white rounded-xl border border-[#e8ecf2] shadow-2xs text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          {selectedStatus !== 'all' && (() => {
            const currentStatusObj = statuses.find((s: any) => s.key.toLowerCase() === selectedStatus.toLowerCase())
            return (
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-semibold border ${
                currentStatusObj
                  ? `${currentStatusObj.color_bg || 'bg-blue-50'} ${currentStatusObj.color_text || 'text-blue-700'} ${currentStatusObj.color_border || 'border-blue-200'}`
                  : 'bg-blue-50 text-blue-700 border-blue-200'
              }`}>
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
                Status: {currentStatusObj?.name || selectedStatus}
              </span>
            )
          })()}

          {selectedSources.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium bg-[#f3f5f8] text-[#5a6a82] border border-[#e8ecf2]">
              Source: {selectedSources.map(k => initialSources.find(x => x.key === k)?.name || k).join(', ')}
            </span>
          )}

          {selectedOrigin && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium bg-[#f3f5f8] text-[#5a6a82] border border-[#e8ecf2]">
              {originTitle}: {originName}
            </span>
          )}

          {selectedAssignee && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium bg-[#f3f5f8] text-[#5a6a82] border border-[#e8ecf2]">
              {assigneeLabel}
            </span>
          )}

          {(startDate || endDate) && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium bg-[#f3f5f8] text-[#5a6a82] border border-[#e8ecf2]">
              Date: {startDate}{endDate && startDate !== endDate ? ` to ${endDate}` : ''}
            </span>
          )}

          {debouncedSearchQuery && (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-medium bg-[#f3f5f8] text-[#5a6a82] border border-[#e8ecf2]">
              Search: &quot;{debouncedSearchQuery}&quot;
            </span>
          )}
        </div>

        {(selectedStatus !== 'all' || selectedSources.length > 0 || selectedOrigin || selectedAssignee || startDate || endDate || debouncedSearchQuery) && (
          <button
            onClick={() => {
              setSelectedStatus('all')
              setSelectedSources([])
              setSelectedOrigin('')
              setSelectedAssignee('')
              setStartDate('')
              setEndDate('')
              setSearchQuery('')
            }}
            className="max-lg:min-h-10 text-xs font-semibold text-red-600 hover:text-red-700 hover:underline shrink-0 ml-2"
          >
            Clear Filters
          </button>
        )}
      </div>
      )}

      <div ref={listRef} className="scroll-mt-20 rounded-xl border border-[#e8ecf2] bg-white shadow-sm flex flex-col overflow-hidden lg:h-[75vh]">
        {/* Search sits with the table it filters */}
        <div className="shrink-0 border-b border-[#e8ecf2] bg-[#fafbfc] p-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:flex-nowrap">
          <div className="relative w-full min-w-0 sm:flex-1">
            <div className="absolute inset-y-0 left-0 flex items-center pl-3.5 pointer-events-none">
              <Search className="h-4 w-4 text-[#5a6a82]" />
            </div>
            <input
              type="text"
              placeholder="Search leads by name, email, phone, project, or agent..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="block w-full rounded-lg border border-[#e8ecf2] bg-[#f9fafb] py-2 pl-10 pr-4 text-sm text-[#0f1d33] placeholder-[#5a6a82] outline-none focus:border-[#1e3a5f] focus:ring-1 focus:ring-[#1e3a5f] transition-shadow"
            />
          </div>
          {/* Lead count for the current filters */}
          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-xs">
            <span className="text-[#5a6a82]">Showing</span>
            <span className="inline-flex items-center justify-center rounded-md border border-[#d8e2ed] bg-[#f0f4f9] px-2.5 py-0.5 text-xs font-bold text-[#0f1d33]">
              {isPageLoading ? <span className="inline-block h-3 w-4 animate-pulse rounded bg-gray-200" /> : totalLeadsCount}
            </span>
            <span className="text-[#5a6a82]">{totalLeadsCount === 1 ? 'lead' : 'leads'}</span>
          </div>
          {/* Page controls, also here at the top (the full footer pager stays below) */}
          {totalLeadsCount > 0 && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1 || isPageLoading}
                aria-label="Previous page"
                className="inline-flex h-9 w-9 max-lg:h-10 max-lg:w-10 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[4.5rem] text-center text-xs font-medium text-[#5a6a82] tabular-nums">
                {currentPage} / {Math.max(1, Math.ceil(totalLeadsCount / pageSize))}
              </span>
              <button
                type="button"
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage * pageSize >= totalLeadsCount || isPageLoading}
                aria-label="Next page"
                className="inline-flex h-9 w-9 max-lg:h-10 max-lg:w-10 items-center justify-center rounded-lg border border-[#e8ecf2] bg-white text-[#1e3a5f] hover:bg-[#f3f5f8] disabled:opacity-40 disabled:pointer-events-none"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
        {/* Desktop Table View */}
        <div className="hidden lg:block overflow-auto">
          <table className="w-full text-xs text-left relative">
            <thead className="bg-[#f7f8fa] text-[#5a6a82] sticky top-0 z-10">
              {/* Each cell has its own solid colour: with only the row coloured, scrolled buttons showed through while a cell faded to its hover colour */}
              <tr>
                {!ownLeadsOnly && (
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium w-10">
                  <input
                    type="checkbox"
                    checked={filteredLeads.length > 0 && filteredLeads.every(l => selectedLeadIds.includes(l.id))}
                    onChange={toggleSelectAll}
                    className="rounded border-[#e8ecf2] text-[#1e3a5f] focus:ring-[#1e3a5f]"
                  />
                </th>
                )}
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium w-16 text-[#1e3a5f]">Sr. No</th>
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium cursor-pointer hover:bg-[#e8ecf2] transition-colors whitespace-nowrap" onClick={() => handleSort('last_active_at')}>
                  <div className="flex items-center">Date <SortIcon field="last_active_at" /></div>
                </th>
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium cursor-pointer hover:bg-[#e8ecf2] transition-colors whitespace-nowrap" onClick={() => handleSort('name')}>
                  <div className="flex items-center">Name / Contact <SortIcon field="name" /></div>
                </th>
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium cursor-pointer hover:bg-[#e8ecf2] transition-colors whitespace-nowrap" onClick={() => handleSort('source_page')}>
                  <div className="flex items-center">Source <SortIcon field="source_page" /></div>
                </th>
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium cursor-pointer hover:bg-[#e8ecf2] transition-colors whitespace-nowrap" onClick={() => handleSort('status')}>
                  <div className="flex items-center">Status / Follow up <SortIcon field="status" /></div>
                </th>
                <th className="bg-[#f7f8fa] px-3 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8ecf2]">
              {filteredLeads && filteredLeads.length > 0 ? (
                filteredLeads.map((lead: any) => (
                  <tr key={lead.id} className="hover:bg-[#f3f5f8] transition-colors">
                    {!ownLeadsOnly && (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selectedLeadIds.includes(lead.id)}
                        onChange={() => toggleSelect(lead.id)}
                        className="rounded border-[#e8ecf2] text-[#1e3a5f] focus:ring-[#1e3a5f]"
                      />
                    </td>
                    )}
                    <td className="px-3 py-2 text-[#5a6a82] text-sm">
                      {(currentPage - 1) * pageSize + filteredLeads.indexOf(lead) + 1}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <LeadInteractions lead={lead} />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="font-medium text-[#0f1d33]">{lead.name}</div>
                        {lead.bot_interactions_count > 1 && (
                          <span className="inline-flex items-center rounded bg-[#c4a55a]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#c4a55a] border border-[#c4a55a]/20" title={`Interacted with bot ${lead.bot_interactions_count} times`}>
                            {lead.bot_interactions_count}x Returns
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 whitespace-nowrap font-semibold tabular-nums text-[#0f1d33]">{lead.phone || '-'}</div>
                      {lead.email && <div className="max-w-[220px] truncate text-xs text-[#5a6a82]" title={lead.email}>{lead.email}</div>}
                      {broughtBy(lead, assignedTo[lead.id]) && <div className="mt-0.5 max-w-[180px] break-words text-xs text-[#5a6a82]">{broughtBy(lead, assignedTo[lead.id])}</div>}
                      {assignedTo[lead.id] && <div className="mt-0.5 max-w-[180px] break-words text-xs font-medium text-[#1e3a5f]">Assigned to: {assignedTo[lead.id].map((a) => a.name).join(', ')}</div>}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-col items-start gap-1">
                        <SourceBadge source={lead.source_page} />
                        {lead.project && (
                          <span className="text-[10px] font-semibold text-[#0f1d33] bg-[#c4a55a]/10 px-2 py-0.5 rounded border border-[#c4a55a]/20">
                            Project: {lead.project}
                          </span>
                        )}
                        {lead.enquiry_type && (
                          <span className="text-xs text-[#5a6a82]">
                            {lead.enquiry_type}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <select
                        value={lead.status || 'new'}
                        disabled={!canEdit}
                        onChange={(e) => handleStatusChange(lead.id, e.target.value)}
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium capitalize appearance-none cursor-pointer disabled:cursor-default disabled:opacity-100 border focus:ring-0 hover:opacity-80 transition-opacity ${getStatusBadgeStyle(lead.status)}`}
                      >
                        {statuses.length > 0 ? (
                          statuses.map(s => (
                            <option key={s.id || s.key} value={s.key} className="bg-white text-[#0f1d33]">
                              {s.name}
                            </option>
                          ))
                        ) : (
                          <>
                            <option value="new" className="bg-white text-[#0f1d33]">New</option>
                            <option value="contacted" className="bg-white text-[#0f1d33]">Contacted</option>
                            <option value="uncontacted" className="bg-white text-[#0f1d33]">Uncontacted</option>
                            <option value="qualified" className="bg-white text-[#0f1d33]">Qualified</option>
                            <option value="rejected" className="bg-white text-[#0f1d33]">Rejected</option>
                            <option value="closed" className="bg-white text-[#0f1d33]">Closed</option>
                          </>
                        )}
                      </select>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {lead.callback_requested_at && (
                          <span title={`Asked for a callback on ${formatFollowUpShort(lead.callback_requested_at)}`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                            <PhoneIncoming className="h-3.5 w-3.5 shrink-0" /> Callback requested
                          </span>
                        )}
                        {callButton(lead, 'sm')}
                        <FollowUpButton lead={lead} canEdit={canEdit} onClick={() => setFollowUpLead(lead)} />
                      </div>
                    </td>
                      <td className="px-3 py-2 text-right">
                        <div className="flex items-center justify-end space-x-3">
                          {callsButton(lead, 'sm')}
                          {notesButton(lead, 'sm')}
                          {canViewWhatsapp && lead.phone && hasWhatsappHistory(lead) && (
                            <button
                              onClick={() => openWhatsappHistory(lead)}
                              className="text-green-600 hover:text-green-700 bg-green-50 p-1.5 rounded-full"
                              title="WhatsApp History"
                            >
                              <MessageCircle className="h-4 w-4" />
                            </button>
                          )}
                          {canEditDetails && (
                            <button
                              onClick={() => openEditModal(lead)}
                              className="text-[#1e3a5f] hover:text-[#0f1d33]"
                              title="Edit"
                            >
                              <Edit2 className="h-4 w-4" />
                            </button>
                          )}
                          {canDelete && (
                            <button
                              onClick={() => handleDelete(lead)}
                              className="text-red-500 hover:text-red-700"
                              title="Delete"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={ownLeadsOnly ? 6 : 7} className="px-6 py-8 text-center text-[#5a6a82]">
                    {ownLeadsOnly ? 'No leads here yet. Leads assigned to you show on this page.' : 'No leads found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>



        {/* Mobile Card View */}
        <div className="lg:hidden flex flex-col divide-y divide-[#e8ecf2]">
          {filteredLeads && filteredLeads.length > 0 ? (
            filteredLeads.map((lead: any) => (
              <div key={`mobile-${lead.id}`} className="p-4 flex flex-col gap-3 hover:bg-[#f7f8fa] transition-colors">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-3">
                    {!ownLeadsOnly && (
                    <label className="crm-tap -m-2.5 -mt-2 shrink-0">
                      <input
                        type="checkbox"
                        checked={selectedLeadIds.includes(lead.id)}
                        onChange={() => toggleSelect(lead.id)}
                        aria-label={`Select ${lead.name || 'lead'}`}
                        className="rounded border-[#e8ecf2] text-[#1e3a5f] focus:ring-[#1e3a5f]"
                      />
                    </label>
                    )}
                    <div className="min-w-0">
                      <div className="break-words font-semibold text-[#0f1d33] text-base">{lead.name}</div>
                      <div className="mt-1"><LeadInteractions lead={lead} /></div>
                      {broughtBy(lead, assignedTo[lead.id]) && <div className="mt-0.5 break-words text-sm text-[#5a6a82]">{broughtBy(lead, assignedTo[lead.id])}</div>}
                      {assignedTo[lead.id] && <div className="mt-0.5  break-words text-sm font-medium text-[#1e3a5f]">Assigned to: {assignedTo[lead.id].map((a) => a.name).join(', ')}</div>}
                    </div>
                  </div>
                  {lead.bot_interactions_count > 1 && (
                    <span className="shrink-0 inline-flex items-center rounded bg-[#c4a55a]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#c4a55a] border border-[#c4a55a]/20">
                      {lead.bot_interactions_count}x
                    </span>
                  )}
                </div>

                <div className={`grid grid-cols-2 gap-3 text-sm ${ownLeadsOnly ? '' : 'ml-8'}`}>
                  <div className="flex min-w-0 flex-col">
                    <span className="text-xs text-[#5a6a82] mb-0.5">Contact</span>
                    <span className="text-[#0f1d33] font-medium">{lead.phone || '-'}</span>
                    <span className="text-xs text-[#5a6a82] truncate block max-w-full overflow-hidden" title={lead.email}>{lead.email}</span>
                  </div>
                  <div className="flex min-w-0 flex-col">
                    <span className="text-xs text-[#5a6a82] mb-0.5">Source</span>
                    <div className="flex flex-wrap gap-1">
                      <SourceBadge source={lead.source_page} />
                      {lead.project && (
                        <span className="inline-flex items-center rounded bg-[#c4a55a]/10 px-1.5 py-0.5 text-[10px] font-bold text-[#0f1d33] border border-[#c4a55a]/20">
                          Project: {lead.project}
                        </span>
                      )}
                      {lead.enquiry_type && <span className="text-[10px] text-[#5a6a82]">{lead.enquiry_type}</span>}
                    </div>
                  </div>
                </div>

                <div className={`flex flex-wrap items-center gap-2 pt-3 border-t border-[#e8ecf2] ${ownLeadsOnly ? '' : 'sm:ml-8'}`}>
                  <select
                    value={lead.status || 'new'}
                    disabled={!canEdit}
                    onChange={(e) => handleStatusChange(lead.id, e.target.value)}
                    aria-label={`Status of ${lead.name || 'lead'}`}
                    className={`min-h-10 min-w-[140px] max-w-full flex-1 rounded-full px-4 font-semibold capitalize appearance-none cursor-pointer disabled:cursor-default disabled:opacity-100 border focus:ring-0 sm:flex-none ${getStatusBadgeStyle(lead.status)}`}
                  >
                    {statuses.length > 0 ? (
                      statuses.map(s => (
                        <option key={s.id || s.key} value={s.key} className="bg-white text-[#0f1d33]">
                          {s.name}
                        </option>
                      ))
                    ) : (
                      <>
                        <option value="new" className="bg-white text-[#0f1d33]">New</option>
                        <option value="contacted" className="bg-white text-[#0f1d33]">Contacted</option>
                        <option value="uncontacted" className="bg-white text-[#0f1d33]">Uncontacted</option>
                        <option value="qualified" className="bg-white text-[#0f1d33]">Qualified</option>
                        <option value="rejected" className="bg-white text-[#0f1d33]">Rejected</option>
                        <option value="closed" className="bg-white text-[#0f1d33]">Closed</option>
                      </>
                    )}
                  </select>

                  {lead.callback_requested_at && (
                    <span title={`Asked for a callback on ${formatFollowUpShort(lead.callback_requested_at)}`} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-orange-200 bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">
                      <PhoneIncoming className="h-3.5 w-3.5 shrink-0" /> Callback requested
                    </span>
                  )}
                  {callButton(lead, 'md')}
                  <FollowUpButton lead={lead} canEdit={canEdit} size="md" onClick={() => setFollowUpLead(lead)} />

                    <div className="flex min-w-0 flex-wrap items-center gap-1 max-sm:ml-auto max-sm:justify-end">
                      {callsButton(lead, 'md')}
                      {notesButton(lead, 'md')}
                      {canViewWhatsapp && lead.phone && hasWhatsappHistory(lead) && (
                        <button
                          onClick={() => openWhatsappHistory(lead)}
                          className="text-green-600 hover:text-green-700 bg-green-50 p-2 rounded-lg min-h-10 min-w-10 flex items-center justify-center transition-colors"
                          title="WhatsApp History"
                          aria-label="WhatsApp History"
                        >
                          <MessageCircle className="h-4 w-4" />
                        </button>
                      )}
                      {canEditDetails && (
                        <button 
                          onClick={() => openEditModal(lead)} 
                          className="text-[#1e3a5f] hover:text-[#0f1d33] p-2 hover:bg-[#f3f5f8] rounded-lg min-h-10 min-w-10 flex items-center justify-center transition-colors"
                          title="Edit Lead"
                          aria-label="Edit Lead"
                        >
                          <Edit2 className="h-4 w-4" />
                        </button>
                      )}
                      {canDelete && (
                        <button 
                          onClick={() => handleDelete(lead)} 
                          className="text-red-500 hover:text-red-700 p-2 hover:bg-red-50 rounded-lg min-h-10 min-w-10 flex items-center justify-center transition-colors"
                          title="Delete Lead"
                          aria-label="Delete Lead"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                </div>
              </div>
            ))
          ) : (
            <div className="p-8 text-center text-[#5a6a82]">No leads found.</div>
          )}
        </div>

        {/* Pagination UI */}
        {totalLeadsCount > pageSize && (
          <div className="flex items-center justify-between border-t border-[#e8ecf2] bg-white px-4 py-3 sm:px-6 mt-auto">
            <div className="flex flex-1 justify-between sm:hidden">
              <button
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage === 1 || isPageLoading}
                className="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
              >
                Previous
              </button>
              <button
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage * pageSize >= totalLeadsCount || isPageLoading}
                className="relative ml-3 inline-flex items-center rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none"
              >
                Next
              </button>
            </div>
            <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
              <div>
                <p className="text-sm text-gray-700">
                  Showing <span className="font-medium">{(currentPage - 1) * pageSize + 1}</span> to <span className="font-medium">{Math.min(currentPage * pageSize, totalLeadsCount)}</span> of{' '}
                  <span className="font-medium">{totalLeadsCount}</span> results
                  {isPageLoading && <span className="ml-2 text-[#c4a55a]">Loading...</span>}
                </p>
              </div>
              <div>
                <nav className="isolate inline-flex -space-x-px rounded-md shadow-sm" aria-label="Pagination">
                  <button
                    onClick={() => handlePageChange(currentPage - 1)}
                    disabled={currentPage === 1 || isPageLoading}
                    className="relative inline-flex items-center rounded-l-md px-2 py-2 text-black ring-1 ring-inset ring-gray-300 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none focus:z-20 focus:outline-offset-0"
                  >
                    <span className="sr-only">Previous</span>
                    <svg className="h-5 w-5 text-black" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path fillRule="evenodd" d="M12.79 5.23a.75.75 0 01-.02 1.06L8.832 10l3.938 3.71a.75.75 0 11-1.04 1.08l-4.5-4.25a.75.75 0 010-1.08l4.5-4.25a.75.75 0 011.06.02z" clipRule="evenodd" />
                    </svg>
                  </button>
                  <button
                    onClick={() => handlePageChange(currentPage + 1)}
                    disabled={currentPage * pageSize >= totalLeadsCount || isPageLoading}
                    className="relative inline-flex items-center rounded-r-md px-2 py-2 text-black ring-1 ring-inset ring-gray-300 hover:bg-gray-50 disabled:opacity-50 disabled:pointer-events-none focus:z-20 focus:outline-offset-0"
                  >
                    <span className="sr-only">Next</span>
                    <svg className="h-5 w-5 text-black" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
                      <path fillRule="evenodd" d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z" clipRule="evenodd" />
                    </svg>
                  </button>
                </nav>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Single Lead Delete Confirmation Modal */}
      {leadToDelete && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setLeadToDelete(null) }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-[#e8ecf2] overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#e8ecf2] flex items-center justify-between bg-red-50/50">
              <div className="flex items-center gap-2.5 text-red-600">
                <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-red-600" />
                </div>
                <div>
                  <h3 className="font-bold text-[#0f1d33] text-sm sm:text-base">Delete Lead</h3>
                  <p className="text-xs text-[#5a6a82]">This action cannot be undone</p>
                </div>
              </div>
              <button
                onClick={() => setLeadToDelete(null)}
                className="text-[#5a6a82] hover:text-[#0f1d33] p-1.5 rounded-md hover:bg-white/80 transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="bg-[#f8fafc] border border-[#e8ecf2] rounded-xl p-3.5 space-y-1 text-sm">
                <div className="font-semibold text-[#0f1d33] text-base">{leadToDelete.name || 'Unnamed Lead'}</div>
                {leadToDelete.phone && (
                  <div className="text-xs text-[#5a6a82] flex items-center gap-1.5">
                    <span className="font-medium text-[#1e3a5f]">Phone:</span> {leadToDelete.phone}
                  </div>
                )}
                {leadToDelete.email && (
                  <div className="text-xs text-[#5a6a82] flex items-center gap-1.5">
                    <span className="font-medium text-[#1e3a5f]">Email:</span> {leadToDelete.email}
                  </div>
                )}
                {leadToDelete.project && (
                  <div className="text-xs text-[#5a6a82] flex items-center gap-1.5">
                    <span className="font-medium text-[#1e3a5f]">Project:</span> {leadToDelete.project}
                  </div>
                )}
              </div>

              <p className="text-xs text-[#5a6a82] leading-relaxed">
                Are you sure you want to permanently delete this lead? All associated activity logs and notes will also be removed.
              </p>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-[#e8ecf2]">
                <button
                  type="button"
                  onClick={() => setLeadToDelete(null)}
                  disabled={isDeletingLead}
                  className="px-4 py-2 text-xs font-semibold text-[#5a6a82] hover:text-[#0f1d33] rounded-lg hover:bg-[#f3f5f8] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmDeleteLead}
                  disabled={isDeletingLead}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm disabled:opacity-50 disabled:pointer-events-none transition-colors"
                >
                  {isDeletingLead ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      Yes, Delete Lead
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirmation Modal */}
      {isBulkDeleteModalOpen && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setIsBulkDeleteModalOpen(false) }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 backdrop-blur-xs p-4 animate-in fade-in duration-150"
        >
          <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-[#e8ecf2] overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#e8ecf2] flex items-center justify-between bg-red-50/50">
              <div className="flex items-center gap-2.5 text-red-600">
                <div className="w-9 h-9 rounded-full bg-red-100 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-red-600" />
                </div>
                <div>
                  <h3 className="font-bold text-[#0f1d33] text-sm sm:text-base">Bulk Delete Leads</h3>
                  <p className="text-xs text-[#5a6a82]">Permanent batch deletion</p>
                </div>
              </div>
              <button
                onClick={() => setIsBulkDeleteModalOpen(false)}
                className="text-[#5a6a82] hover:text-[#0f1d33] p-1.5 rounded-md hover:bg-white/80 transition-colors"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4">
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
                You have selected <strong className="font-bold">{selectedLeadIds.length} leads</strong> for deletion.
              </div>

              <p className="text-xs text-[#5a6a82] leading-relaxed">
                Are you sure you want to delete these {selectedLeadIds.length} leads? This action cannot be reversed.
              </p>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-[#e8ecf2]">
                <button
                  type="button"
                  onClick={() => setIsBulkDeleteModalOpen(false)}
                  disabled={isBulkDeleting}
                  className="px-4 py-2 text-xs font-semibold text-[#5a6a82] hover:text-[#0f1d33] rounded-lg hover:bg-[#f3f5f8] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={confirmBulkDelete}
                  disabled={isBulkDeleting}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg shadow-sm disabled:opacity-50 disabled:pointer-events-none transition-colors"
                >
                  {isBulkDeleting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete {selectedLeadIds.length} Leads
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {isModalOpen && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) closeModal() }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-3 sm:p-4"
        >
          <div className="w-full max-w-2xl rounded-xl sm:rounded-2xl bg-white p-4 sm:p-6 shadow-xl max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4 sm:mb-6">
              <h2 className="text-lg sm:text-xl font-bold text-[#0f1d33]">
                {editingLead ? 'Edit Lead' : 'Add Lead'}
              </h2>
              <button onClick={closeModal} className="text-[#5a6a82] hover:text-[#0f1d33]">
                <X className="h-5 w-5" />
              </button>
            </div>

            {error && (
              <div className="mb-4 rounded-md bg-red-50 p-3 text-sm text-red-600">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="name" className="block text-sm font-medium text-[#0f1d33] mb-1">Name *</label>
                  <input
                    type="text"
                    name="name"
                    id="name"
                    required
                    defaultValue={editingLead?.name}
                    className="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]"
                  />
                </div>
                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-[#0f1d33] mb-1">Email</label>
                  <input
                    type="email"
                    name="email"
                    id="email"
                    defaultValue={editingLead?.email}
                    className="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]"
                  />
                </div>
                <div>
                  <label htmlFor="phone" className="mb-1 flex items-center justify-between text-sm font-medium text-[#0f1d33]">Phone <span className="text-xs font-normal text-[#8a99ad]">{formPhone.startsWith('+') ? 'With country code' : `${formPhone.length}/10`}</span></label>
                  <input
                    type="tel"
                    name="phone"
                    id="phone"
                    inputMode="tel"
                    maxLength={20}
                    pattern="[0-9]{10}|\+[0-9]{8,15}"
                    title="Enter a 10-digit mobile number, or + and the country code for other countries"
                    value={formPhone}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '')
                      if (!e.target.value.trim().startsWith('+')) setFormPhone(digits.slice(0, 10))
                      else setFormPhone(/^91\d{10}$/.test(digits) ? digits.slice(2) : `+${digits.slice(0, 15)}`)
                    }}
                    className="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]"
                  />
                </div>
                <div>
                  <label htmlFor="status" className="block text-sm font-medium text-[#0f1d33] mb-1">Status</label>
                  <CrmSelect name="status" ariaLabel="Status" value={formStatus} onChange={setFormStatus} buttonClassName="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] flex items-center justify-between gap-2 text-left cursor-pointer"
                    options={(statuses.length > 0 ? statuses.map((s: any) => ({ value: s.key, label: s.name })) : [{ value: 'new', label: 'New' }, { value: 'contacted', label: 'Contacted' }, { value: 'qualified', label: 'Qualified' }, { value: 'rejected', label: 'Rejected' }, { value: 'closed', label: 'Closed' }])} />
                </div>
                <div>
                  <label htmlFor="source_page" className="block text-sm font-medium text-[#0f1d33] mb-1">Source</label>
                  <CrmSelect name="source_page" ariaLabel="Source" value={formSource} onChange={setFormSource} buttonClassName="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] flex items-center justify-between gap-2 text-left cursor-pointer"
                    options={[...(editingLead?.source_page && !initialSources.some(x => x.name.toLowerCase() === String(editingLead.source_page).toLowerCase()) ? [{ value: String(editingLead.source_page), label: String(editingLead.source_page) }] : []), ...initialSources.map(x => ({ value: x.name, label: x.name }))]} />
                </div>
                <div>
                  <label htmlFor="location" className="block text-sm font-medium text-[#0f1d33] mb-1">Location</label>
                  <CrmSelect name="location" ariaLabel="Location" placeholder="Select location" value={formLocation} onChange={(v) => { setFormLocation(v); setFormProject('') }} buttonClassName="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] flex items-center justify-between gap-2 text-left cursor-pointer"
                    options={[{ value: '', label: 'Select location' }, ...(formLocation && !formOptions.locations.includes(formLocation) ? [{ value: formLocation, label: formLocation }] : []), ...formOptions.locations.map(l => ({ value: l, label: l }))]} />
                </div>
                <div>
                  <label htmlFor="project" className="block text-sm font-medium text-[#0f1d33] mb-1">Project</label>
                  <CrmSelect name="project" ariaLabel="Project" placeholder="Select project" value={formProject} onChange={setFormProject} buttonClassName="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] flex items-center justify-between gap-2 text-left cursor-pointer"
                    options={[{ value: '', label: 'Select project' }, ...(formProject && !formOptions.projects.some(p => p.name === formProject && (!formLocation || p.location === formLocation)) ? [{ value: formProject, label: formProject }] : []), ...formOptions.projects.filter(p => !formLocation || p.location === formLocation).map(p => ({ value: p.name, label: p.name }))]} />
                </div>
                {canAssign && (
                <div>
                  <label className="block text-sm font-medium text-[#0f1d33] mb-1">Assigned to</label>
                  <CrmSelect ariaLabel="Assigned to" value={formAgent} onChange={setFormAgent} buttonClassName="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f] flex items-center justify-between gap-2 text-left cursor-pointer"
                    options={[{ value: '', label: 'Not assigned' }, ...(formAgentBefore === 'keep' && editingLead ? [{ value: 'keep', label: (assignedTo[editingLead.id] || []).map((a) => a.name).join(', ') }] : []),
                      ...assignees.filter((p) => !p.removed || p.id === formAgentBefore).map((p) => ({ value: p.id, label: p.name }))]} />
                </div>
                )}
                              </div>
              
              <div>
                <label htmlFor="message" className="block text-sm font-medium text-[#0f1d33] mb-1">Notes</label>
                <textarea
                  name="message"
                  id="message"
                  rows={3}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Add any notes about this lead"
                  className="w-full rounded-lg border border-[#e8ecf2] bg-[#f3f5f8] px-3 py-2.5 text-sm text-[#0f1d33] outline-none focus:border-[#1e3a5f]"
                />
              </div>

              <div className="mt-6 flex justify-end space-x-3 border-t border-[#e8ecf2] pt-4">
                <button
                  type="button"
                  onClick={closeModal}
                  className="rounded-lg px-4 py-2 text-sm font-medium text-[#5a6a82] hover:bg-[#f3f5f8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="inline-flex items-center justify-center rounded-lg bg-gradient-to-r from-[#c4a55a] to-[#b3954c] px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-[#c4a55a]/20 hover:opacity-90 transition-opacity disabled:opacity-50 disabled:pointer-events-none"
                >
                  {isLoading ? 'Saving...' : 'Save Lead'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* WhatsApp History Modal */}
      {isWhatsappHistoryOpen && whatsappLead && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) closeWhatsappHistory() }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0f1d33]/50 p-4"
        >
          <div className="w-full max-w-lg rounded-xl bg-white p-6 shadow-xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between mb-6 pb-4 border-b border-[#e8ecf2]">
              <div className="flex items-center gap-3">
                <div className="bg-green-100 p-2 rounded-full text-green-600">
                  <MessageCircle className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-xl font-bold text-[#0f1d33]">WhatsApp Activity</h2>
                  <p className="text-sm text-[#5a6a82]">{whatsappLead.name} ({whatsappLead.phone})</p>
                </div>
              </div>
              <button aria-label="Close WhatsApp activity" onClick={closeWhatsappHistory} className="text-[#5a6a82] hover:text-[#0f1d33] p-1.5 rounded-lg hover:bg-[#f3f5f8] transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="text-sm text-[#5a6a82] mb-4">Chat history and bot interactions for this lead.</p>
            <div className="flex-1 overflow-y-auto p-4 bg-[#efeae2] flex flex-col relative rounded-lg border border-[#e8ecf2]">
              <div className="relative z-10 flex flex-col gap-3 pb-4">
              {isLoadingActivities ? (
                <div className="text-center py-8 text-[#5a6a82]">Loading history...</div>
              ) : whatsappActivities.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-[#5a6a82]">
                  <MessageCircle className="h-10 w-10 text-[#5a6a82]/30 mb-3" />
                  <p>No messages recorded yet.</p>
                </div>
              ) : (
                <WhatsAppChatTimeline activities={whatsappActivities} customerName={whatsappLead.name} />
              )}
              <div ref={messagesEndRef} />
              </div>
            </div>
          </div>
        </div>
      )}

      {isAssignOpen && (
        <AssignLeadsDialog
          people={assignees.filter((p) => !p.removed)}
          selectedIds={selectedLeadIds}
          listCount={totalLeadsCount}
          loadListIds={loadListIds}
          onClose={closeAssign}
          onDone={() => { setIsAssignOpen(false); setReload((n) => n + 1) }}
        />
      )}
      {followUpLead && (
        <FollowUpDialog
          lead={followUpLead}
          canEdit={canEdit}
          onClose={() => setFollowUpLead(null)}
          onChange={(state) => { setLeads(prev => prev.map(l => (l.id === followUpLead.id ? { ...l, ...state } : l))); loadNoteSummaries() }}
        />
      )}
      {notesLead && (
        <LeadNotesDialog lead={notesLead} canAdd={canEdit} canDelete={canDelete} onClose={closeNotes} onChanged={loadNoteSummaries} />
      )}
      {callLead && (
        <CallDialog
          lead={callLead}
          statuses={statuses}
          onStatus={(status) => showStatus(callLead.id, status)}
          onClose={closeCall}
          onPairPhone={() => { setCallLead(null); setIsPhoneOpen(true) }}
          onFollowUp={(state) => applyFollowUp(callLead.id, state)}
        />
      )}
      {callsLead && (
        <CallHistoryDialog
          title={canListen ? 'Calls and recordings' : 'Calls'}
          subtitle={[callsLead.name, callsLead.phone].filter(Boolean).join(' · ')}
          leadId={callsLead.id}
          statuses={statuses}
          leadStatus={leads.find((l) => l.id === callsLead.id)?.status ?? callsLead.status}
          onStatus={canEdit ? (status) => showStatus(callsLead.id, status) : undefined}
          load={loadLeadCalls}
          canPlay={canListen}
          canManage={canManageRecordings}
          userId={canEdit ? userId : null}
          onClose={closeCalls}
          onChanged={() => { loadCallSummaries(); loadNoteSummaries() }}
          onFollowUp={(state) => applyFollowUp(callsLead.id, state)}
        />
      )}
      {isImportOpen && (
        <ImportLeadsDialog
          statuses={statuses}
          sources={initialSources}
          defaultSource={source?.name}
          canAssign={canAssign}
          onClose={closeImport}
          onDone={() => { setReload((n) => n + 1); router.refresh() }}
        />
      )}
      {/* Export Leads Custom Modal (PDF, Excel, CSV with column selection) */}
      <ExportLeadsModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        leads={filteredLeads}
        listCount={totalLeadsCount}
        loadList={loadList}
        selectedLeadIds={selectedLeadIds}
        activeFiltersSummary={
          [
            selectedStatus !== 'all' ? `Status: ${selectedStatus}` : null,
            source ? `Source: ${source.name}` : selectedSources.length > 0 ? `Source: ${selectedSources.join(', ')}` : null,
            selectedOrigin ? `${originTitle}: ${originName}` : null,
            selectedAssignee ? assigneeLabel : null,
            startDate ? `From: ${startDate}` : null,
            endDate ? `To: ${endDate}` : null,
            debouncedSearchQuery ? `Search: "${debouncedSearchQuery}"` : null
          ].filter(Boolean).join(' • ')
        }
      />
    </div>
  )
}
