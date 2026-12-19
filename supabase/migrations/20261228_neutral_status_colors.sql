-- Only "New" and "Rejected" keep a badge colour; every other status is neutral slate.
update public.lead_statuses
set color_bg='bg-slate-100', color_text='text-slate-700', color_border='border-slate-200'
where lower(key) not in ('new','rejected');
notify pgrst, 'reload schema';
