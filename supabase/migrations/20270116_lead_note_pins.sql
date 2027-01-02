-- One pinned note per lead. It can be a written note, a call note or a follow-up note, so note_id
-- points to lead_notes, lead_calls or lead_activities. A pin whose note was deleted is ignored.
create table if not exists public.lead_note_pins (
  lead_id uuid primary key references public.leads(id) on delete cascade,
  note_id uuid not null,
  pinned_by uuid references public.profiles(id) on delete set null,
  pinned_at timestamptz not null default now()
);
create index if not exists lead_note_pins_by_idx on public.lead_note_pins (pinned_by);
-- Read and written only by the server (note-actions.ts), which checks who may see the lead
alter table public.lead_note_pins enable row level security;
revoke all on public.lead_note_pins from public, anon, authenticated;
grant all on public.lead_note_pins to service_role;
notify pgrst, 'reload schema';
