---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
# Coding Conventions

**Analysis Date:** 2026-12-13

No linter, formatter, or editorconfig is configured (no `.eslintrc*`, `.prettierrc*`, `biome.json`, `.editorconfig`). Conventions below are observed practice; match them per sub-project.

## Naming Patterns

**Files:**
- React Native screens/components: PascalCase `.js` (`mobile_apps/operator_app/src/components/GateControlScreen.js`, `mobile_apps/public_app/src/ChatScreen.js`). Screens end in `Screen`.
- React Native services/helpers: camelCase `.js` (`commandService.js`, `supabaseClient.js`, `weatherService.js`, `updateService.js`, `ruleAdvisor.js`, `i18n.js`). Operator screens live in `src/components/`; public app screens sit directly in `src/`.
- Python: snake_case (`backend_ml/app/rule_engine.py`, `weather_service.py`); tests `test_*.py`.
- Firmware: snake_case module pairs `.h`/`.cpp` (`state_machine`, `network_telemetry`, `gsm_modem`) in `firmware/SDAS_ESP32_Firmware/`; the sketch file name matches its folder.
- SQL: snake_case descriptive (`database/alerts_trigger.sql`, `database/rls_hardening.sql`).
- Docs: UPPERCASE.md (`README.md`, `FIXES.md`).

**Functions:**
- JS: camelCase; React components PascalCase default exports; handlers `handleX`/`fetchX`; service functions are named exports (`export async function sendGateCommand(...)`).
- Python: snake_case (`stage_for_level`, `distance_to_level_pct`); FastAPI handlers descriptive (`get_water_level_forecast`).
- Firmware: classes PascalCase with `SDAS` prefix (`SDASStateMachine`, `SensorManager`), methods camelCase (`begin()`).

**Variables/constants:**
- JS: camelCase; module constants UPPER_SNAKE (`COMMAND_TTL_MS`, `UUID_RE`, `DAM_TOTAL_HEIGHT_M`, `SUPABASE_CONFIG`).
- Python: UPPER_SNAKE module constants with unit suffixes (`SENSOR_MOUNT_HEIGHT_CM`, `THRESH_DANGER_PCT`).
- Firmware: `#define` UPPER_SNAKE in `config.h` (`PIN_TRIG_1`, `GATE_PCT_CLOSED`); struct fields snake_case with unit suffixes (`raw_dist_1_cm`, `water_level_pct`, `timestamp_ms`); class members camelCase (`currentStatus`, `btnStopHoldStartMs`); enums `STATE_NORMAL`, `MODE_AUTO`.
- Always put the unit in the name: `_cm`, `_pct`, `_ms`, `_min`, `_m`.
- Alert stages are the strings `NORMAL | PRE_WARNING | CLEAR_AREA | DANGER` everywhere (firmware, Python `STAGES`, SQL, edge function, apps). Command statuses: `PENDING | EXECUTED | REJECTED | TIMEOUT`.

## Code Style

**Formatting:**
- JS: 2-space indent, single quotes, semicolons, trailing commas omitted (`mobile_apps/operator_app/src/commandService.js`). Exception: `web_dashboard/app.js` and `supabase/functions/send-stage-push/index.ts` use double quotes.
- Python: 4-space, double-quoted strings, type hints (`List[float]`, `Optional[float]`), PEP8-ish, lines up to ~110 chars.
- Firmware C++: 4-space indent, braces on same line.

**Linting:**
- None. Only inline `# noqa: E402` appears in `backend_ml/tests/test_rule_engine.py`.

## Import Organization

**JS order:** React/React Native, then third-party, then local relative (`../Icons`, `../supabaseClient`, `../commandService`). Multi-name imports are one name per line. No path aliases; relative paths only. No barrel files.

**Python order:** stdlib, third-party, local. Tests insert `sys.path` manually before importing app code.

## Error Handling

- JS services return result objects instead of throwing: `{ ok, id, status, message }` (`mobile_apps/operator_app/src/commandService.js`). Callers branch on `ok`.
- Async UI code uses `try/catch` and `console.warn('[Context label]:', err.message)` then degrades gracefully (e.g. `ContactsScreen.js` falls back to AsyncStorage).
- User-facing failures use `Alert.alert(...)` in React Native screens.
- FastAPI endpoints wrap engine calls in `try/except Exception` and raise `HTTPException(status_code=500, detail=f"<Thing> error: {e}")` (`backend_ml/app/main.py`).
- Firmware validates sensor readings (`sensor_1_valid`, `critical_sensor_fault`, `degraded_mode`) and fails safe; the ESP32 is authoritative, the Python engine is advisory only.
- Input clamping at the boundary (gate percent clamped 0..50 in `sendGateCommand`; level clamped 0..100 in `distance_to_level_pct`).

## Logging

- Apps/dashboard: `console.warn` with bracketed label prefix, e.g. `'[Command insert error]:'`.
- Firmware: `Serial.println` / `Serial.printf` with bracketed subsystem tag: `[RGB]`, `[BUZZER]`, `[BUTTONS]`.
- No logging framework in any sub-project.

## Comments

- Files begin with a header comment (`//` or Python module docstring) stating purpose (`rule_engine.py`, `commandService.js`, `send-stage-push/index.ts` with deploy steps).
- Inline comments explain the "why" and the hardware/threshold rationale; "FIX:" markers annotate bug-fix lines (`sensors.h`). Section banners use `// --- Title ---`.
- JSDoc `/** ... */` used on exported service functions with Returns shape.
- Python docstrings on public functions and API endpoints (endpoint docstrings double as OpenAPI summaries).
- Plain English, non-expert wording; emoji appear in UI strings and Serial output.

## Function Design

- Services: positional params with defaults (`targetPercent = 0, extraParams = {}`); return plain objects.
- Python engine functions are pure (no I/O), return dicts with explicit keys including `"method": "RULE_BASED_..."` and `"notes"`/`"rules_fired"` for explainability.
- Pydantic models in `backend_ml/app/models.py` define request/response contracts (`response_model=` on every route).

## Module Design

- JS: named exports for services, `export default function` for screens. Operator and public apps duplicate shared helpers (`CircularGauge.js`, `Icons.js`, `updateService.js`, `weatherService.js`, `supabaseClient.js`); keep both copies in sync. `ruleAdvisor.js` (operator app), `web_dashboard/rule_advisor.js`, and `backend_ml/app/rule_engine.py` mirror the same thresholds from `firmware/SDAS_ESP32_Firmware/config.h`; change all together.
- Styles: `StyleSheet.create({...})` at bottom of each screen file; dark navy palette (`#0B132B`).
- Config: apps read `process.env.EXPO_PUBLIC_*` with literal fallbacks (`supabaseClient.js`). `web_dashboard/app.js` hardcodes the Supabase URL and anon key (client-side anon key; never put service-role keys in client code). Firmware secrets go in untracked `secrets.h` modeled on `secrets.example.h`.
- Zero mock data policy: UI shows real telemetry only (stated in `web_dashboard/app.js` header).

---

*Convention analysis: 2026-12-13*
