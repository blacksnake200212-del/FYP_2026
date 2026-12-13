---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
# External Integrations

**Analysis Date:** 2026-12-13

## APIs & External Services

**Backend-as-a-Service:**
- Supabase (project ref in `SUPABASE_URL` of `firmware/SDAS_ESP32_Firmware/secrets.example.h`) - Postgres, REST, Realtime, Storage, Edge Functions
  - SDK/Client: `@supabase/supabase-js` (`mobile_apps/*/src/supabaseClient.js`, `web_dashboard/app.js`); firmware uses raw HTTPS REST via `HTTPClient` + `WiFiClientSecure` (`firmware/SDAS_ESP32_Firmware/network_telemetry.cpp`, `setInsecure()` so no cert verification)
  - Auth: anon/publishable key (`SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`); service role only inside the Edge Function

**Weather and location:**
- Open-Meteo `https://api.open-meteo.com/v1/forecast` - weather (no key) used in `backend_ml/app/weather_service.py`, public app `WeatherScreen.js`, and web dashboard
- BigDataCloud reverse geocode `api.bigdatacloud.net` - public app location naming
- ipapi.co `https://ipapi.co/json/` - IP-based location fallback in public app

**Push notifications:**
- Expo Push service (`ExponentPushToken` tokens) - sent from `supabase/functions/send-stage-push/index.ts`; tokens registered via `mobile_apps/public_app/src/notificationService.js` into table `push_tokens`

**Messaging:**
- SIM800L GSM modem over UART2 (SMS alerts and inbound SMS commands) - `firmware/SDAS_ESP32_Firmware/gsm_modem.cpp`; contacts hardcoded in `config.h` (`CONTACT_OPERATOR_*`) or synced from Supabase RPC `get_sms_recipients` using `SDAS_DEVICE_KEY`
- Public MQTT broker `broker.emqx.io:1883` (config.h `MQTT_BROKER`) - telemetry/command fan-out, Paho client in `web_dashboard/index.html`; commands over MQTT disabled (`MQTT_ACCEPT_COMMANDS 0`, `MQTT_COMMANDS_ENABLED=false` in `web_dashboard/app.js`) because the broker is public

**Spreadsheets:**
- Google Sheets via Apps Script web app (`google_sheets/SDAS_GoogleSheets_Logger.gs`), pushed by `tools/sync_readings_to_sheets.js`; URL in env `GOOGLE_SHEETS_WEBHOOK_URL`
- NTP `pool.ntp.org`, `time.google.com` - firmware clock (`network_telemetry.cpp`)
- Unsplash images, Google Play links, Google Maps/www.google.com links referenced in app UIs

## Data Storage

**Databases:**
- Supabase PostgreSQL - schema `database/schema.sql`; tables used by clients: `readings`, `commands`, `alerts`, `contacts`, `sms_jobs`, `flood_reports`, `community_messages`, `profiles`, `audit_log`, `push_tokens`; private schema `private.device_keys`
  - Hardening/triggers: `database/rls_hardening.sql`, `database/alerts_trigger.sql` (alert insert on stage change)
  - Client: supabase-js `.from(...)`, `.channel(...)` realtime, RPC `get_sms_recipients`

**File Storage:**
- Supabase Storage bucket for flood photos (`database/storage_flood_photos.sql`); device flash `Preferences` (NVS) on ESP32

**Caching:**
- None (AsyncStorage on phones for local state)

## Authentication & Identity

**Auth Provider:**
- Supabase Auth (operator app sign-in via `LoginScreen.js`, roles in `profiles`); public app is anonymous
- Device auth: shared device key hashed in `private.device_keys`, checked by RPC

## Monitoring & Observability

**Error Tracking:**
- None
**Logs:**
- Serial/console logging; `audit_log` table for operator actions

## CI/CD & Deployment

**Hosting:**
- Netlify (dashboard, `netlify.toml`); Render (FastAPI, `render.yaml`, health `/health`, auto-deploy `main`); Supabase (DB/functions); EAS (apps, owner/projectId in `mobile_apps/*/app.json`)

**CI Pipeline:**
- None (no `.github`); Render auto-deploy only

## Environment Configuration

**Required env vars:**
- `PORT`, `NO_BROWSER`, `GOOGLE_SHEETS_WEBHOOK_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PYTHON_VERSION`

**Secrets location:**
- `firmware/SDAS_ESP32_Firmware/secrets.h` (local), Supabase dashboard (service role, edge function), `database/supabase_config.json`
- Note: a Supabase anon key is hardcoded in `tools/sync_readings_to_sheets.js` and `secrets.example.h` (anon/public by design, but rotate/move to env if policy requires)

## Webhooks & Callbacks

**Incoming:**
- Supabase database webhook on `public.alerts` INSERT -> Edge Function `send-stage-push`
- Rule-engine API (`backend_ml/app/main.py`): `POST /api/v1/forecast`, `POST /api/v1/anomaly-check`, `POST /api/v1/classify-risk`, `GET /api/v1/weather/puttalam`, `POST /api/v1/telemetry-hook`, `GET /health` (apps do not call it)
- Local dashboard server `web_dashboard/server.js` serves static files

**Outgoing:**
- Edge function -> Expo push API; ESP32 -> Supabase REST (readings, command polling); sync script -> Apps Script URL

---

*Integration audit: 2026-12-13*
