-- CRM "Bulk Sender": Admin can view (browse leads); sending needs 'edit'. Super Admin sees every module.
insert into public.role_permissions (role_id, module_name, access_level)
select r.id, 'bulk_sender', 'view' from public.roles r
where r.name = 'Admin'
  and not exists (select 1 from public.role_permissions p where p.role_id = r.id and p.module_name = 'bulk_sender');
