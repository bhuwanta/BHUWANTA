-- Returning customers were invisible: a chat or callback is added to the lead they already have, and the
-- Leads page sorted by the day that lead was created. These columns are kept by the database, so every
-- way in (bot, forms, phone calls) counts without each screen having to remember.
alter table public.leads
  add column if not exists last_active_at timestamptz not null default now(),
  add column if not exists whatsapp_at timestamptz,
  add column if not exists callback_requested_at timestamptz;
comment on column public.leads.last_active_at is 'Last time the customer did something: enquired, messaged or asked for a callback';
comment on column public.leads.whatsapp_at is 'Last WhatsApp message from the customer; null = they never wrote';
comment on column public.leads.callback_requested_at is 'Waiting for a callback since; cleared by an answered call or a status change';

update public.leads l set
  whatsapp_at = a.wa,
  callback_requested_at = a.cb,
  last_active_at = greatest(l.created_at, l.last_enquiry_at, a.wa, a.cb)
from (
  select x.id,
    max(la.created_at) filter (where la.activity_type = 'Incoming WhatsApp message') as wa,
    max(la.created_at) filter (where la.activity_type = 'Requested Callback') as cb
  from public.leads x left join public.lead_activities la on la.lead_id = x.id group by x.id
) a where a.id = l.id;
create index if not exists leads_last_active_at_idx on public.leads (last_active_at desc);

create or replace function public.lead_keep_activity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.last_active_at := coalesce(greatest(new.created_at, new.last_enquiry_at), now());
    return new;
  end if;
  if new.last_enquiry_at is distinct from old.last_enquiry_at then
    new.last_active_at := greatest(new.last_active_at, new.last_enquiry_at);
  end if;
  -- Someone dealt with this lead.
  if new.status is distinct from old.status then new.callback_requested_at := null; end if;
  return new;
end $$;
drop trigger if exists lead_keep_activity on public.leads;
create trigger lead_keep_activity before insert or update of status, last_enquiry_at on public.leads
  for each row execute function public.lead_keep_activity();

-- These two only add information. If they ever fail, the message or call itself must still be saved.
create or replace function public.lead_activity_marks_lead() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.leads set
    last_active_at = greatest(last_active_at, new.created_at),
    whatsapp_at = case when new.activity_type = 'Incoming WhatsApp message' then greatest(whatsapp_at, new.created_at) else whatsapp_at end,
    callback_requested_at = case when new.activity_type = 'Requested Callback' then new.created_at else callback_requested_at end
  where id = new.lead_id;
  return null;
exception when others then
  raise warning 'lead_activity_marks_lead: %', sqlerrm;
  return null;
end $$;
drop trigger if exists lead_activity_marks_lead on public.lead_activities;
create trigger lead_activity_marks_lead after insert on public.lead_activities
  for each row when (new.activity_type in ('Incoming WhatsApp message', 'Requested Callback'))
  execute function public.lead_activity_marks_lead();

create or replace function public.lead_call_answers_callback() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.leads set callback_requested_at = null
  where callback_requested_at <= coalesce(new.started_at, now())
    and (id = new.lead_id or (new.phone_key <> '' and public.lead_phone_key(phone) = new.phone_key));
  return null;
exception when others then
  raise warning 'lead_call_answers_callback: %', sqlerrm;
  return null;
end $$;
drop trigger if exists lead_call_answers_callback on public.lead_calls;
create trigger lead_call_answers_callback after insert or update of status, duration_seconds on public.lead_calls
  for each row when (new.status = 'ended' and new.duration_seconds > 0)
  execute function public.lead_call_answers_callback();

revoke all on function public.lead_keep_activity(), public.lead_activity_marks_lead(), public.lead_call_answers_callback() from public, anon, authenticated;
notify pgrst, 'reload schema';
