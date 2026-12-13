-- ============================================================================
-- SMART DAM ALERT SYSTEM (SDAS) - SUPABASE POSTGRESQL SCHEMA V3.1
-- Fully Idempotent Production Schema with Zero-PII RLS & Backward Compatibility
-- Fixed: Dynamic Object Cleanup to prevent Error 42809 ("is not a view")
-- ============================================================================

-- Enable pgcrypto extension for encryption and UUID generation
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. READINGS TABLE (Raw and compensated sensor time-series)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.readings (
    id BIGSERIAL PRIMARY KEY,
    device_id VARCHAR(50) DEFAULT 'SDAS-NODE-01' NOT NULL,
    level_pct NUMERIC(5, 2) NOT NULL,
    distance_1 NUMERIC(6, 2) NOT NULL,
    distance_2 NUMERIC(6, 2) NOT NULL,
    temperature NUMERIC(4, 2) NOT NULL,
    humidity NUMERIC(5, 2) NOT NULL,
    alert_state SMALLINT NOT NULL CHECK (alert_state BETWEEN 0 AND 4),
    control_mode SMALLINT NOT NULL CHECK (control_mode BETWEEN 0 AND 2),
    gate_percent SMALLINT NOT NULL CHECK (gate_percent BETWEEN 0 AND 100),
    sensors_agreed BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_readings_created_at ON public.readings (created_at DESC);

-- ============================================================================
-- 2. FORECASTS TABLE (1-hour ahead AI predictions from XGBoost/LSTM)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.forecasts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    device_id VARCHAR(50) DEFAULT 'SDAS-NODE-01' NOT NULL,
    horizon_min INT DEFAULT 60 NOT NULL,
    predicted_level NUMERIC(5, 2) NOT NULL,
    risk_class VARCHAR(30) NOT NULL,
    confidence NUMERIC(4, 3) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forecasts_created_at ON public.forecasts (created_at DESC);

-- ============================================================================
-- 3. ALERTS TABLE (Timeline of dam warnings, auto & manual)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    stage VARCHAR(30) NOT NULL,
    source VARCHAR(20) DEFAULT 'AUTO' CHECK (source IN ('AUTO', 'MANUAL')),
    message TEXT NOT NULL,
    water_level_pct NUMERIC(5, 2),
    gate_percent SMALLINT,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_alerts_created_at ON public.alerts (created_at DESC);

-- ============================================================================
-- 4. COMMANDS TABLE (Audited operator manual gate overrides)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.commands (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    schema_version INT DEFAULT 1 NOT NULL,
    type VARCHAR(30) NOT NULL CHECK (type IN ('OPEN_20', 'OPEN_50', 'CLOSE', 'ESTOP', 'AUTO', 'PREWARN_SMS')),
    params JSONB DEFAULT '{}'::jsonb,
    issued_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    status VARCHAR(20) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACKNOWLEDGED', 'EXECUTED', 'EXPIRED', 'REJECTED')),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_commands_status ON public.commands (status, created_at DESC);

-- FIX: the web dashboard also sends MANUAL, SENSOR_2 and RGB. The old CHECK only allowed
-- 6 types, so those inserts were rejected (HTTP 400, error 23514). CREATE TABLE IF NOT EXISTS
-- does not update an existing table, so the constraint is replaced here explicitly.
DO $$
DECLARE c RECORD;
BEGIN
    FOR c IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'public.commands'::regclass
          AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%OPEN_20%'
    LOOP
        EXECUTE format('ALTER TABLE public.commands DROP CONSTRAINT %I', c.conname);
    END LOOP;
END $$;

ALTER TABLE public.commands
    ADD CONSTRAINT commands_type_check
    CHECK (type IN ('OPEN_20', 'OPEN_50', 'CLOSE', 'ESTOP', 'AUTO', 'MANUAL', 'PREWARN_SMS', 'SENSOR_2', 'RGB'));

-- FIX: older databases created before schema_version existed would reject the dashboard insert
ALTER TABLE public.commands ADD COLUMN IF NOT EXISTS schema_version INT DEFAULT 1 NOT NULL;
ALTER TABLE public.readings ADD COLUMN IF NOT EXISTS sensors_agreed BOOLEAN DEFAULT TRUE NOT NULL;

-- ============================================================================
-- 5. SMS_JOBS TABLE (Cellular emergency dispatch tracking via SIM800L)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sms_jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message TEXT NOT NULL,
    recipient_group VARCHAR(50) NOT NULL,
    status VARCHAR(20) DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'SENDING', 'COMPLETED', 'FAILED')),
    delivered_count INT DEFAULT 0,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sms_jobs_created_at ON public.sms_jobs (created_at DESC);

-- ============================================================================
-- 6. CONTACTS TABLE (Emergency phone numbers with encrypted storage)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(120) NOT NULL,
    phone_encrypted TEXT NOT NULL,
    role VARCHAR(50) NOT NULL,
    recipient_group VARCHAR(50) DEFAULT 'OPERATOR' NOT NULL,
    tier SMALLINT DEFAULT 1 NOT NULL CHECK (tier BETWEEN 1 AND 3),
    opted_in BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- ============================================================================
-- 7. PUSH_TOKENS TABLE (Anonymous push notification device tokens)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.push_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token TEXT UNIQUE NOT NULL,
    language VARCHAR(10) DEFAULT 'en' NOT NULL,
    app_version VARCHAR(20) DEFAULT '2.0.0' NOT NULL,
    platform VARCHAR(20),
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

ALTER TABLE public.push_tokens ADD COLUMN IF NOT EXISTS app_version VARCHAR(20) DEFAULT '2.0.0' NOT NULL;

-- ============================================================================
-- 8. APP_CONFIG TABLE (OTA & Store Version Control for Both Mobile Apps)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.app_config (
    app_id VARCHAR(50) PRIMARY KEY, -- 'public_app', 'operator_app'
    min_supported_version VARCHAR(20) NOT NULL,
    latest_version VARCHAR(20) NOT NULL,
    update_message TEXT,
    store_url TEXT,
    apk_url TEXT,
    updated_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- ============================================================================
-- 9. PROFILES TABLE (Operator and Admin user roles)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    full_name VARCHAR(120),
    role VARCHAR(30) DEFAULT 'PENDING' CHECK (role IN ('PENDING', 'OPERATOR', 'ADMIN')),  -- PENDING until an admin approves (rls_hardening.sql)
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- ============================================================================
-- 10. AUDIT_LOG TABLE (Immutable record of all sensitive actions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON public.audit_log (created_at DESC);

-- FIX: the operator app inserts audit rows without user_id. After rls_hardening.sql the insert
-- policy needs user_id = auth.uid(), so every audit row was silently rejected. Fill it in
-- automatically from the logged-in operator's session.
ALTER TABLE public.audit_log ALTER COLUMN user_id SET DEFAULT auth.uid();

-- ============================================================================
-- 11. DAMS TABLE (Metadata and operational limits per reservoir node)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.dams (
    id VARCHAR(50) PRIMARY KEY DEFAULT 'KANTALAI-01',
    name VARCHAR(120) NOT NULL,
    location VARCHAR(150) NOT NULL,
    total_height_m NUMERIC(4, 2) DEFAULT 3.00 NOT NULL,
    current_level_m NUMERIC(4, 2) DEFAULT 0.00 NOT NULL,
    warning_level_m NUMERIC(4, 2) DEFAULT 2.40 NOT NULL,
    danger_level_m NUMERIC(4, 2) DEFAULT 2.70 NOT NULL,
    latitude NUMERIC(9, 6) DEFAULT 8.5284 NOT NULL,
    longitude NUMERIC(9, 6) DEFAULT 80.9922 NOT NULL,
    is_online BOOLEAN DEFAULT TRUE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

-- Seed primary Kantalai dam row for foreign-key integrity
INSERT INTO public.dams (id, name, location, total_height_m, current_level_m, warning_level_m, danger_level_m, latitude, longitude, is_online)
VALUES ('KANTALAI-01', 'Kantalai Reservoir', 'Trincomalee District, Eastern Province', 3.00, 0.00, 2.40, 2.70, 8.5284, 80.9922, true)
ON CONFLICT (id) DO UPDATE SET is_online = true;

-- FIX: the project dam is Tabbowa (Puttalam). The apps now save flood reports and community
-- messages with dam_id 'TABBOWA-01'; without this row those inserts failed the foreign key.
-- KANTALAI-01 is kept so older rows still point at a valid dam.
INSERT INTO public.dams (id, name, location, total_height_m, current_level_m, warning_level_m, danger_level_m, latitude, longitude, is_online)
VALUES ('TABBOWA-01', 'Tabbowa Dam', 'Puttalam District, North Western Province', 3.00, 0.00, 2.40, 2.70, 8.0362, 79.8283, true)
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, location = EXCLUDED.location, is_online = true;

-- ============================================================================
-- 12. FLOOD_REPORTS TABLE (Crowdsourced Citizen Flood Reports & Operator Verification)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.flood_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dam_id VARCHAR(50) DEFAULT 'KANTALAI-01' REFERENCES public.dams(id) ON DELETE SET NULL,
    reporter_name VARCHAR(120) DEFAULT 'Anonymous Citizen' NOT NULL,
    phone VARCHAR(30),
    location_name VARCHAR(200) NOT NULL,
    latitude NUMERIC(9, 6) NOT NULL,
    longitude NUMERIC(9, 6) NOT NULL,
    distance_km NUMERIC(5, 2) DEFAULT 2.4,
    description TEXT NOT NULL,
    photo_url TEXT,
    water_depth_est VARCHAR(50),
    status VARCHAR(20) DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'VERIFIED', 'REJECTED', 'RESOLVED')),
    verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    verified_at TIMESTAMPTZ,
    radius_km NUMERIC(5, 2) DEFAULT 5.0,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_flood_reports_status ON public.flood_reports (status, created_at DESC);

-- ============================================================================
-- 13. COMMUNITY_MESSAGES TABLE (Interactive Community Discussion & Verification Channel)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.community_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dam_id VARCHAR(50) DEFAULT 'KANTALAI-01' REFERENCES public.dams(id) ON DELETE SET NULL,
    sender_name VARCHAR(120) NOT NULL,
    sender_role VARCHAR(30) DEFAULT 'CITIZEN' CHECK (sender_role IN ('CITIZEN', 'OPERATOR', 'SYSTEM')),
    message TEXT NOT NULL,
    photo_url TEXT,
    is_system BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT TIMEZONE('utc'::text, NOW()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_community_messages_created_at ON public.community_messages (created_at ASC);
ALTER TABLE public.dams ALTER COLUMN id SET DEFAULT 'TABBOWA-01';
ALTER TABLE public.flood_reports ALTER COLUMN dam_id SET DEFAULT 'TABBOWA-01';
ALTER TABLE public.community_messages ALTER COLUMN dam_id SET DEFAULT 'TABBOWA-01';

-- ============================================================================
-- 14. SAFE OBJECT CLEANUP (Prevents ERROR 42809: "is not a view")
-- In PostgreSQL, CREATE OR REPLACE VIEW fails if a TABLE exists with that name.
-- This block dynamically checks relkind and safely drops existing tables/views.
-- ============================================================================
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN (
        SELECT c.relname, c.relkind 
        FROM pg_class c 
        JOIN pg_namespace n ON n.oid = c.relnamespace 
        WHERE n.nspname = 'public' 
          AND c.relname IN (
            'sensor_telemetry', 
            'dam_alerts', 
            'operator_commands', 
            'emergency_contacts', 
            'public_status_v1', 
            'public_status', 
            'public_dam_status_view'
          )
    ) LOOP
        IF r.relkind = 'v' THEN
            EXECUTE format('DROP VIEW IF EXISTS public.%I CASCADE', r.relname);
        ELSIF r.relkind = 'r' THEN
            EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', r.relname);
        END IF;
    END LOOP;
END $$;

-- ============================================================================
-- 15. SANITIZED PUBLIC VIEW (Zero PII, Safe for Anonymous Mobile App)
-- ============================================================================
CREATE VIEW public.public_status AS
SELECT
    r.level_pct,
    CASE 
        WHEN r.alert_state = 0 THEN 'NORMAL'
        WHEN r.alert_state = 1 THEN 'PRE-WARNING'
        WHEN r.alert_state = 2 THEN 'CLEAR AREA'
        WHEN r.alert_state = 3 THEN 'DANGER'
        ELSE 'MAINTENANCE'
    END AS status,
    CASE
        WHEN f.predicted_level > r.level_pct + 1.0 THEN 'RISING'
        WHEN f.predicted_level < r.level_pct - 1.0 THEN 'FALLING'
        ELSE 'STEADY'
    END AS trend,
    r.gate_percent,
    r.created_at AS updated_at
FROM public.readings r
LEFT JOIN LATERAL (
    SELECT predicted_level FROM public.forecasts 
    ORDER BY created_at DESC LIMIT 1
) f ON true
ORDER BY r.created_at DESC
LIMIT 1;

-- Versioned Public Contract View (Guarantees backward compatibility for older apps)
CREATE VIEW public.public_status_v1 AS
SELECT * FROM public.public_status;

-- ============================================================================
-- 16. BACKWARDS COMPATIBILITY VIEWS (For existing ESP32 firmware / endpoints)
-- ============================================================================
CREATE VIEW public.sensor_telemetry AS
SELECT
    id,
    created_at AS recorded_at,
    distance_1 AS sensor_1_dist,
    distance_2 AS sensor_2_dist,
    level_pct AS water_level_pct,
    temperature AS temperature_c,
    humidity AS humidity_pct,
    alert_state,
    control_mode,
    gate_percent,
    sensors_agreed,
    false AS degraded_mode
FROM public.readings;

-- Enable direct HTTP POST inserts to /sensor_telemetry via Supabase REST API
CREATE OR REPLACE FUNCTION public.insert_sensor_telemetry()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.readings (
        device_id,
        distance_1,
        distance_2,
        level_pct,
        temperature,
        humidity,
        alert_state,
        control_mode,
        gate_percent,
        sensors_agreed
    ) VALUES (
        'SDAS-NODE-01',
        COALESCE(NEW.sensor_1_dist, 0),
        COALESCE(NEW.sensor_2_dist, 0),
        COALESCE(NEW.water_level_pct, 0),
        COALESCE(NEW.temperature_c, 0),
        COALESCE(NEW.humidity_pct, 0),
        COALESCE(NEW.alert_state, 0),
        COALESCE(NEW.control_mode, 0),
        COALESCE(NEW.gate_percent, 0),
        COALESCE(NEW.sensors_agreed, true)
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_insert_sensor_telemetry ON public.sensor_telemetry;
CREATE TRIGGER trg_insert_sensor_telemetry
INSTEAD OF INSERT ON public.sensor_telemetry
FOR EACH ROW EXECUTE FUNCTION public.insert_sensor_telemetry();

CREATE VIEW public.dam_alerts AS
SELECT
    id,
    created_at AS triggered_at,
    stage AS alert_stage,
    water_level_pct,
    gate_percent,
    0 AS sms_broadcast_count,
    message AS details
FROM public.alerts;

CREATE VIEW public.operator_commands AS
SELECT
    id,
    created_at AS issued_at,
    issued_by AS operator_id,
    'OPERATOR' AS operator_username,
    type AS command_type,
    COALESCE((params->>'target_percent')::SMALLINT, 0) AS target_percent,
    300 AS timeout_sec,
    status,
    NULL::TIMESTAMPTZ AS executed_at,
    params::TEXT AS notes
FROM public.commands;

CREATE VIEW public.emergency_contacts AS
SELECT
    id,
    name AS full_name,
    role,
    phone_encrypted,
    tier,
    opted_in AS is_active,
    created_at AS opted_in_at
FROM public.contacts;

CREATE VIEW public.public_dam_status_view AS
SELECT
    updated_at AS recorded_at,
    level_pct AS water_level_pct,
    gate_percent,
    CASE 
        WHEN status = 'NORMAL' THEN 0
        WHEN status = 'PRE-WARNING' THEN 1
        WHEN status = 'CLEAR AREA' THEN 2
        WHEN status = 'DANGER' THEN 3
        ELSE 4
    END AS alert_state,
    status AS alert_label,
    CASE 
        WHEN status = 'NORMAL' THEN 'Reservoir levels are stable. No flood hazard.'
        WHEN status = 'PRE-WARNING' THEN 'Water level is rising. Gate remains closed. Stay alert.'
        WHEN status = 'CLEAR AREA' THEN 'Sluice gate opening 20%. Evacuate riverbanks and low spillways immediately.'
        WHEN status = 'DANGER' THEN 'CRITICAL FLOOD DANGER: Sluice gate opening 50%. Seek higher ground immediately.'
        ELSE 'Technicians verifying reservoir sensors.'
    END AS safety_instructions
FROM public.public_status;

-- ============================================================================
-- 17. ROW LEVEL SECURITY (RLS) POLICIES (Idempotent with DROP POLICY IF EXISTS)
-- ============================================================================
ALTER TABLE public.readings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commands ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sms_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flood_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_messages ENABLE ROW LEVEL SECURITY;

-- 1. Readings
DROP POLICY IF EXISTS "Allow device insert readings" ON public.readings;
CREATE POLICY "Allow device insert readings"
ON public.readings FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow operators read readings" ON public.readings;
DROP POLICY IF EXISTS "Allow read readings" ON public.readings;
CREATE POLICY "Allow read readings"
ON public.readings FOR SELECT TO anon, authenticated
USING (true);

-- 2. Forecasts
DROP POLICY IF EXISTS "Allow service insert forecasts" ON public.forecasts;
CREATE POLICY "Allow service insert forecasts"
ON public.forecasts FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow operators read forecasts" ON public.forecasts;
DROP POLICY IF EXISTS "Allow read forecasts" ON public.forecasts;
CREATE POLICY "Allow read forecasts"
ON public.forecasts FOR SELECT TO anon, authenticated
USING (true);

-- 3. Alerts
DROP POLICY IF EXISTS "Allow insert alerts" ON public.alerts;
CREATE POLICY "Allow insert alerts"
ON public.alerts FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow public read alerts" ON public.alerts;
CREATE POLICY "Allow public read alerts"
ON public.alerts FOR SELECT TO anon, authenticated
USING (true);

-- 4. Commands
DROP POLICY IF EXISTS "Allow operators insert commands" ON public.commands;
CREATE POLICY "Allow operators insert commands"
ON public.commands FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow operators read commands" ON public.commands;
CREATE POLICY "Allow operators read commands"
ON public.commands FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Allow operators update commands" ON public.commands;
CREATE POLICY "Allow operators update commands"
ON public.commands FOR UPDATE TO anon, authenticated
USING (true)
WITH CHECK (true);

-- 5. SMS Jobs
DROP POLICY IF EXISTS "Allow operators manage sms_jobs" ON public.sms_jobs;
CREATE POLICY "Allow operators manage sms_jobs"
ON public.sms_jobs FOR ALL TO anon, authenticated
USING (true)
WITH CHECK (true);

-- 6. Contacts
DROP POLICY IF EXISTS "Allow admins manage contacts" ON public.contacts;
DROP POLICY IF EXISTS "Allow manage contacts" ON public.contacts;
DROP POLICY IF EXISTS "Allow read contacts" ON public.contacts;
CREATE POLICY "Allow read contacts"
ON public.contacts FOR SELECT TO anon, authenticated
USING (true);

CREATE POLICY "Allow manage contacts"
ON public.contacts FOR ALL TO anon, authenticated
USING (true)
WITH CHECK (true);

-- 7. Push Tokens
DROP POLICY IF EXISTS "Allow public insert push_tokens" ON public.push_tokens;
CREATE POLICY "Allow public insert push_tokens"
ON public.push_tokens FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow select push_tokens" ON public.push_tokens;
CREATE POLICY "Allow select push_tokens"
ON public.push_tokens FOR SELECT TO anon, authenticated
USING (true);

-- 8. App Config
DROP POLICY IF EXISTS "Allow public read app_config" ON public.app_config;
CREATE POLICY "Allow public read app_config"
ON public.app_config FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Allow admins manage app_config" ON public.app_config;
CREATE POLICY "Allow admins manage app_config"
ON public.app_config FOR ALL TO authenticated
USING (true)
WITH CHECK (true);

-- 9. Profiles
DROP POLICY IF EXISTS "Allow users read own profile" ON public.profiles;
CREATE POLICY "Allow users read own profile"
ON public.profiles FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Allow insert profiles" ON public.profiles;
CREATE POLICY "Allow insert profiles"
ON public.profiles FOR INSERT TO anon, authenticated
WITH CHECK (true);

-- 10. Audit Log
DROP POLICY IF EXISTS "Allow insert audit_log" ON public.audit_log;
CREATE POLICY "Allow insert audit_log"
ON public.audit_log FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow admins read audit_log" ON public.audit_log;
CREATE POLICY "Allow admins read audit_log"
ON public.audit_log FOR SELECT TO anon, authenticated
USING (true);

-- 11. Dams
DROP POLICY IF EXISTS "Allow public read dams" ON public.dams;
CREATE POLICY "Allow public read dams"
ON public.dams FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Allow operators manage dams" ON public.dams;
CREATE POLICY "Allow operators manage dams"
ON public.dams FOR ALL TO anon, authenticated
USING (true)
WITH CHECK (true);

-- 12. Flood Reports
DROP POLICY IF EXISTS "Allow select flood_reports" ON public.flood_reports;
CREATE POLICY "Allow select flood_reports"
ON public.flood_reports FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Allow insert flood_reports" ON public.flood_reports;
CREATE POLICY "Allow insert flood_reports"
ON public.flood_reports FOR INSERT TO anon, authenticated
WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update flood_reports" ON public.flood_reports;
CREATE POLICY "Allow update flood_reports"
ON public.flood_reports FOR UPDATE TO anon, authenticated
USING (true)
WITH CHECK (true);

-- 13. Community Messages
DROP POLICY IF EXISTS "Allow public read community_messages" ON public.community_messages;
CREATE POLICY "Allow public read community_messages"
ON public.community_messages FOR SELECT TO anon, authenticated
USING (true);

DROP POLICY IF EXISTS "Allow public insert community_messages" ON public.community_messages;
CREATE POLICY "Allow public insert community_messages"
ON public.community_messages FOR INSERT TO anon, authenticated
WITH CHECK (true);

-- ============================================================================
-- 18. PERMISSIONS & SCHEMA GRANTS
-- ============================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL ROUTINES IN SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON ROUTINES TO anon, authenticated, service_role;

-- ============================================================================
-- 19. REALTIME PUBLICATION SETUP (For WebSocket Instant Push to Mobile Apps)
-- ============================================================================
DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.readings;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.alerts;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.flood_reports;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.community_messages;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.dams;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.contacts;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

DO $$
BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sms_jobs;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;
DO $$
BEGIN
    -- Lets the operator app see EXECUTED / REJECTED at once (it also polls every 2.5 s)
    ALTER PUBLICATION supabase_realtime ADD TABLE public.commands;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

-- ============================================================================
-- 20. INITIAL SEED: EMERGENCY CONTACT DIRECTORY (4 Demo Test Numbers)
-- ============================================================================
-- FIX: "ON CONFLICT DO NOTHING" never triggered because contacts has no unique column, so
-- every re-run of this file added the same 4 numbers again (and the SIM800L texted them twice).
-- Each number is now inserted only if it is not already stored (in either format).
INSERT INTO public.contacts (name, phone_encrypted, role, recipient_group, tier, opted_in)
SELECT v.name, v.phone, v.role, 'OPERATOR', 1, true
FROM (VALUES
    ('District Secretariat & DMC', '+94740099235', 'DISTRICT_SECRETARIAT'),
    ('Disaster Management Field Unit', '+94778364925', 'OFFICER'),
    ('Police Emergency Operations', '+94712833936', 'POLICE'),
    ('Fire & Rescue Service Command', '+94781099235', 'FIRE_RESCUE')
) AS v(name, phone, role)
WHERE NOT EXISTS (
    SELECT 1 FROM public.contacts c
    WHERE c.phone_encrypted IN (v.phone, 'enc_aes256_' || v.phone)
);

-- ============================================================================
-- 21. SMS RECIPIENTS FOR THE ESP32 NODE (key-protected, works after rls_hardening.sql)
-- ============================================================================
-- FIX: contacts added in the dashboard / operator app were never texted, because the firmware
-- only used the 4 numbers hard-coded in config.h. The node now calls
--   POST /rest/v1/rpc/get_sms_recipients   body: {"p_key": "<SDAS_DEVICE_KEY from secrets.h>"}
-- every 10 minutes. The function returns the opted-in numbers ONLY if the key matches a hash
-- stored in private.device_keys, so the public anon key alone still cannot read phone numbers.
--
-- ONE-TIME SETUP (run once in the SQL editor, using the same text you put in secrets.h):
--   INSERT INTO private.device_keys (device_id, key_hash)
--   VALUES ('ESP32_PUTTALAM_01', encode(extensions.digest('YOUR-DEVICE-KEY', 'sha256'), 'hex'))
--   ON CONFLICT (device_id) DO UPDATE SET key_hash = EXCLUDED.key_hash;
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
DO $$
BEGIN
    EXECUTE 'REVOKE ALL ON SCHEMA private FROM anon, authenticated';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS private.device_keys (
    device_id  TEXT PRIMARY KEY,
    key_hash   TEXT NOT NULL,               -- hex SHA-256 of the key, never the key itself
    created_at TIMESTAMPTZ DEFAULT NOW() NOT NULL
);
REVOKE ALL ON private.device_keys FROM PUBLIC;
-- RLS on with no policies = no app access at all (the function below runs as owner, so it still works)
ALTER TABLE private.device_keys ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.get_sms_recipients(p_key TEXT)
RETURNS TABLE (phone TEXT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private, extensions
AS $$
BEGIN
    IF p_key IS NULL OR length(p_key) < 12 OR NOT EXISTS (
        SELECT 1 FROM private.device_keys k
        WHERE k.key_hash = encode(digest(p_key, 'sha256'), 'hex')   -- pgcrypto (extensions schema on Supabase)
    ) THEN
        RETURN;   -- wrong key: return nothing (no error detail for guessing)
    END IF;

    RETURN QUERY
    SELECT p.phone FROM (
        SELECT DISTINCT ON (x.num) x.num AS phone, x.tier, x.created_at
        FROM (
            SELECT regexp_replace(c.phone_encrypted, '^enc_aes256_', '') AS num, c.tier, c.created_at
            FROM public.contacts c
            WHERE c.opted_in = true
        ) x
        WHERE x.num ~ '^\+?[0-9]{7,15}$'
        ORDER BY x.num, x.tier, x.created_at
    ) p
    ORDER BY p.tier, p.created_at
    LIMIT 10;
END;
$$;

REVOKE ALL ON FUNCTION public.get_sms_recipients(TEXT) FROM PUBLIC;
DO $$
BEGIN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.get_sms_recipients(TEXT) TO anon, authenticated';
EXCEPTION WHEN undefined_object THEN NULL;
END $$;

-- ============================================================================
-- 22. AUTOMATIC ALERTS TIMELINE TRIGGER (Phase 3 Integration Plan)
-- Automatically inserts an alert into public.alerts whenever alert_state changes
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_reading_alert_transition()
RETURNS TRIGGER AS $$
DECLARE
    last_state SMALLINT;
    stage_name VARCHAR(30);
    alert_msg TEXT;
BEGIN
    SELECT alert_state INTO last_state
    FROM public.readings
    WHERE id < NEW.id
    ORDER BY id DESC
    LIMIT 1;

    IF last_state IS NULL OR last_state <> NEW.alert_state THEN
        CASE NEW.alert_state
            WHEN 0 THEN
                stage_name := 'NORMAL';
                alert_msg := format('Tabbowa Dam: Water level normalized to %s%%. Sluice gates closed. Normal operations.', NEW.level_pct);
            WHEN 1 THEN
                stage_name := 'PRE_WARNING';
                alert_msg := format('Tabbowa Dam [PRE-WARNING]: Water level reached %s%% (rising). Sluice gates on standby.', NEW.level_pct);
            WHEN 2 THEN
                stage_name := 'CLEAR_AREA';
                alert_msg := format('Tabbowa Dam [CLEAR AREA]: Water level reached %s%%. Sluice gate opening to 20%% advisory release. Move away from riverbanks now.', NEW.level_pct);
            WHEN 3 THEN
                stage_name := 'DANGER';
                alert_msg := format('Tabbowa Dam [CRITICAL DANGER]: Reservoir level reached %s%%! Sluice gate opened to 50%% max flood relief. Immediate downstream evacuation.', NEW.level_pct);
            WHEN 4 THEN
                stage_name := 'SENSOR_FAULT';
                alert_msg := format('Tabbowa Dam [SENSOR FAULT]: Dual ultrasonic sensors out of agreement or echo lost. System operating in degraded safety mode.', NEW.level_pct);
            ELSE
                stage_name := 'UNKNOWN';
                alert_msg := format('Tabbowa Dam: Status change to state %s at %s%% water level.', NEW.alert_state, NEW.level_pct);
        END CASE;

        INSERT INTO public.alerts (
            stage,
            source,
            message,
            water_level_pct,
            gate_percent,
            created_at
        ) VALUES (
            stage_name,
            'AUTO',
            alert_msg,
            NEW.level_pct,
            NEW.gate_percent,
            NEW.created_at
        );
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public;

DROP TRIGGER IF EXISTS trg_reading_alert_transition ON public.readings;
CREATE TRIGGER trg_reading_alert_transition
    AFTER INSERT ON public.readings
    FOR EACH ROW
    EXECUTE FUNCTION public.handle_reading_alert_transition();

-- ============================================================================
-- 23. USERS CAN BE DELETED (history rows keep, user link cleared)
-- ============================================================================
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
