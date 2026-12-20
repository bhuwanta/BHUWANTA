-- Message templates: created in the CRM, submitted to Meta (WhatsApp), reusable for email.
create table if not exists public.message_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  display_name text,
  category text not null default 'MARKETING' check (category in ('MARKETING','UTILITY')),
  language text not null default 'en',
  body text not null,
  header_type text not null default 'NONE' check (header_type in ('NONE','TEXT','IMAGE','VIDEO','DOCUMENT')),
  header_text text,
  header_media_url text,
  footer text,
  buttons jsonb not null default '[]'::jsonb,
  channels text[] not null default '{whatsapp}',
  email_subject text,
  meta_template_id text,
  status text not null default 'DRAFT',
  rejected_reason text,
  quality text,
  is_imported boolean not null default false,
  has_numbered_variables boolean not null default false,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  last_error text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, language)
);
create index if not exists message_templates_meta_id_idx on public.message_templates (meta_template_id);
create index if not exists message_templates_status_idx on public.message_templates (status);
alter table public.message_templates enable row level security;

-- Public bucket for template header media (WhatsApp fetches the file from a public link when sending).
insert into storage.buckets (id, name, public) values ('template-media', 'template-media', true) on conflict (id) do nothing;
