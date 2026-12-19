-- Meta (Facebook) Lead Ads integration, ported from the Mee Sampadha CRM.
--
-- Bhuwanta's `projects` table holds real-estate projects, so the Meta clients (one per
-- connected Facebook Page) live in their own table, `meta_clients`. Leads still go into
-- `leads`; a form can be linked to a real-estate project (meta_forms.lead_project_id).
--
-- Every new table has RLS on and no policies: only the service role (server code, after
-- the CRM permission check) reads them. project_integrations holds Page access tokens.

create table if not exists public.meta_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  client_name text,
  location text default '',
  email text default '',
  phone_numbers text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.meta_accounts (
  id uuid primary key default gen_random_uuid(),
  fb_user_id text not null unique,
  fb_name text,
  connected_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_integrations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references public.meta_clients(id) on delete cascade,
  provider text not null default 'meta',
  page_id text,
  page_name text,
  access_token text,
  token_type text,
  is_connected boolean not null default false,
  webhook_subscribed boolean not null default false,
  last_synced_at timestamptz,
  meta_account_id uuid references public.meta_accounts(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists project_integrations_page_id_key on public.project_integrations(page_id) where page_id is not null;

create table if not exists public.client_connect_tokens (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.meta_clients(id) on delete cascade,
  token text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  pending_pages jsonb,
  pending_pages_expires_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.meta_forms
  add column if not exists project_id uuid references public.meta_clients(id) on delete set null,
  add column if not exists project_name text,
  add column if not exists is_active boolean not null default true,
  add column if not exists form_name text,
  add column if not exists status text,
  add column if not exists leads_count integer not null default 0,
  add column if not exists last_lead_at timestamptz,
  add column if not exists lead_project_id uuid references public.projects(id) on delete set null;

alter table public.leads
  add column if not exists form_id text,
  add column if not exists project_id uuid,
  add column if not exists enquiry_count integer not null default 1,
  add column if not exists last_enquiry_at timestamptz,
  add column if not exists enquiry_projects text[] not null default '{}';

alter table public.lead_activities
  add column if not exists description text,
  add column if not exists metadata jsonb;

create index if not exists leads_form_id_idx on public.leads(form_id);
create index if not exists lead_activities_leadgen_id_idx on public.lead_activities((metadata->>'_leadgen_id'));

alter table public.meta_clients enable row level security;
alter table public.meta_accounts enable row level security;
alter table public.project_integrations enable row level security;
alter table public.client_connect_tokens enable row level security;

-- The Admin role can see the Meta page (Super Admin already has every module).
insert into public.role_permissions (role_id, module_name, access_level)
select r.id, 'meta', 'view' from public.roles r
where r.name = 'Admin'
  and not exists (select 1 from public.role_permissions rp where rp.role_id = r.id and rp.module_name = 'meta');
