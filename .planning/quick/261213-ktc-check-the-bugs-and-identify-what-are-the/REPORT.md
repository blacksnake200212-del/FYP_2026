---
date: 2026-12-13
commit: 9265e4e (plus uncommitted working copy, including the new 10-minute manual timeout)
status: complete
---

# SDAS bug check and gap list

Four reviewers each checked one part of the system and wrote their findings to the `REVIEW-*.md` files
in this folder. This report merges and ranks them. Every critical/high item listed below was re-checked by
hand in the code (file:line given). Nothing was run against the live Supabase project, so the database items
describe what `schema.sql` + `rls_hardening.sql` set up, not necessarily what the live project has today.

| Area | File | Critical | High | Medium | Low |
|---|---|---|---|---|---|
| Firmware + Wokwi | REVIEW-firmware.md | 0 | 4 | 13 | 12 |
| Operator + public apps | REVIEW-apps.md | 1 | 3 | 11 | 11 |
| Dashboard, backend, edge function | REVIEW-web-backend.md | 0 | 3 | 9 | 11 |
| Database + cross-component contracts | REVIEW-db-contracts.md | 1 | 5 | 8 (+4 contract) | 6 (+4 contract) |

Backend tests: `python -m pytest backend_ml/tests -q` -> 14 passed (the reviewer installed pytest to run them).

---

## 1. Fix first: who is allowed to do what (database rules)

Most of the serious findings come from one source: the Supabase access rules trust anyone with the public
(anon) key or any signed-in account. Because the anon key is shipped inside the ESP32, the apps and the
dashboard, it is effectively public.

| # | Severity | What is wrong | Where | What can happen |
|---|---|---|---|---|
| 1 | critical | Anyone can sign up, and every "operator" rule only checks "signed in". New users may even insert their own profile with `role='OPERATOR'`. | `rls_hardening.sql:31-34, 50-54`; signup form `web_dashboard/app.js:1023` | A stranger registers on the dashboard and can send OPEN_50 / CLOSE / ESTOP, read and delete contacts, and use the operator app. |
| 2 | critical | Anon can INSERT readings and alerts. The DB trigger turns a fake DANGER reading into an alert, the public apps notify on every new alert, and the push function sends it to every registered phone. | `schema.sql:451-483`, trigger `schema.sql:759-820`, `supabase/functions/send-stage-push/index.ts`, `public_app/App.js:124-129` | A fake evacuation alarm reaches every resident. |
| 3 | high | Anon may change `commands.status` on any row (column grant `UPDATE(status)`, policy `USING (true)`). | `rls_hardening.sql:36-42` | Anyone can mark a pending ESTOP or OPEN as REJECTED/EXECUTED, so the ESP32 never runs it. |
| 4 | high | The compatibility views `sensor_telemetry` and `dam_alerts` run with the owner's rights and keep `GRANT ALL`; hardening never revokes writes on them. | `schema.sql:323-384, 611`; `rls_hardening.sql:122-125` | Anon can UPDATE/DELETE readings and alerts through the views, bypassing RLS. (Traced from SQL, not tried live.) |
| 5 | high | Any signed-in user can write `app_config`; both apps open `apk_url` from it directly. | `schema.sql:540-543`; `*/src/updateService.js:61-63` | With #1, an attacker points every phone's "update" button at a malicious APK. |
| 6 | high | Anon chooses `status`, `sender_role`, `is_system` on flood reports and chat messages. | `schema.sql:585-605` | Fake "VERIFIED" flood reports and fake "OPERATOR" chat messages in the public app. |
| 7 | high | Operator app treats a missing or failed profile lookup as OPERATOR. | `operator_app/App.js:63-72`, `LoginScreen.js:61-68` | Any account without a profile row gets the operator console. |
| 8 | medium | Hardcoded Master PIN bypass in the dashboard (known). | `web_dashboard/app.js` ~620 | Anyone reading the page source gets operator access. |
| 9 | high (known) | Dashboard trusts telemetry from a public MQTT broker. | `web_dashboard/app.js:725-740` | A spoofed message shows NORMAL during a real flood. |

**What the fix looks like:** turn off public signup (or require admin approval), make operator rules check
`profiles.role IN ('OPERATOR','ADMIN')`, block self-assigning OPERATOR, give the ESP32 its own restricted
path (an RPC or a service role used only on the device) instead of open anon INSERT/UPDATE, set
`security_invoker` on the views (or revoke writes), lock `app_config` to admins, force `status`/`sender_role`
server-side, remove the PIN, and stop trusting MQTT for display (or sign it).

## 2. Fix next: gate safety logic in the firmware

| # | Severity | What is wrong | Where | What can happen |
|---|---|---|---|---|
| 10 | high | Remote OPEN/CLOSE (and serial CLOSE) call `actuatorManager.setTargetGatePercent()` even while E-STOP is latched. The state machine refuses, but the direct actuator call still runs; the next evaluation (up to 2 s later) freezes it again. | `SDAS_ESP32_Firmware.ino:286, 300, 193` | The gate moves for up to about 2 s during an E-STOP. |
| 11 | high | Every boot or brown-out drives the servo to 0 deg before the saved position is restored. | `actuators.cpp:63-68`, then `stateMachine.begin()` | A reboot in the middle of a flood slams the gate shut. |
| 12 | high | During E-STOP, `evaluate()` returns early, so the alert stage, SMS and siren logic are frozen. | `state_machine.cpp:282-286` | Water rises to DANGER while E-STOP is on, but the apps still show the old stage and no SMS goes out. |
| 13 | high | The SMS queue is first-in-first-out; priority is only used when it is full. | `gsm_modem.cpp:177-223, 307-361` | A DANGER SMS waits behind earlier pre-warning messages. |
| 14 | medium | Remote/serial AUTO clears a latched E-STOP; E-STOP is not saved across reboots; remote BTN_OFF disables the physical E-STOP button; one stuck command row blocks all later commands. | see REVIEW-firmware.md | Safety stop can be undone remotely or by a power cycle. |

The new 10-minute manual timeout was checked and is correct (wrap-safe). No path exceeds the 50% gate limit.

## 3. Fix next: what operators see

| # | Severity | What is wrong | Where |
|---|---|---|---|
| 15 | high | Dashboard shows E-STOP / mode changes as done as soon as the command row is inserted; nothing waits for the ESP32 to acknowledge. | `web_dashboard/app.js:1119-1235` |
| 16 | high | Contacts "Broadcast" pre-fills a CRITICAL DANGER evacuation text and publishes it to public alerts and chat even if the device command fails. | `operator_app/src/components/ContactsScreen.js:79-81, 394-471` |
| 17 | high | Reading queries sort oldest-first with a limit, so with more than 1000 rows in the window the "latest" value and the 6 h / 24 h charts show old data. | `DashboardScreen.js:58-70`, both `LevelChart.js:46-53` |
| 18 | - | Operator Dashboard keeps old readings and the offline badge after the ESP32 reconnects. Being fixed in the separate debug session (`.planning/debug/operator-app-shows-stale.md`). | `DashboardScreen.js` |

## 4. What still needs to be added

Grouped by how much it matters for the project, not by component.

**Needed for a safe, honest system**
- Real operator accounts: no open signup, admin approval or invite, role checks, and an audit log that is actually written (the dashboard writes none today).
- Command lifecycle in the UI: pending / executed / rejected / expired, plus something that marks old commands EXPIRED.
- Node-offline detection on the server (mark the dam offline and notify operators when telemetry stops), not only a client-side timer.
- An "all clear" message (push and SMS) when the level drops back to normal.
- Evacuation centres list in the public app (`public_app/src/safetyInfo.js` is empty).
- Firmware watchdog / self-reboot on a hung modem, Wi-Fi or heap failure.

**Promised in the proposal but missing**
- Inbound SMS commands to the SIM800L (it only sends).
- SMS recipient tiers (pre-warning to operators, clear area to community, danger to DMC); `CONTACT_DMC_CONTROL` and `CONTACT_COMMUNITY_LEADER` in `config.h` are unused. `sms_jobs` is written but nothing sends it.
- MFA for operators; encrypted phone numbers.
- Rain gauge (`PIN_RAIN_GAUGE` defined, unused) and a weather/rainfall panel on the dashboard.
- Diagnostic tiles in the operator app (sensor 1/2 distances are fetched but not shown; no RSSI / GSM signal).
- Sinhala and Tamil coverage beyond about 15 strings, and a saved language choice.
- Telemetry buffering when Wi-Fi is down, and measured gate position feedback.

**Housekeeping**
- Data retention for `readings` (one row every few seconds will fill the free tier).
- The FastAPI backend on Render has no callers and nothing writes `forecasts`: either use it or drop it from the architecture.
- Tests for the apps, dashboard, edge function and RLS rules (only `backend_ml` has tests).
- Update the proposal/blueprint text: it still describes LSTM/Random Forest, the 300 s watchdog and sub-100 ms MQTT control.
- `.planning/codebase/CONCERNS.md` is out of date on two points (the manual timeout is now 600 s; `HoldButton` is used).

## Suggested order

1. Database access rules (#1-#7): one SQL migration plus small app changes; closes the critical items.
2. Firmware safety (#10-#14).
3. Operator feedback (#15-#17) after the stale-readings fix lands.
4. Then the "needed for a safe, honest system" list.
