-- The Meta page kept a green dot after Facebook had ended the login, so nobody knew that leads had stopped.
alter table public.project_integrations add column if not exists connection_lost_at timestamptz;
comment on column public.project_integrations.connection_lost_at is 'When Facebook first refused the saved login (password changed, access removed); null = working. Cleared by connecting again';
notify pgrst, 'reload schema';
