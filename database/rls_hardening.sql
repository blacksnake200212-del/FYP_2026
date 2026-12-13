-- ============================================================================
-- SDAS - SECURITY HARDENING (run AFTER schema.sql, and again after EVERY schema.sql run)
-- ============================================================================
-- WHY: schema.sql lets the "anon" key do almost everything, and that key is inside the
-- ESP32, both apps and the web page, so it is public. This file decides who may do what:
--
--   * Public (anon key, no login): read readings / alerts / dams / app_config / public views,
--     submit a flood report (always PENDING), post a chat message as CITIZEN, register a
--     push token.
--   * ESP32 node (anon key + "x-device-key" header that matches private.device_keys):
--     insert readings, read commands, change only the "status" of a command.
--   * PENDING account (anyone who signs up): can sign in and read its own profile, nothing else.
--   * OPERATOR / ADMIN (promoted by an admin): send gate commands, manage contacts, alerts,
--     SMS jobs, flood reports, operator chat messages, audit log.
--   * ADMIN only: app_config (update links), dam limits, reading the audit log.
--
-- BEFORE RUNNING THIS FILE (see database/README.md, "Access rules"):
--   1. Flash the ESP32 with the firmware that sends the x-device-key header, and set
--      SDAS_DEVICE_KEY in firmware/SDAS_ESP32_Firmware/secrets.h.
--   2. Register the SAME key's hash in private.device_keys (schema.sql section 21).
--   Otherwise the node can no longer upload readings or pick up commands.
--
-- AFTER RUNNING IT: new sign-ups are PENDING. Promote real operators by hand:
--   UPDATE public.profiles SET role = 'OPERATOR' WHERE email = 'operator@example.com';
-- and check that no stranger already has OPERATOR / ADMIN:
--   SELECT email, role, created_at FROM public.profiles ORDER BY created_at;
-- ============================================================================


-- ---------------------------------------------------------------------------
-- 0. Helper checks used by the policies below
-- ---------------------------------------------------------------------------
-- They run as their owner, so they can read profiles / private.device_keys without the
-- caller needing access, and policies on profiles cannot recurse into themselves.

CREATE OR REPLACE FUNCTION public.is_operator()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.user_id = auth.uid() AND p.role IN ('OPERATOR', 'ADMIN')
    );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.user_id = auth.uid() AND p.role = 'ADMIN'
    );
$$;

-- True only when the HTTP request carries an "x-device-key" header whose SHA-256 matches a
-- row in private.device_keys (the same key the node already uses for get_sms_recipients).
CREATE OR REPLACE FUNCTION public.is_device()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
DECLARE
    k TEXT;
BEGIN
    BEGIN
        k := current_setting('request.headers', true)::json ->> 'x-device-key';
    EXCEPTION WHEN others THEN
        RETURN false;   -- not an HTTP request (SQL editor, realtime, cron)
    END;
    IF k IS NULL OR length(k) < 12 THEN
        RETURN false;
    END IF;
    RETURN EXISTS (
        SELECT 1 FROM private.device_keys d
        WHERE d.key_hash = encode(digest(k, 'sha256'), 'hex')
    );
END;
$$;

REVOKE ALL ON FUNCTION public.is_operator() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin()    FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_device()   FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_operator() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin()    TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_device()   TO anon, authenticated;


-- ---------------------------------------------------------------------------
-- 1. Profiles: sign-up gives a PENDING account; only an admin promotes it
-- ---------------------------------------------------------------------------
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_role_check CHECK (role IN ('PENDING', 'OPERATOR', 'ADMIN'));
ALTER TABLE public.profiles ALTER COLUMN role SET DEFAULT 'PENDING';

DROP POLICY IF EXISTS "Allow users read own profile" ON public.profiles;
CREATE POLICY "Allow users read own profile"
ON public.profiles FOR SELECT TO authenticated
USING (user_id = auth.uid() OR public.is_admin());

-- No INSERT / UPDATE / DELETE policies: the sign-up trigger below creates the row, and roles
-- are changed by an admin in the Supabase Table Editor or SQL editor.
DROP POLICY IF EXISTS "Allow insert profiles" ON public.profiles;
DROP POLICY IF EXISTS "Allow insert own operator profile" ON public.profiles;
REVOKE ALL ON public.profiles FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM authenticated;

-- Create the profile automatically at sign-up, always as PENDING. The role a user types
-- into the sign-up form (raw_user_meta_data) is ignored on purpose.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (user_id, email, full_name, role)
    VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data->>'full_name', 'PENDING')
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();


-- ---------------------------------------------------------------------------
-- 2. Commands: operators create them, only the node changes their status
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow operators insert commands" ON public.commands;
CREATE POLICY "Allow operators insert commands"
ON public.commands FOR INSERT TO authenticated
WITH CHECK (
    public.is_operator()
    AND (issued_by IS NULL OR issued_by = auth.uid())
    AND status = 'PENDING'
);

DROP POLICY IF EXISTS "Allow operators read commands" ON public.commands;
CREATE POLICY "Allow operators read commands"
ON public.commands FOR SELECT TO anon, authenticated
USING (public.is_operator() OR public.is_device());

DROP POLICY IF EXISTS "Allow operators update commands" ON public.commands;
DROP POLICY IF EXISTS "Allow node update command status" ON public.commands;
CREATE POLICY "Allow node update command status"
ON public.commands FOR UPDATE TO anon
USING (public.is_device())
WITH CHECK (public.is_device());

REVOKE INSERT, UPDATE, DELETE ON public.commands FROM anon;
GRANT UPDATE (status) ON public.commands TO anon;          -- the node may touch status only
REVOKE UPDATE, DELETE ON public.commands FROM authenticated;


-- ---------------------------------------------------------------------------
-- 3. Readings, forecasts and alerts: only the node (or an operator) may write
-- ---------------------------------------------------------------------------
-- The node posts to the sensor_telemetry view; its INSTEAD OF trigger inserts into readings
-- as the caller, so this policy applies to that path too.
DROP POLICY IF EXISTS "Allow device insert readings" ON public.readings;
CREATE POLICY "Allow device insert readings"
ON public.readings FOR INSERT TO anon, authenticated
WITH CHECK (public.is_device());
REVOKE UPDATE, DELETE ON public.readings FROM anon, authenticated;

-- Nothing in the project writes forecasts with a public key; the service role still can.
DROP POLICY IF EXISTS "Allow service insert forecasts" ON public.forecasts;
REVOKE INSERT, UPDATE, DELETE ON public.forecasts FROM anon, authenticated;

-- Automatic alerts come from the readings trigger (runs as owner). Manual alerts come from
-- operators (Contacts broadcast, Alerts & SMS screen).
DROP POLICY IF EXISTS "Allow insert alerts" ON public.alerts;
CREATE POLICY "Allow insert alerts"
ON public.alerts FOR INSERT TO anon, authenticated
WITH CHECK (public.is_operator() OR public.is_device());
REVOKE UPDATE, DELETE ON public.alerts FROM anon, authenticated;


-- ---------------------------------------------------------------------------
-- 4. Operator-only tables
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow operators manage sms_jobs" ON public.sms_jobs;
CREATE POLICY "Allow operators manage sms_jobs"
ON public.sms_jobs FOR ALL TO authenticated
USING (public.is_operator())
WITH CHECK (public.is_operator());
REVOKE ALL ON public.sms_jobs FROM anon;

-- Audit log: operators write their own rows, admins read.
DROP POLICY IF EXISTS "Allow insert audit_log" ON public.audit_log;
CREATE POLICY "Allow insert audit_log"
ON public.audit_log FOR INSERT TO authenticated
WITH CHECK (user_id = auth.uid() AND public.is_operator());

DROP POLICY IF EXISTS "Allow admins read audit_log" ON public.audit_log;
CREATE POLICY "Allow admins read audit_log"
ON public.audit_log FOR SELECT TO authenticated
USING (public.is_admin());
REVOKE ALL ON public.audit_log FROM anon;
REVOKE UPDATE, DELETE ON public.audit_log FROM authenticated;

-- Push tokens: the public app may register a token (insert, ignore duplicates) but not
-- list, change or delete anyone's tokens.
DROP POLICY IF EXISTS "Allow select push_tokens" ON public.push_tokens;
REVOKE SELECT, UPDATE, DELETE ON public.push_tokens FROM anon;

-- Dams: everyone may read; only admins change limits.
DROP POLICY IF EXISTS "Allow operators manage dams" ON public.dams;
CREATE POLICY "Allow operators manage dams"
ON public.dams FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());
REVOKE INSERT, UPDATE, DELETE ON public.dams FROM anon;

-- App config: everyone may read (update banner); only admins may change the links.
DROP POLICY IF EXISTS "Allow admins manage app_config" ON public.app_config;
CREATE POLICY "Allow admins manage app_config"
ON public.app_config FOR ALL TO authenticated
USING (public.is_admin())
WITH CHECK (public.is_admin());
REVOKE INSERT, UPDATE, DELETE ON public.app_config FROM anon;


-- ---------------------------------------------------------------------------
-- 5. Public submissions: the server decides the trusted fields, not the client
-- ---------------------------------------------------------------------------
-- Flood reports: the public may submit, always as PENDING and unverified; operators verify.
DROP POLICY IF EXISTS "Allow insert flood_reports" ON public.flood_reports;
CREATE POLICY "Allow insert flood_reports"
ON public.flood_reports FOR INSERT TO anon, authenticated
WITH CHECK (
    public.is_operator()
    OR (status = 'PENDING' AND verified_by IS NULL AND verified_at IS NULL)
);

DROP POLICY IF EXISTS "Allow update flood_reports" ON public.flood_reports;
CREATE POLICY "Allow update flood_reports"
ON public.flood_reports FOR UPDATE TO authenticated
USING (public.is_operator())
WITH CHECK (public.is_operator());
REVOKE UPDATE, DELETE ON public.flood_reports FROM anon;
REVOKE DELETE ON public.flood_reports FROM authenticated;

-- Community chat: the public posts as CITIZEN only; OPERATOR / SYSTEM messages need an operator.
DROP POLICY IF EXISTS "Allow public insert community_messages" ON public.community_messages;
CREATE POLICY "Allow public insert community_messages"
ON public.community_messages FOR INSERT TO anon, authenticated
WITH CHECK (
    public.is_operator()
    OR (sender_role = 'CITIZEN' AND COALESCE(is_system, false) = false)
);
REVOKE UPDATE, DELETE ON public.community_messages FROM anon, authenticated;


-- ---------------------------------------------------------------------------
-- 6. Emergency phone numbers (the node gets them through rpc/get_sms_recipients)
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Allow read contacts" ON public.contacts;
DROP POLICY IF EXISTS "Allow manage contacts" ON public.contacts;
DROP POLICY IF EXISTS "Allow operators manage contacts" ON public.contacts;
CREATE POLICY "Allow operators manage contacts"
ON public.contacts FOR ALL TO authenticated
USING (public.is_operator())
WITH CHECK (public.is_operator());
REVOKE ALL ON public.contacts FROM anon;


-- ---------------------------------------------------------------------------
-- 7. Views: make them obey the caller's rules instead of their owner's
-- ---------------------------------------------------------------------------
-- A plain view runs with its owner's rights, which skips every policy above. With
-- security_invoker each view is checked against the caller's policies on the real table
-- (PostgreSQL 15+, which all current Supabase projects use).
DO $$
DECLARE v TEXT;
BEGIN
    FOREACH v IN ARRAY ARRAY[
        'sensor_telemetry', 'dam_alerts', 'operator_commands', 'emergency_contacts',
        'public_status', 'public_status_v1', 'public_dam_status_view'
    ] LOOP
        IF to_regclass('public.' || v) IS NOT NULL THEN
            EXECUTE format('ALTER VIEW public.%I SET (security_invoker = true)', v);
        END IF;
    END LOOP;
END $$;

-- Belt and braces: no writes through the compatibility views except the node's telemetry
-- insert into sensor_telemetry (handled by its INSTEAD OF trigger and the readings policy).
REVOKE UPDATE, DELETE ON public.sensor_telemetry FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.dam_alerts FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.operator_commands FROM anon, authenticated;
REVOKE ALL ON public.emergency_contacts FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.emergency_contacts FROM authenticated;
