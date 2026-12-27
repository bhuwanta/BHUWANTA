-- Migration 026: lock a sale's commission plan when the sale is submitted.
--
-- Rates, payout rules, roles and "earns commission" used to be read at
-- "Registration Done", so changing any of them while a sale was pending
-- changed who was paid on a sale already made. payout_plan stores who
-- earns and at what rates, as they stood at submission. Shape (see
-- PayoutPlan in engines/payout/commission.ts):
--   { "version": 1, "people": [{ "id", "role" }], "rates": { role: % },
--     "splitRoles": [role] }
-- people[0] is the seller. NULL only on sales submitted before this
-- migration; those are still worked out at "Registration Done".
alter table public.s_new_registrations add column if not exists payout_plan jsonb;

-- Marks a paid, pending sale done AND writes its payout rows as one step.
-- Any error (including a payee that no longer exists, or a second payout
-- for the same person) rolls back both, so a sale can never be done
-- without its payouts. Returns false when the sale is not paid and
-- pending, e.g. another tab got there first. Service role only.
create or replace function public.s_complete_registration(registration uuid, done_by uuid, payouts jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if jsonb_typeof(payouts) is distinct from 'array' or jsonb_array_length(payouts) = 0 then
    raise exception 'A sale cannot be completed without payouts';
  end if;

  update public.s_new_registrations r
  set status = 'registration_done', registration_done_by = done_by, registration_done_at = now()
  where r.id = registration and r.status = 'pending_registration' and r.payment_status = 'paid';
  if not found then
    return false;
  end if;

  insert into public.s_sales_payouts (
    registration_id, payee_id, role, commission_percentage, tier_percentage,
    previous_tier_percentage, computed_amount, amount, payout_status, scheduled_for
  )
  select registration, p.payee_id, p.role, p.commission_percentage, p.tier_percentage,
    p.previous_tier_percentage, p.computed_amount, p.amount, 'pending', p.scheduled_for
  from jsonb_to_recordset(payouts) as p(
    payee_id uuid, role varchar, commission_percentage numeric, tier_percentage numeric,
    previous_tier_percentage numeric, computed_amount numeric, amount numeric, scheduled_for timestamptz
  );

  return true;
end;
$$;

revoke all on function public.s_complete_registration(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.s_complete_registration(uuid, uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
