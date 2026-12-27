'use client';

import React, { useState } from 'react';
import { ArrowRight, Loader2, Users, X } from 'lucide-react';
import { moveTeamAndSwitchOffAction } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/user-management/switch-off-actions';
import { canTakeOver, type TeamMember, type TeamPerson, type TeamToMove } from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/modules/user-management/team-move';
import SearchableSelect from '@/app/(REALESTATE_SOFTWARE)/REALESTATE_SOFTWARE/role/platform/ui/components/SearchableSelect';

interface SwitchOffPanelProps {
  person: { id: string; full_name: string; role: string };
  team: TeamToMove;
  roleLabel: (role: string) => string;
  onClose: () => void;
  onDone: (message: string) => void;
}

/** Asks who each person will report to before their manager is switched
 * off: everyone at once, one role at a time, or person by person. */
export default function SwitchOffPanel({ person, team, roleLabel, onClose, onDone }: SwitchOffPanelProps) {
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const { members, candidates, managerId } = team;
  const groups = [...new Set(members.map((m) => m.role))].map((role) => ({ role, people: members.filter((m) => m.role === role) }));
  const placed = members.filter((m) => moves[m.id]).length;

  const optionLabel = (c: TeamPerson) =>
    `${c.full_name} (${roleLabel(c.role)}${c.bhuwanta_id ? `, ${c.bhuwanta_id}` : ''})${c.id === managerId ? ` - ${person.full_name}'s own manager` : ''}`;
  /** Only people who may take over every one of `people`, with the
   * switched-off person's own manager first. */
  const optionsFor = (people: TeamMember[]) =>
    candidates
      .filter((c) => people.every((m) => canTakeOver(c, m)))
      .sort((a, b) => Number(b.id === managerId) - Number(a.id === managerId))
      .map((c) => ({ id: c.id, name: optionLabel(c) }));
  /** The one manager all of `people` are going to, or blank if they differ. */
  const sharedChoice = (people: TeamMember[]) => (people.every((m) => moves[m.id] === moves[people[0].id]) ? moves[people[0].id] || '' : '');

  const picker = (people: TeamMember[], placeholder: string, title: string) => (
    <SearchableSelect
      value={sharedChoice(people)}
      onChange={(managerId) => {
        setError('');
        setMoves((prev) => ({ ...prev, ...Object.fromEntries(people.map((m) => [m.id, managerId])) }));
      }}
      options={optionsFor(people)}
      placeholder={placeholder}
      title={title}
      searchPlaceholder="Search by name, role or ID..."
      noResultsText="Nobody above them can take over. Create or switch on someone first."
      disabled={saving}
    />
  );

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await moveTeamAndSwitchOffAction(person.id, moves);
      if (res.success) return onDone(res.message);
      setError(res.error);
    } catch {
      setError('Lost the connection. Close this and reopen it to see who is left to move.');
    }
    setSaving(false);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0f1d33]/50 backdrop-blur-sm">
      <div role="dialog" aria-modal="true" aria-labelledby="switch-off-title" className="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-hidden flex flex-col">
        <div className="flex items-start justify-between gap-3 p-5 border-b border-[#e8ecf2] shrink-0">
          <div>
            <h3 id="switch-off-title" className="text-lg font-bold text-[#0f1d33]">Move {person.full_name}&apos;s team first</h3>
            <p className="text-sm text-[#5a6a82] mt-1">
              {members.length} {members.length === 1 ? 'person reports' : 'people report'} to them. Choose who each one reports to next. Everyone below them moves along.
            </p>
          </div>
          <button type="button" aria-label="Close" onClick={onClose} disabled={saving} className="text-[#5a6a82] hover:bg-[#f3f5f8] p-1.5 rounded-lg transition-colors shrink-0 disabled:opacity-50">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 space-y-5">
          {members.length > 1 && (
            <div className="rounded-lg border border-[#c4a55a]/40 bg-[#c4a55a]/5 p-4">
              <p className="text-sm font-semibold text-[#0f1d33] mb-2">Move the whole team to one person</p>
              {picker(members, 'Choose one person for everyone', 'Move the whole team to')}
            </div>
          )}

          {groups.map((group) => (
            <div key={group.role}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2">
                <p className="text-sm font-bold text-[#0f1d33]">{roleLabel(group.role)} ({group.people.length})</p>
                {groups.length > 1 && group.people.length > 1 && (
                  <div className="w-full sm:w-72">{picker(group.people, `Move all ${group.people.length} together`, `Move every ${roleLabel(group.role)} to`)}</div>
                )}
              </div>
              <div className="rounded-lg border border-[#e8ecf2] divide-y divide-[#e8ecf2]">
                {group.people.map((m) => (
                  <div key={m.id} className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-[#0f1d33] truncate">
                        {m.full_name}
                        {!m.is_active && <span className="ml-2 text-[10px] font-bold uppercase text-amber-700">Switched off</span>}
                      </p>
                      <p className="text-xs text-[#5a6a82] flex items-center gap-1.5">
                        {m.bhuwanta_id && <span className="font-mono">{m.bhuwanta_id}</span>}
                        <Users className="w-3 h-3 shrink-0" />
                        {m.teamSize === 0 ? 'no staff below' : `${m.teamSize} below, moving along`}
                      </p>
                    </div>
                    <ArrowRight className="hidden sm:block w-4 h-4 text-[#a0abbb] shrink-0" />
                    <div className="w-full sm:w-72 shrink-0">{picker([m], 'Choose their new manager', `${m.full_name} will report to`)}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <ul className="text-xs text-[#5a6a82] list-disc pl-4 space-y-1">
            <li>New sales pay commission along the new line. Sales already submitted don&apos;t change.</li>
            {person.role === 'director' && <li>Under a new Director, the team can sell only that Director&apos;s projects.</li>}
            <li>Customers {person.full_name} brought in stay under their name.</li>
          </ul>
        </div>

        <div className="p-4 border-t border-[#e8ecf2] bg-[#f7f8fa] shrink-0">
          {error && <p role="alert" className="mb-3 text-sm text-red-700 bg-red-50 border border-red-100 rounded-lg p-2.5">{error}</p>}
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className="text-sm text-[#5a6a82]">{placed} of {members.length} chosen</span>
            <div className="flex gap-2">
              <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 rounded-lg border border-[#e8ecf2] bg-white text-sm font-semibold text-[#5a6a82] hover:bg-[#f3f5f8] transition-colors disabled:opacity-50">
                Cancel
              </button>
              <button type="button" onClick={handleSave} disabled={saving || placed < members.length} className="px-4 py-2 rounded-lg bg-[#0f1d33] text-white text-sm font-semibold hover:bg-[#1e3a5f] transition-colors disabled:opacity-50 disabled:cursor-not-allowed inline-flex items-center gap-2">
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Move team and switch off
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
