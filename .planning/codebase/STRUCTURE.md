---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
# Codebase Structure

**Analysis Date:** 2026-12-13

## Directory Layout

```
FYP_2026/
├── firmware/SDAS_ESP32_Firmware/   # Arduino/ESP32 production firmware (.ino + .cpp/.h modules)
├── wokwi_simulation/               # Wokwi simulator project (sketch/sketch.ino, diagram.json)
├── mobile_apps/
│   ├── operator_app/               # Expo app, signed-in staff (App.js, src/, src/components/, src/brand/)
│   ├── public_app/                 # Expo app, residents (App.js, src/)
│   ├── BLUEPRINT.md, README.md
├── web_dashboard/                  # Static dashboard: index.html, app.js, rule_advisor.js, styles.css, server.js
├── backend_ml/                     # FastAPI rule-engine service (app/, tests/, requirements.txt)
├── database/                       # SQL: schema, triggers, RLS, seed, storage, fixes
├── supabase/functions/send-stage-push/  # Deno edge function
├── google_sheets/                  # Apps Script logger
├── tools/                          # sync_readings_to_sheets.js, diagram_generators/ (python)
├── hardware_docs/                  # BOM, pinmap, power, calibration, circuit images
├── bench_test/                     # Bench test sheet (html/pdf)
├── proposal_report/                # Proposal and architecture blueprint docs
├── floorplan/                      # Generated codebase map (query.mjs, serve.mjs)
├── package.json, netlify.toml, render.yaml   # root scripts and deploy config
├── *.bat                           # Windows launchers (Run_*_App, start_web_dashboard, Build_Android_APK)
└── *.apk                           # Built Android binaries (committed)
```

## Directory Purposes

**`firmware/SDAS_ESP32_Firmware/`:**
- One class per file pair: `sensors`, `actuators`, `state_machine`, `gsm_modem`, `network_telemetry`; `config.h` holds pins/thresholds; `secrets.example.h` is the template for untracked `secrets.h`.

**`mobile_apps/operator_app/src/`:**
- `components/` has one screen per file (`DashboardScreen.js`, `GateControlScreen.js`, `AlertsSMSScreen.js`, `ContactsScreen.js`, `FloodReportsScreen.js`, `HistoryInsightsScreen.js`, `WeatherForecastScreen.js`, `SettingsScreen.js`, `LoginScreen.js`, `HoldButton.js`).
- Top-level `src/`: services (`supabaseClient.js`, `commandService.js`, `weatherService.js`, `updateService.js`, `ruleAdvisor.js`) and shared UI (`CircularGauge.js`, `LevelChart.js`, `Icons.js`, `UpdateBanner.js`); `brand/` for splash/motion/responsive helpers.

**`mobile_apps/public_app/src/`:**
- Flat: screens (`WelcomeScreen.js`, `WeatherScreen.js`, `ChatScreen.js`, `CommunityHubScreen.js`, `CommunityChatScreen.js`, `CommunityUpdatesScreen.js`, `ReportFloodScreen.js`, `NotificationsScreen.js`, `LanguageScreen.js`, `AlertsTimeline.js`) alongside services (`supabaseClient.js`, `notificationService.js`, `locationService.js`, `weatherService.js`, `updateService.js`, `i18n.js`).

**`database/`:**
- `schema.sql` is the canonical full setup; `alerts_trigger.sql`, `rls_hardening.sql`, `seed_data.sql`, `storage_flood_photos.sql`, `fix_user_delete.sql` are re-runnable patches. `supabase_config.example.json` is a config template.

**`backend_ml/app/`:** `main.py` (routes), `models.py` (pydantic), `rule_engine.py`, `weather_service.py`; tests in `backend_ml/tests/`.

## Key File Locations

**Entry Points:**
- `firmware/SDAS_ESP32_Firmware/SDAS_ESP32_Firmware.ino`
- `mobile_apps/operator_app/App.js`, `mobile_apps/public_app/App.js`
- `web_dashboard/index.html`, `web_dashboard/server.js`
- `backend_ml/app/main.py`

**Configuration:**
- `firmware/SDAS_ESP32_Firmware/config.h`
- `mobile_apps/*/app.json`, `eas.json`, `package.json`
- `netlify.toml`, `render.yaml`, `database/supabase_config.example.json`

**Core Logic:**
- Stage/gate rules: `firmware/SDAS_ESP32_Firmware/state_machine.cpp`
- Cloud comms: `firmware/SDAS_ESP32_Firmware/network_telemetry.cpp`
- Command lifecycle (app side): `mobile_apps/operator_app/src/commandService.js`
- Alert derivation: `database/alerts_trigger.sql`

**Testing:**
- `backend_ml/tests/test_api.py`, `backend_ml/tests/test_rule_engine.py`; manual bench plan `bench_test/`; simulation `wokwi_simulation/`. No tests for apps, dashboard, or firmware.

## Naming Conventions

**Files:**
- Firmware: `snake_case.cpp/.h`, class in PascalCase (`SensorManager`).
- Apps: PascalCase `XxxScreen.js` for screens/components; camelCase `xxxService.js` for services.
- Python: `snake_case.py`. SQL: lowercase `snake_case.sql`. Docs: `UPPERCASE.md`.

**Directories:** lowercase `snake_case` (`mobile_apps`, `web_dashboard`, `backend_ml`).

## Where to Add New Code

**New operator screen:** `mobile_apps/operator_app/src/components/NewScreen.js`; register a tab key and render branch in `mobile_apps/operator_app/App.js`.

**New public screen:** `mobile_apps/public_app/src/NewScreen.js`; wire in `mobile_apps/public_app/App.js`; add strings to `src/i18n.js`.

**New table/column:** edit `database/schema.sql` (idempotent `IF NOT EXISTS`), add RLS policy, add to realtime publication if clients subscribe; optionally a patch file in `database/`.

**New device command:** handle in `dispatchRemote` (`network_telemetry.cpp`) and the loop executor in `SDAS_ESP32_Firmware.ino`; add the type to the `commands` CHECK constraint in `schema.sql`; send it from `commandService.js` and `web_dashboard/app.js`.

**New API endpoint:** route in `backend_ml/app/main.py`, schemas in `models.py`, logic in `rule_engine.py`, test in `backend_ml/tests/`.

**Hardware change:** update `config.h` pins and `hardware_docs/CORRECTED_CIRCUIT_AND_PINMAP.md`; mirror in `wokwi_simulation/`.

**Utilities:** shared helpers per app live in that app's `src/`; the apps do not share code (CircularGauge, Icons, supabaseClient are duplicated).

## Special Directories

**`floorplan/`:** generated map, queried via `node floorplan/query.mjs`; may lag edits.
**`mobile_apps/*/assets/`:** icons/splash images, committed.
**`node_modules/`:** per-app, not committed.
**`.planning/codebase/`:** these mapping docs.

---

*Structure analysis: 2026-12-13*
