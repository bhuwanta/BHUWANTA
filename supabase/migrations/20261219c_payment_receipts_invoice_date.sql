-- The invoice date picked on /receipt (defaults to today in IST).
alter table public.payment_receipts add column if not exists invoice_date date;
