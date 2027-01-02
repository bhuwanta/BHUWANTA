-- Google Ads brings people to the website form, so both are one source with one page under Leads in the side menu.
-- The key stays 'website': reports and saved filters use it. 'google ads' also catches leads from the Google Ads webhook.
update public.lead_sources
set name = 'Google Ads (Website form)', match_terms = array['website', 'google ads']
where key = 'website';
delete from public.lead_sources where key = 'google_ads' and is_system;
