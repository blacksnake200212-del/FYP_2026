---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
# Codebase Concerns

**Analysis Date:** 2026-12-13

Scope: whole repo (SDAS flood-warning system: ESP32 firmware, Supabase SQL, web dashboard, two Expo apps, FastAPI rule engine, Apps Script). `FIXES.md` (five review rounds) is the history of already-fixed issues; items below are what remains open or structurally risky.

## Tech Debt

**No automated tests for firmware, apps, dashboard:**
- Issue: Only `backend_ml/tests/test_api.py` and `backend_ml/tests/test_rule_engine.py` exist. Everything else is "checked" by compile/parse only (FIXES.md "How it was checked") plus a manual bench sheet (`bench_test/SDAS_Bench_Test_Sheet.html`).
- Files: `firmware/SDAS_ESP32_Firmware/*.cpp`, `web_dashboard/app.js`, `mobile_apps/*/src/**`
- Impact: Safety logic (state machine, gate control, SMS dedupe) regresses silently.
- Fix approach: Extract pure logic (stage evaluation, command parsing, hysteresis) into host-testable units; add Jest tests for `ruleAdvisor.js` / `commandService.js`.

**Rule-advisor logic duplicated three ways:**
- Issue: Same thresholds/trend logic lives in `backend_ml/app/rule_engine.py`, `web_dashboard/rule_advisor.js`, `mobile_apps/operator_app/src/ruleAdvisor.js`, plus `firmware/SDAS_ESP32_Firmware/config.h`. Thresholds (60/80/85 %) are hand-synced.
- Impact: Drift between firmware stage and app advice.
- Fix approach: Single source in `dams` table (Supabase) read by all clients, or a shared constants file.

**Very large single files:**
- Files: `web_dashboard/app.js` (~2010 lines), `mobile_apps/operator_app/src/components/ContactsScreen.js` (~1430), `mobile_apps/public_app/App.js` (~1420), `firmware/SDAS_ESP32_Firmware/network_telemetry.cpp` (~870), `mobile_apps/operator_app/src/components/DashboardScreen.js` (~870).
- Impact: Hard to modify safely; no module split in dashboard (single global script).
- Fix approach: Split by feature (auth, commands, contacts, charts) before adding features.

**Copy-pasted code between apps:**
- Files: `mobile_apps/operator_app/src/{CircularGauge,Icons,UpdateBanner,updateService,weatherService,supabaseClient}.js` mirror `mobile_apps/public_app/src/*`.
- Fix approach: Shared package or monorepo workspace.

**Unused / orphan code and placeholders:**
- `mobile_apps/operator_app/src/components/HoldButton.js` unused (FIXES.md section 4).
- `mobile_apps/public_app/src/safetyInfo.js:13` TODO: evacuation centre list is empty until the team adds real places; Stay Safe screen (`EvacuationScreen.js`) shows nothing useful meanwhile.
- `sms_jobs` / `operator_commands` tables are written by the apps but nothing consumes them (`database/schema.sql`).
- `FIXES.md` notes `train_lstm.py`-style ML naming was removed; old ML lives only in git history (commit `c273fdd`).

**Stale/mixed documentation:**
- `proposal_report/SDAS_Project_Proposal_Report.*` and `SDAS_System_Architecture_Blueprint.md` are marked V.01; `mobile_apps/BLUEPRINT.md` and README claims may lag the code. Treat `FIXES.md` and code as authoritative.

**Uncommitted work in tree:**
- `git status` shows many modified app files, `database/schema.sql`, plus untracked `database/fix_user_delete.sql`, `database/storage_flood_photos.sql`. SQL migrations are loose files with no ordering/versioning; operators must rerun `schema.sql` then `rls_hardening.sql` by hand each time.

## Known Bugs

**No open reproducible bugs recorded in code.** Open follow-ups from `FIXES.md`:
- Firmware has not been confirmed on real hardware after the latest rounds ("Still needs a real Arduino IDE build and bench test"); phone UI was only checked with a browser stand-in, not on devices.
- `backend_ml` `/telemetry-hook` uses a fixed rate of change (0.05) (`backend_ml/app/main.py`).

## Security Considerations

**Hardcoded Master PIN in web dashboard:**
- Risk: `const MASTER_PIN` literal in `web_dashboard/app.js:620` (checked client-side at ~line 1076). Anyone reading the served JS can unlock "Master Emergency Access" UI. Under `database/rls_hardening.sql` the PIN session cannot actually send commands (no auth), so it is a UI bypass only, but it is still a shipped credential.
- Recommendation: Remove the PIN path or gate it to localhost bench builds.

**Supabase publishable (anon) key and project URL hardcoded as fallbacks:**
- Files: `mobile_apps/operator_app/src/supabaseClient.js:9-10`, `mobile_apps/public_app/src/supabaseClient.js:8-9`, `web_dashboard/app.js:4`; also in local ignored `database/supabase_config.json`.
- Risk: Publishable keys are public by design, so safety depends entirely on RLS. Before `database/rls_hardening.sql` is applied, anon can read operator emails/phones, insert gate commands, delete contacts and self-register as ADMIN (FIXES.md section 7).
- Recommendation: Verify `rls_hardening.sql` is applied in the live project; re-run after every `schema.sql`. Prefer `EXPO_PUBLIC_*` env only, no literal fallback.

**RLS ordering dependency:**
- Files: `database/schema.sql`, `database/rls_hardening.sql`
- Risk: `schema.sql` re-grants broad anon access; forgetting to re-run hardening reopens it. The ESP32 itself uses the anon key (insert readings, read commands, `UPDATE(status)` on commands), so a leaked firmware/anon key can forge readings and mark commands executed.
- Recommendation: Move ESP32 to a dedicated Postgres role/JWT; fold hardening into `schema.sql`.

**TLS certificate verification disabled in firmware:**
- Files: `firmware/SDAS_ESP32_Firmware/network_telemetry.cpp` (lines ~474, 674, 720, 824: `setInsecure()`)
- Risk: MITM on the hotspot can alter commands/readings and read the device key. Accepted for prototype (FIXES.md).
- Recommendation: Pin the Supabase root CA with `setCACert`.

**Public MQTT broker used for telemetry:**
- Files: `firmware/SDAS_ESP32_Firmware/config.h` (`broker.emqx.io`, topic `dam/puttalam/telemetry`), `web_dashboard/app.js`
- Risk: Anyone can publish fake telemetry; dashboard trusts it when Supabase is quiet (labelled "via MQTT (unverified)"). Commands over MQTT are disabled (`MQTT_ACCEPT_COMMANDS` 0); do not re-enable without broker auth.
- Recommendation: Authenticated private broker, or drop MQTT-as-source.

**Device key for SMS recipients:**
- Files: `firmware/SDAS_ESP32_Firmware/secrets.h` (gitignored, must not be committed; only `secrets.example.h` is tracked), `database/schema.sql` section 21 (`private.device_keys`, `get_sms_recipients`)
- Risk: Single shared key, no rotation process documented beyond `database/README.md` section 4.

**Wide-open CORS on backend:**
- Files: `backend_ml/app/main.py:33` `allow_origins=["*"]`; `render.yaml` deploys on free tier with no auth on endpoints (e.g. `/telemetry-hook`).
- Recommendation: Restrict origins; add an API key for the webhook.

**Built APKs in working tree:**
- `SDAS_Operator_Console_v2.0.0.apk`, `SDAS_Public_Portal_v2.0.0.apk` at repo root are gitignored (`*.apk`) but sit in the project folder; operator APK embeds the anon key and operator UI code. Avoid distributing the operator APK publicly.

**Operator-app auth model:**
- Roles stored in `profiles`; self-signup could create ADMIN before hardening (see above). Verify `profiles` role cannot be set by client post-hardening.

## Performance Bottlenecks

**Firmware network task:**
- Files: `firmware/SDAS_ESP32_Firmware/network_telemetry.cpp`
- Problem: Fresh TLS client per request, 16 KB task stack, heap checks before HTTPS; Supabase command polling every ~5 s and recipient sync every 10 min on Core 0. Binary uses ~89 % of flash (FIXES.md), leaving little room for features/OTA.
- Improvement path: Partition table with larger app slot, reuse connections, trim logging.

**Dashboard polling and rendering:**
- Files: `web_dashboard/app.js` (timers + Realtime + MQTT merged with duplicate-row filter). Large single-scope script re-renders frequently; chart history grows with `readings` volume.
- Improvement path: Limit/aggregate queries server-side.

**`readings` table growth:**
- Files: `database/schema.sql`, `tools/sync_readings_to_sheets.js`. Telemetry every few seconds without documented retention/partitioning; Google Sheets logger has row limits.

## Fragile Areas

**Safety state machine and command flow:**
- Files: `firmware/SDAS_ESP32_Firmware/state_machine.cpp`, `.ino`, `sensors.cpp`, `network_telemetry.cpp`
- Why fragile: Interplay of AUTO/MANUAL/ESTOP, sensor-fault stage 4 vs DANGER 3 ordering, SMS rate limits (30 min), command dedupe across MQTT/Supabase (15 s window), NTP-based expiry, and Core 0/Core 1 handoff via queue. Previous bugs (FIXES.md items 4-13) were all here.
- Safe modification: Re-run the bench sheet (`bench_test/SDAS_Bench_Test_Sheet.html`) and the Wokwi sketch (`wokwi_simulation/`, a simplified separate implementation that can drift from production firmware).
- Test coverage: None automated.

**Manual mode with no timeout:**
- Files: `firmware/SDAS_ESP32_Firmware/config.h` (`MANUAL_WATCHDOG_TIMEOUT_SEC` = 0), `state_machine.cpp`
- Why fragile: Remote MANUAL holds until operator presses AUTO (a deliberate proposal decision); a forgotten manual gate disables AUTO flood control. DANGER alarms still sound.

**Sensor geometry assumptions:**
- Files: `firmware/.../config.h` (50 cm mount, 2-3 cm blind zone), `backend_ml/app/rule_engine.py`, `web_dashboard/rule_advisor.js`, `bench_test/`. Changing tank height requires editing all.

**Contacts / SMS pipeline:**
- Files: `mobile_apps/operator_app/src/components/ContactsScreen.js`, `AlertsSMSScreen.js`, `firmware/.../gsm_modem.cpp`
- Why fragile: Stage/message chosen in app is not what the ESP32 sends (it has one built-in pre-warning text); groups are log-only. SIM800L (2G) availability in Sri Lanka and blocking AT-command checks are risks.

**Dependency/SDK drift in mobile apps:**
- Files: `mobile_apps/public_app/package.json`, `package-lock.json` (modified, uncommitted), `build_apps.bat`/`Build_Android_APK.bat`. Expo SDK 57 edge-to-edge behaviour, `expo-location`/`expo-image-picker` must be installed manually before builds (FIXES.md fourth round). `expo-notifications` API deprecations already hit once.

## Scaling Limits

**Free-tier hosting:**
- Render free plan (`render.yaml`) spins down when idle (cold starts), Supabase free tier limits (realtime connections, storage for `flood-photos`). Public MQTT broker has no SLA.
- Max 10 SMS recipients pulled by firmware (`get_sms_recipients`).

## Dependencies at Risk

**`scikit-learn` pin remnants:**
- `backend_ml/requirements.txt` may still pin scikit-learn 1.9.1 although the ML code was removed; verify and drop unused packages to speed Render builds.

**`setInsecure`/public EMQX/Open-Meteo:** third-party free services without SLA; weather features degrade to `--` on failure (by design).

## Missing Critical Features

**Real push for closed app:** Edge Function `supabase/functions/send-stage-push/index.ts` is optional and only deployed if the team follows `database/README.md` section 5; without it residents only get alerts while app is running.

**Real evacuation data:** `mobile_apps/public_app/src/safetyInfo.js` empty list.

**No OTA update or watchdog doc for firmware**; no hardware watchdog confirmed (FIXES.md removed a false watchdog claim from `firmware/README.md`).

**No CI:** No GitHub Actions or lint config; `netlify.toml` / `render.yaml` deploy straight from `main`.

## Test Coverage Gaps

**Firmware logic:** Priority High. Files: `firmware/SDAS_ESP32_Firmware/*.cpp`.
**Command lifecycle (apps + dashboard):** Priority High. Files: `mobile_apps/operator_app/src/commandService.js`, `web_dashboard/app.js`.
**RLS policies:** Priority High. No automated check that anon cannot read/write what it should not (`database/rls_hardening.sql`); add a SQL test script.
**Supabase Edge Function:** Priority Medium. `supabase/functions/send-stage-push/index.ts` untested.
**Responsive UI:** Priority Low. The browser test bench used for the fifth round is not in the repo.

---

*Concerns audit: 2026-12-13*
