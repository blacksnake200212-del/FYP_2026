---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
<!-- refreshed: 2026-12-13 -->
# Architecture

**Analysis Date:** 2026-12-13

## System Overview

```text
┌──────────────────────────────────────────────────────────────────────┐
│                         Clients (read/command)                        │
├───────────────────┬───────────────────┬──────────────────────────────┤
│ Public app (Expo) │ Operator app      │ Web dashboard                │
│ `mobile_apps/     │ (Expo, login)     │ `web_dashboard/`             │
│  public_app/`     │ `mobile_apps/     │ (static + `server.js`)       │
│                   │  operator_app/`   │                              │
└─────────┬─────────┴─────────┬─────────┴──────────────┬───────────────┘
          │ supabase-js (REST + Realtime)              │ + MQTT over WS (optional direct commands)
          ▼                                            ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Supabase (Postgres + Realtime + Auth + Edge Functions)               │
│ `database/schema.sql`, `database/alerts_trigger.sql`,                │
│ `database/rls_hardening.sql`, `supabase/functions/send-stage-push/`  │
└─────────┬────────────────────────────────────────────────────────────┘
          │ REST poll of `commands`, POST `readings` / `sensor_telemetry`
          ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Dam device: ESP32 firmware `firmware/SDAS_ESP32_Firmware/`           │
│ sensors -> state machine -> actuators (servo gate, buzzer, RGB), GSM │
│ (Wokwi twin: `wokwi_simulation/sketch/sketch.ino`)                   │
└──────────────────────────────────────────────────────────────────────┘
Side service (not called by apps): `backend_ml/app/main.py` (FastAPI, rule engine)
```

## Component Responsibilities

| Component | Responsibility | File |
|-----------|----------------|------|
| Firmware entry | setup/loop, subsystem wiring, serial commands, remote command queue | `firmware/SDAS_ESP32_Firmware/SDAS_ESP32_Firmware.ino` |
| SensorManager | Dual HC-SR04 voting, DHT, level % | `firmware/SDAS_ESP32_Firmware/sensors.cpp` |
| SDASStateMachine | Alert stage (0-4), AUTO/MANUAL/E-STOP, buttons, NVS gate state | `firmware/SDAS_ESP32_Firmware/state_machine.cpp` |
| ActuatorManager | Servo gate, buzzer, RGB LED | `firmware/SDAS_ESP32_Firmware/actuators.cpp` |
| GSMManager | SIM800L SMS send/receive | `firmware/SDAS_ESP32_Firmware/gsm_modem.cpp` |
| TelemetryManager | WiFi, MQTT, Supabase REST post/poll, local web page, FreeRTOS network task | `firmware/SDAS_ESP32_Firmware/network_telemetry.cpp` |
| Compile-time config | Pins, thresholds, broker, topics | `firmware/SDAS_ESP32_Firmware/config.h` (secrets in `secrets.example.h` template) |
| DB schema + RLS | Tables, views, realtime publication, RPCs | `database/schema.sql`, `database/rls_hardening.sql` |
| Alert trigger | `handle_reading_alert_transition()` inserts `alerts` row when `readings.alert_state` changes | `database/alerts_trigger.sql` |
| Push function | Deno edge function; on `alerts` INSERT sends Expo push to `push_tokens` | `supabase/functions/send-stage-push/index.ts` |
| Rule engine API | `/api/v1/forecast`, `/anomaly-check`, `/classify-risk`, weather, `/telemetry-hook` | `backend_ml/app/main.py`, `backend_ml/app/rule_engine.py` |
| Operator app | Signed-in monitoring, gate control, SMS, contacts, reports | `mobile_apps/operator_app/App.js` |
| Public app | Anonymous status, alerts, weather, chat, flood reports, i18n | `mobile_apps/public_app/App.js` |
| Web dashboard | Gauges, history, commands | `web_dashboard/app.js`, `web_dashboard/server.js` |
| Sheets logger | Copies readings to Google Sheets | `google_sheets/SDAS_GoogleSheets_Logger.gs`, `tools/sync_readings_to_sheets.js` |

## Pattern Overview

**Overall:** IoT edge device + Backend-as-a-Service hub (Supabase) with thin clients; no custom application server in the data path.

**Key Characteristics:**
- Edge autonomy: the ESP32 decides alert stage and moves the gate on its own (rule thresholds in `config.h`); cloud and apps are observers/commanders.
- Supabase is the integration bus: clients subscribe via Realtime, command via the `commands` table, device polls it.
- Decision rules are duplicated per runtime (firmware, `backend_ml/app/rule_engine.py`, `mobile_apps/operator_app/src/ruleAdvisor.js`, `web_dashboard/rule_advisor.js`); keep thresholds in sync.
- Each Expo app is a single-file navigator (`useState` tab switch in `App.js`) with screens as components; no router library.

## Layers

**Device layer:**
- Purpose: sense, decide, actuate, report
- Location: `firmware/SDAS_ESP32_Firmware/`
- Depends on: Supabase REST, MQTT broker, GSM network
- Used by: nothing directly (writes to cloud)

**Data/Cloud layer:**
- Purpose: persistence, access control (RLS), realtime fan-out, alert derivation, push
- Location: `database/`, `supabase/functions/`
- Used by: all clients and device

**Client layer:**
- Purpose: presentation and operator commands
- Location: `mobile_apps/operator_app/`, `mobile_apps/public_app/`, `web_dashboard/`
- Service modules per app in `src/`: `supabaseClient.js`, `commandService.js` (operator), `weatherService.js`, `updateService.js`, `notificationService.js`/`locationService.js`/`i18n.js` (public)

**Advisory service:**
- Purpose: rule-based forecast/anomaly/risk; deployed on Render (`render.yaml`)
- Location: `backend_ml/`

## Data Flow

### Telemetry and alert path

1. Firmware samples sensors in `loop()` (`SDAS_ESP32_Firmware.ino:379`) and evaluates stage (`state_machine.cpp:261`).
2. `TelemetryManager::sendSupabaseTelemetry` POSTs a row (`network_telemetry.cpp:465`); also publishes MQTT to `dam/puttalam/telemetry`.
3. DB insert lands in `public.readings` (via `sensor_telemetry` INSTEAD OF view trigger, `schema.sql:340`).
4. Trigger `trg_reading_alert_transition` inserts into `public.alerts` on stage change.
5. Realtime pushes `readings`/`alerts` to apps; webhook on `alerts` INSERT invokes `send-stage-push` which notifies `push_tokens`.

### Operator command path

1. Operator app `src/commandService.js` inserts a row into `commands` and watches it on a Realtime channel `cmd-watch-<id>` (lifecycle status).
2. Firmware `pollSupabaseCommands` (`network_telemetry.cpp:695`) reads pending commands, `patchCommandStatus` updates status.
3. Command is queued (`remoteCommandQueue`) and executed on Core 1 in `loop()` (see FreeRTOS note below).
4. Optional MQTT command route (`MQTT_ACCEPT_COMMANDS`, default 0) deduplicated against the Supabase copy.

### Public reporting

Public app inserts `flood_reports` / `community_messages` (photos via Supabase Storage, `database/storage_flood_photos.sql`); operators review in `FloodReportsScreen.js`.

**State Management:**
- Device: in-RAM state machine plus NVS-persisted gate position.
- Apps: React `useState` plus Supabase Realtime subscriptions; no global store.

## Key Abstractions

**Alert stage (`alert_state`):** 0 NORMAL, 1 PRE_WARNING, 2 CLEAR_AREA, 3 DANGER, 4 SENSOR_FAULT. Shared across firmware, `schema.sql`, `send-stage-push/index.ts`, rule engine, apps.

**Control mode:** AUTO vs MANUAL (timed hold) vs E-STOP (`state_machine.cpp`: `requestManualGatePercent`, `revertToAuto`, `triggerEmergencyStop`).

**Command:** row in `public.commands` with lifecycle status, executed once (`g_lastExecutedId` dedupe).

## Entry Points

- Firmware: `firmware/SDAS_ESP32_Firmware/SDAS_ESP32_Firmware.ino` (`setup`, `loop`)
- Operator app: `mobile_apps/operator_app/App.js`; Public app: `mobile_apps/public_app/App.js`
- Web: `web_dashboard/index.html` + `app.js`; local/dev server `web_dashboard/server.js` (`npm start`); Netlify publishes `web_dashboard` (`netlify.toml`)
- API: `backend_ml/app/main.py` (`uvicorn backend_ml.app.main:app`)
- Edge function: `supabase/functions/send-stage-push/index.ts`

## Architectural Constraints

- **Threading:** ESP32 dual core. Network task pinned to Core 0 (`xTaskCreatePinnedToCore`, `network_telemetry.cpp:225`); sensors, servo, state machine on Core 1. Remote commands MUST go through `remoteCommandQueue`, never mutate state from Core 0.
- **Global state:** firmware singletons in `SDAS_ESP32_Firmware.ino` (`sensorManager`, `stateMachine`, `telemetryManager`, etc.); file-static MQTT/command state in `network_telemetry.cpp`.
- **Duplicated logic:** thresholds and stage text in firmware, SQL trigger, edge function, rule engines, and app advisors.
- **Secrets:** firmware uses untracked `secrets.h` (template `secrets.example.h`); apps embed Supabase URL and publishable key client-side (`src/supabaseClient.js`, `web_dashboard/app.js`), so RLS (`database/rls_hardening.sql`) is the real boundary.
- **Public MQTT broker:** `broker.emqx.io` unauthenticated by default; commands over MQTT disabled by default.

## Anti-Patterns

### Mutating shared state from the network task

**What happens:** Running a command handler directly in the MQTT/poll callback (Core 0).
**Why it's wrong:** Races with servo/state machine on Core 1; blocking calls stall networking.
**Do this instead:** Enqueue to `remoteCommandQueue` as in `SDAS_ESP32_Firmware.ino`.

### Changing a threshold in one place only

**What happens:** Stage thresholds or messages edited in firmware but not SQL/edge function/advisors.
**Do this instead:** Update `config.h`, `database/alerts_trigger.sql` (and `schema.sql` section 22), `send-stage-push/index.ts`, `backend_ml/app/rule_engine.py`, both `ruleAdvisor.js`/`rule_advisor.js`.

## Error Handling

**Strategy:** Fail safe at device (SENSOR_FAULT stage 4 on sensor disagreement/echo loss); clients surface fault banners and never fabricate data.

**Patterns:**
- Command statuses patched back to Supabase for UI feedback.
- WiFi/MQTT reconnect loops in `maintainWiFi` / `maintainMQTT`.

## Cross-Cutting Concerns

**Logging:** Serial monitor on device; audit trail in `public.audit_log`.
**Validation:** Phone-number check `isSafePhoneNumber` in firmware; DB CHECK constraints in `schema.sql`.
**Authentication:** Supabase Auth + `profiles` for operator app (`App.js` loads profile); public app anonymous; device uses key via `private.device_keys` / `get_sms_recipients(p_key)`.

---

*Architecture analysis: 2026-12-13*
