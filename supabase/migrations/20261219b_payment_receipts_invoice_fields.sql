-- Invoice layout fields (project, plot no., location, payment type/mode, notes).
alter table public.payment_receipts
  add column if not exists address text,
  add column if not exists project_name text,
  add column if not exists plot_no text,
  add column if not exists location text,
  add column if not exists payment_towards text,
  add column if not exists payment_mode text,
  add column if not exists transaction_ref text,
  add column if not exists notes text;
