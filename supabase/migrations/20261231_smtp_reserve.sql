-- Reserves n sends against today's limit in one step, so two people sending at once can't go over it.
-- Returns the new count, or null when there isn't room. Refund failures with smtp_add_sent(id, -failed).
create or replace function public.smtp_reserve(p_id uuid, p_n integer)
returns integer language sql security definer set search_path = public as $$
  update public.smtp_accounts
     set sent_today = (case when sent_day = (now() at time zone 'Asia/Kolkata')::date then sent_today else 0 end) + p_n,
         sent_day = (now() at time zone 'Asia/Kolkata')::date
   where id = p_id and is_active
     and p_n > 0
     and (case when sent_day = (now() at time zone 'Asia/Kolkata')::date then sent_today else 0 end) + p_n <= daily_limit
  returning sent_today;
$$;
revoke all on function public.smtp_reserve(uuid, integer) from public, anon, authenticated;

-- Never let a refund push the count below zero.
create or replace function public.smtp_add_sent(p_id uuid, p_n integer)
returns integer language sql security definer set search_path = public as $$
  update public.smtp_accounts
     set sent_today = greatest(0, case when sent_day = (now() at time zone 'Asia/Kolkata')::date then sent_today + p_n else greatest(p_n, 0) end),
         sent_day = (now() at time zone 'Asia/Kolkata')::date
   where id = p_id
  returning sent_today;
$$;
revoke all on function public.smtp_add_sent(uuid, integer) from public, anon, authenticated;
