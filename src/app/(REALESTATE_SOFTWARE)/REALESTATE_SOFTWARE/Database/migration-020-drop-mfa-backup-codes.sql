-- Migration 020: backup codes removed from the MFA feature by decision —
-- they were a way in without the phone. A lost phone is now handled only by
-- IT ("Reset two-step sign-in" / scripts/mfa-emergency.mjs).
drop table if exists public.s_mfa_backup_codes;
