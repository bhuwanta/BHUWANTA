-- One status list: what a telecaller picks after a call is a lead status from Modules → Lead Status.
-- lead_calls.result now holds that status key, so the fixed list is dropped.
alter table public.lead_calls drop constraint if exists lead_calls_result_check;
comment on column public.lead_calls.result is 'lead_statuses.key chosen after this call';

insert into public.lead_statuses (name, key, color_bg, color_text, color_border, description, sort_order)
values
  ('Interested', 'interested', 'bg-slate-100', 'text-slate-700', 'border-slate-200', 'Spoke and wants to know more', 25),
  ('Call Later', 'call_later', 'bg-slate-100', 'text-slate-700', 'border-slate-200', 'Asked to be called back; the call popup asks for the date', 28),
  ('Wrong Number', 'wrong_number', 'bg-slate-100', 'text-slate-700', 'border-slate-200', 'The number does not belong to this person', 95)
on conflict (key) do nothing;

-- Calls noted with the old list. "Not answered" is already known from the call itself.
update public.lead_calls set result = 'contacted' where result = 'answered';
update public.lead_calls set result = 'rejected' where result = 'not_interested';
update public.lead_calls set result = null where result in ('no_answer', 'busy_off');
notify pgrst, 'reload schema';
