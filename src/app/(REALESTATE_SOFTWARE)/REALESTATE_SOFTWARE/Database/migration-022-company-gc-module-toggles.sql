-- Migration 022: Company (ceo) and Governing Council become switchable on
-- six modules they used to have unconditionally: Dashboard, Areas &
-- Projects, Settings, New Registration, Registration Status, My Wallet.
-- Both are added as ENABLED here, so nobody loses a page when the code
-- ships; IT switches them off from the Modules page if wanted.
-- Payouts is for the Operation Manager and Company only: Governing
-- Council is removed (the code refuses it too).
-- enabled_roles is jsonb (an array of role codes).
update public.s_modules m
set enabled_roles = (
  select coalesce(jsonb_agg(distinct r), '[]'::jsonb)
  from jsonb_array_elements_text(coalesce(m.enabled_roles, '[]'::jsonb) || '["ceo","governing_council"]'::jsonb) as r
)
where m.module_key in ('dashboard','areas_projects','settings','new_registration','registration_status','wallet');

update public.s_modules
set enabled_roles = coalesce(enabled_roles, '[]'::jsonb) - 'governing_council'
where module_key = 'payouts';

-- Payouts: the Operation Manager becomes switchable too; added as enabled
-- so nothing changes until IT switches it off.
update public.s_modules
set enabled_roles = coalesce(enabled_roles, '[]'::jsonb) || '["operation_manager"]'::jsonb
where module_key = 'payouts' and not (coalesce(enabled_roles, '[]'::jsonb) ? 'operation_manager');

-- Visualize Hierarchy: the Operation Manager becomes switchable; added as
-- enabled so nothing changes until IT switches it off.
update public.s_modules
set enabled_roles = coalesce(enabled_roles, '[]'::jsonb) || '["operation_manager"]'::jsonb
where module_key = 'hierarchy_visualizer' and not (coalesce(enabled_roles, '[]'::jsonb) ? 'operation_manager');
