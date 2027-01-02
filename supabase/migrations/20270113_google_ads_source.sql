-- Leads from Google Ads get their own source, and with it their own page under Leads in the side menu.
-- Built in (is_system) because the website form, the WhatsApp bot and the Google Ads webhook write this exact name.
insert into public.lead_sources (name, key, match_terms, is_system, sort_order)
select 'Google Ads', 'google_ads', array['google ads'], true, 15
where not exists (select 1 from public.lead_sources where key = 'google_ads');
