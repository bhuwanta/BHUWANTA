'use client'

import { useState, useEffect, useRef } from 'react'
import { 
  Users, 
  Phone, 
  Database, 
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Mail,
  X
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { getLeadStatuses, getEffectivePermissionsClient, type LeadStatus } from "./modules/actions";
import FollowUpButton from "@/components/FollowUpButton";
import FollowUpDialog from "@/components/FollowUpDialog";

/** Card id for leads with a pending follow up (any status). Follow up is not a status. */
const FOLLOW_UPS_CARD = 'follow_ups';

export default function DashboardClient() {
  const [totalLeads, setTotalLeads] = useState<number | null>(null)
  const [todaysLeads, setTodaysLeads] = useState<number | null>(null)
  // KPI cards after Total / Today's are generated from Modules → Lead Statuses (name, colour,
  // order, description), so adding / renaming / reordering a status there updates this page.
  const [statuses, setStatuses] = useState<LeadStatus[]>([])
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({})
  const statusByKey = Object.fromEntries(statuses.map(st => [st.key.toLowerCase(), st]))
  
  // Today's Leads is selected by default; Follow Ups can be changed from the same popup as the Leads page
  const [followUpCount, setFollowUpCount] = useState<number | null>(null)
  const [followUpLead, setFollowUpLead] = useState<any | null>(null)
  const [canEditFollowUps, setCanEditFollowUps] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [selectedFilter, setSelectedFilter] = useState<{ id: string, title: string } | null>({ id: 'todays', title: "Today's Leads" })
  const [tableLeads, setTableLeads] = useState<any[]>([])
  const [tableCount, setTableCount] = useState(0)
  const [currentPage, setCurrentPage] = useState(1)
  const [isTableLoading, setIsTableLoading] = useState(false)
  const pageSize = 50
  
  useEffect(() => {
    async function fetchLeads() {
      const supabase = createClient();
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      getEffectivePermissionsClient().then(p => setCanEditFollowUps(p['leads'] === 'edit')).catch(() => {});
      const statusRes = await getLeadStatuses();
      const list = statusRes.success ? statusRes.data : [];
      setStatuses(list);

      const [totalRes, todaysRes, followRes, ...perStatus] = await Promise.all([
        supabase.from('leads').select('*', { count: 'exact', head: true }),
        supabase.from('leads').select('*', { count: 'exact', head: true }).gte('created_at', today.toISOString()),
        supabase.from('leads').select('*', { count: 'exact', head: true }).not('follow_up_at', 'is', null),
        ...list.map(st => supabase.from('leads').select('*', { count: 'exact', head: true }).eq('status', st.key))
      ]);

      if (!totalRes.error) setTotalLeads(totalRes.count || 0);
      if (!todaysRes.error) setTodaysLeads(todaysRes.count || 0);
      if (!followRes.error) setFollowUpCount(followRes.count || 0);
      const counts: Record<string, number> = {};
      list.forEach((st, i) => { if (!perStatus[i].error) counts[st.key] = perStatus[i].count || 0 });
      setStatusCounts(counts);
    }
    fetchLeads();
  }, [])

  useEffect(() => {
    if (!selectedFilter) return;
    const filterId = selectedFilter.id;

    async function fetchFilteredLeads() {
      setIsTableLoading(true);
      const supabase = createClient();
      let query = supabase.from('leads').select('*', { count: 'exact' });
      
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (filterId === 'todays') {
        query = query.gte('created_at', today.toISOString());
      } else if (filterId === FOLLOW_UPS_CARD) {
        // Pending follow ups on any status, soonest (and overdue) first
        query = query.not('follow_up_at', 'is', null);
      } else if (filterId === 'total') {
        // no filter
      } else {
        query = query.eq('status', filterId);
      }

      const from = (currentPage - 1) * pageSize;
      const to = from + pageSize - 1;
      query = (filterId === FOLLOW_UPS_CARD
        ? query.order('follow_up_at', { ascending: true })
        : query.order('created_at', { ascending: false })).range(from, to);

      const { data, count, error } = await query;
      if (!error) {
        setTableLeads(data || []);
        setTableCount(count || 0);
      }
      setIsTableLoading(false);
    }
    fetchFilteredLeads();
  }, [selectedFilter, currentPage, reloadKey]);

  const statusBadgeClass = (key: string) => {
    const st = statusByKey[(key || '').toLowerCase()]
    return st ? `${st.color_bg} ${st.color_text} ${st.color_border || ''}` : 'bg-gray-50 text-gray-600 border-gray-100'
  }

  // On phones and tablets the list is far below the cards: bring it into view, or a tap seems to do nothing
  const listRef = useRef<HTMLDivElement>(null)
  const showList = () => {
    if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => listRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60)
  }

  const handleCardClick = (id: string, title: string) => {
    if (selectedFilter?.id === id) {
      setSelectedFilter(null);
    } else {
      setSelectedFilter({ id, title });
      setCurrentPage(1);
      showList();
    }
  }

  const handlePageChange = (newPage: number) => {
    if (newPage > 0 && newPage <= Math.ceil(tableCount / pageSize)) {
      setCurrentPage(newPage);
      showList();
    }
  };

  return (
    <div className="space-y-5 sm:space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-[#0f1d33]">Dashboard Insights</h1>
        <p className="mt-2 text-sm text-[#5a6a82]">
          Overview of your CRM performance and daily activities.
        </p>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-4 gap-3 md:gap-4">
        <DashboardCard
          title="Follow Ups"
          value={followUpCount !== null ? followUpCount.toString() : '...'}
          description="Scheduled follow ups"
          icon={<CalendarClock className="h-4 w-4 text-orange-500" />}
          onClick={() => handleCardClick(FOLLOW_UPS_CARD, 'Follow Ups')}
          isSelected={selectedFilter?.id === FOLLOW_UPS_CARD}
        />
        <DashboardCard 
          title="Total Leads" 
          value={totalLeads !== null ? totalLeads.toString() : '...'} 
          description="All time leads"
          icon={<Database className="h-4 w-4 text-[#5a6a82]" />}
          onClick={() => handleCardClick('total', 'Total Leads')}
          isSelected={selectedFilter?.id === 'total'}
        />
        <DashboardCard 
          title="Today's Leads" 
          value={todaysLeads !== null ? todaysLeads.toString() : '...'} 
          description="Leads received today"
          icon={<Users className="h-4 w-4 text-[#5a6a82]" />} 
          onClick={() => handleCardClick('todays', "Today's Leads")}
          isSelected={selectedFilter?.id === 'todays'}
        />
        {statuses.map(st => (
          <DashboardCard
            key={st.key}
            title={st.name}
            value={statusCounts[st.key] !== undefined ? statusCounts[st.key].toString() : '...'}
            description={st.description || 'Leads in this stage'}
            onClick={() => handleCardClick(st.key, `${st.name} Leads`)}
            isSelected={selectedFilter?.id === st.key}
          />
        ))}
      </div>

      {followUpLead && (
        <FollowUpDialog
          lead={followUpLead}
          canEdit={canEditFollowUps}
          onClose={() => setFollowUpLead(null)}
          onChange={(state) => {
            setTableLeads(prev => prev.map(l => (l.id === followUpLead.id ? { ...l, ...state } : l)))
            setFollowUpCount(c => (c === null ? c : Math.max(0, c + (state.follow_up_at ? (followUpLead.follow_up_at ? 0 : 1) : -1))))
            setFollowUpLead((l: any) => l && { ...l, ...state })
            if (selectedFilter?.id === FOLLOW_UPS_CARD) setReloadKey(k => k + 1)
          }}
        />
      )}

      {selectedFilter && (
        <div ref={listRef} className="scroll-mt-20 rounded-xl border border-[#e8ecf2] bg-white shadow-sm flex flex-col overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="px-4 sm:px-6 py-4 border-b border-[#e8ecf2] bg-[#f8fafc] flex justify-between items-center">
            <h2 className="text-base sm:text-lg font-bold text-[#0f1d33]">{selectedFilter.title}</h2>
            <button 
              onClick={() => setSelectedFilter(null)} 
              className="crm-tap -my-2 p-1 rounded-md text-[#5a6a82] hover:bg-[#e8ecf2] transition-colors"
              aria-label="Close details"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          
          {/* Desktop Table View */}
          <div className="hidden lg:block overflow-auto max-h-[60vh]">
            <table className="w-full text-xs text-left relative">
              <thead className="bg-[#f7f8fa] text-[#5a6a82] sticky top-0 z-10">
                <tr>
                  <th className="px-4 py-3 font-medium w-16 text-[#1e3a5f]">Sr. No</th>
                  <th className="px-4 py-3 font-medium text-[#1e3a5f]">Lead Info</th>
                  <th className="px-4 py-3 font-medium text-[#1e3a5f]">Source</th>
                  <th className="px-4 py-3 font-medium text-[#1e3a5f]">Status</th>
                  {selectedFilter?.id === FOLLOW_UPS_CARD && <th className="px-4 py-3 font-medium text-[#1e3a5f]">Follow up</th>}
                  <th className="px-4 py-3 font-medium text-[#1e3a5f]">Created At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8ecf2]">
                {isTableLoading ? (
                  <tr>
                    <td colSpan={selectedFilter?.id === FOLLOW_UPS_CARD ? 6 : 5} className="px-4 py-8 text-center text-[#5a6a82]">Loading leads...</td>
                  </tr>
                ) : tableLeads.length > 0 ? (
                  tableLeads.map((lead, index) => (
                    <tr key={lead.id} className="hover:bg-[#f8fafc] transition-colors">
                      <td className="px-4 py-3 font-medium text-[#5a6a82]">
                        {(currentPage - 1) * pageSize + index + 1}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-[#0f1d33]">{lead.name}</div>
                        <div className="text-xs text-[#5a6a82] flex items-center gap-1 mt-0.5">
                          <Phone className="h-3 w-3" /> {lead.phone}
                        </div>
                        {lead.email && (
                          <div className="text-xs text-[#5a6a82] flex items-center gap-1 mt-0.5">
                            <Mail className="h-3 w-3" /> {lead.email}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 bg-[#f3f5f8] text-[#5a6a82] px-2 py-1 rounded text-[10px] font-medium border border-[#e8ecf2]">
                          {lead.source_page || 'Unknown'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider border ${statusBadgeClass(lead.status)}`}
                        >
                          {statusByKey[(lead.status || '').toLowerCase()]?.name || lead.status}
                        </span>
                      </td>
                      {selectedFilter?.id === FOLLOW_UPS_CARD && (
                        <td className="px-4 py-3">
                          <FollowUpButton lead={lead} canEdit={canEditFollowUps} onClick={() => setFollowUpLead(lead)} />
                          {lead.follow_up_note && <p className="mt-1 line-clamp-2 max-w-[220px] text-xs text-[#5a6a82]" title={lead.follow_up_note}>{lead.follow_up_note}</p>}
                        </td>
                      )}
                      <td className="px-4 py-3 whitespace-nowrap text-[#5a6a82]">
                        <div className="flex items-center gap-1.5">
                          <Clock className="h-3 w-3" />
                          {new Date(lead.created_at).toLocaleString()}
                        </div>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#5a6a82]">No leads found.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile Card View */}
          <div className="lg:hidden divide-y divide-[#e8ecf2]">
            {isTableLoading ? (
              <div className="p-8 text-center text-[#5a6a82] text-sm">Loading leads...</div>
            ) : tableLeads.length > 0 ? (
              tableLeads.map((lead, index) => (
                <div key={lead.id} className="p-4 space-y-2 hover:bg-[#f8fafc] transition-colors">
                  <div className="flex justify-between items-start gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#0f1d33]">{lead.name}</div>
                      <a href={`tel:${lead.phone}`} className="text-sm text-[#1e3a5f] font-medium inline-flex min-h-10 items-center gap-1.5 hover:underline">
                        <Phone className="h-3.5 w-3.5 text-emerald-600" /> {lead.phone}
                      </a>
                    </div>
                    <span className={`inline-flex shrink-0 px-2 py-0.5 rounded text-[11px] font-bold border ${statusBadgeClass(lead.status)}`}
                        >
                          {statusByKey[(lead.status || '').toLowerCase()]?.name || lead.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[#5a6a82]">
                    <span className="inline-flex items-center gap-1 bg-[#f3f5f8] px-2 py-0.5 rounded text-[11px] font-medium border border-[#e8ecf2] text-[#1e3a5f]">
                      {lead.source_page || 'Unknown'}
                    </span>
                    <span className="flex items-center gap-1 text-[11px]">
                      <Clock className="h-3 w-3" />
                      {new Date(lead.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  {selectedFilter?.id === FOLLOW_UPS_CARD && (
                    <div className="pt-1">
                      <FollowUpButton lead={lead} canEdit={canEditFollowUps} size="md" onClick={() => setFollowUpLead(lead)} />
                      {lead.follow_up_note && <p className="mt-1 line-clamp-2 text-xs text-[#5a6a82]">{lead.follow_up_note}</p>}
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-[#5a6a82] text-sm">No leads found.</div>
            )}
          </div>

          {/* Pagination */}
          {tableCount > pageSize && (
            <div className="flex items-center justify-between border-t border-[#e8ecf2] bg-white px-4 py-3 sm:px-6">
              {/* Mobile pagination */}
              <div className="flex flex-1 justify-between items-center sm:hidden">
                <button
                  onClick={() => handlePageChange(currentPage - 1)}
                  disabled={currentPage === 1 || isTableLoading}
                  className="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 min-h-10 text-sm font-medium text-black hover:bg-gray-50 disabled:opacity-50"
                >
                  Previous
                </button>
                <div className="text-xs text-[#5a6a82] font-medium">
                  Page {currentPage} of {Math.max(1, Math.ceil(tableCount / pageSize))}
                </div>
                <button
                  onClick={() => handlePageChange(currentPage + 1)}
                  disabled={currentPage * pageSize >= tableCount || isTableLoading}
                  className="relative inline-flex items-center rounded-md border border-gray-300 bg-white px-4 min-h-10 text-sm font-medium text-black hover:bg-gray-50 disabled:opacity-50"
                >
                  Next
                </button>
              </div>

              {/* Desktop pagination */}
              <div className="hidden sm:flex sm:flex-1 sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm text-gray-700">
                    Showing <span className="font-medium">{(currentPage - 1) * pageSize + 1}</span> to <span className="font-medium">{Math.min(currentPage * pageSize, tableCount)}</span> of{' '}
                    <span className="font-medium">{tableCount}</span> results
                  </p>
                </div>
                <div>
                  <nav className="isolate inline-flex -space-x-px rounded-md shadow-sm" aria-label="Pagination">
                    <button
                      onClick={() => handlePageChange(currentPage - 1)}
                      disabled={currentPage === 1 || isTableLoading}
                      className="relative inline-flex items-center rounded-l-md px-2 py-2 text-black ring-1 ring-inset ring-gray-300 hover:bg-gray-50 disabled:opacity-50"
                    >
                      <span className="sr-only">Previous</span>
                      <ChevronLeft className="h-5 w-5 text-black" aria-hidden="true" />
                    </button>
                    <button
                      onClick={() => handlePageChange(currentPage + 1)}
                      disabled={currentPage * pageSize >= tableCount || isTableLoading}
                      className="relative inline-flex items-center rounded-r-md px-2 py-2 text-black ring-1 ring-inset ring-gray-300 hover:bg-gray-50 disabled:opacity-50"
                    >
                      <span className="sr-only">Next</span>
                      <ChevronRight className="h-5 w-5 text-black" aria-hidden="true" />
                    </button>
                  </nav>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function DashboardCard({ 
  title, 
  value, 
  description, 
  icon,
  onClick,
  isSelected
}: { 
  title: string; 
  value: string; 
  description: string; 
  icon?: React.ReactNode;
  onClick?: () => void;
  isSelected?: boolean;
}) {
  return (
    <div 
      role="button"
      tabIndex={0}
      aria-pressed={!!isSelected}
      onClick={onClick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick?.() } }}
      className={`rounded-xl border ${isSelected ? 'border-[#1e3a5f] ring-1 ring-[#1e3a5f] shadow-md' : 'border-[#e8ecf2] hover:border-[#c4a55a]'} bg-white p-3 sm:p-5 md:p-6 shadow-sm cursor-pointer transition-all hover:shadow-md`}
    >
      <div className="flex flex-row items-center justify-between space-y-0 pb-0.5 sm:pb-2">
        <h3 className={`text-xs sm:text-sm font-medium tracking-tight truncate ${isSelected ? 'text-[#1e3a5f]' : 'text-[#5a6a82]'}`}>{title}</h3>
        {icon}
      </div>
      <div>
        <div className="text-xl sm:text-2xl font-bold text-[#0f1d33]">{value}</div>
        <p className="hidden sm:block text-xs text-[#5a6a82] mt-1 truncate">{description}</p>
      </div>
    </div>
  );
}
