-- Migration 027: exact sale totals, a safe undo, and the payout lock.
-- Only adds things, so code that doesn't know about them keeps working.

-- 1. Migration 007's lock was missing from the live database: one person
-- can have only one payout per sale.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 's_sales_payouts_registration_payee_unique') then
    alter table public.s_sales_payouts
      add constraint s_sales_payouts_registration_payee_unique unique (registration_id, payee_id);
  end if;
end $$;

-- 2. The total the customer agreed to pay, exactly as entered.
-- mrp_at_submission is a per-sq.yd rate rounded to 2 decimals, so
-- multiplying it back by the plot size could be some rupees off. NULL on
-- sales submitted before this migration; those still use the rate.
alter table public.s_new_registrations add column if not exists final_total_amount numeric(15,2);

-- 3. Undoes "Registration Done" as one step. The payouts are locked before
-- they are checked, so one being marked paid at the same moment either
-- blocks the undo or finds its payout already gone. A payout that was paid
-- can never be deleted. Service role only.
create or replace function public.s_undo_registration(registration uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  paid integer;
  removed integer;
begin
  perform 1 from public.s_new_registrations r
  where r.id = registration and r.status = 'registration_done'
  for update;
  if not found then
    return jsonb_build_object('result', 'changed');
  end if;

  -- Lock every payout first, whatever its status, and only then count. In a
  -- single query the status filter runs before the lock, and a payout paid
  -- in between is missed.
  perform 1 from public.s_sales_payouts p where p.registration_id = registration for update;
  select count(*) into paid
  from public.s_sales_payouts p
  where p.registration_id = registration and p.payout_status = 'completed';
  if paid > 0 then
    return jsonb_build_object('result', 'paid', 'count', paid);
  end if;

  delete from public.s_sales_payouts p where p.registration_id = registration;
  get diagnostics removed = row_count;

  update public.s_new_registrations r
  set status = 'pending_registration', registration_done_by = null, registration_done_at = null
  where r.id = registration;

  return jsonb_build_object('result', 'undone', 'count', removed);
end;
$$;

revoke all on function public.s_undo_registration(uuid) from public, anon, authenticated;
grant execute on function public.s_undo_registration(uuid) to service_role;

notify pgrst, 'reload schema';
