-- SDAS: allow deleting a user in Supabase Authentication.
-- Problem: "Failed to delete selected users: Database error deleting user".
-- Three tables point at auth.users WITHOUT "ON DELETE", so Postgres refuses to delete a user
-- who has ever sent a gate command, written an audit row or verified a flood report.
-- Fix: keep those history rows and just clear the user link (ON DELETE SET NULL).
-- Run once in Supabase -> SQL Editor. Safe to run again.

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT tc.table_name, tc.constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND (tc.table_name, kcu.column_name) IN (('commands', 'issued_by'), ('audit_log', 'user_id'), ('flood_reports', 'verified_by'))
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.table_name, r.constraint_name);
  END LOOP;
END $$;

ALTER TABLE public.commands
  ADD CONSTRAINT commands_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.audit_log
  ADD CONSTRAINT audit_log_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.flood_reports
  ADD CONSTRAINT flood_reports_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES auth.users(id) ON DELETE SET NULL;
