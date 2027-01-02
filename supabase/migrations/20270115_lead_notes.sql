-- Notes people write on a lead: as many as they like, each with who wrote it and when.
-- Call notes stay in lead_calls and follow-up notes in lead_activities; the Notes popup shows all three together.
create table if not exists public.lead_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  -- Deleting a user keeps their notes: the name is stored with the note
  user_id uuid references public.profiles(id) on delete set null,
  user_name text not null,
  note text not null check (char_length(btrim(note)) between 1 and 2000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists lead_notes_lead_idx on public.lead_notes (lead_id, created_at desc);
create index if not exists lead_notes_user_idx on public.lead_notes (user_id);
-- Read and written only by the server (note-actions.ts), which checks who may see the lead
alter table public.lead_notes enable row level security;
revoke all on public.lead_notes from public, anon, authenticated;
grant all on public.lead_notes to service_role;
notify pgrst, 'reload schema';
