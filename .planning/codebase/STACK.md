---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
# Technology Stack

**Analysis Date:** 2026-12-13

## Languages

**Primary:**
- C/C++ (Arduino framework, ESP32) - firmware in `firmware/SDAS_ESP32_Firmware/*.ino|*.cpp|*.h`; Wokwi simulation in `wokwi_simulation/sketch/sketch.ino`
- JavaScript (ES202x, React Native/JSX) - mobile apps `mobile_apps/operator_app/`, `mobile_apps/public_app/`
- JavaScript (browser + Node CommonJS) - `web_dashboard/app.js`, `web_dashboard/rule_advisor.js`, `web_dashboard/server.js`, `tools/sync_readings_to_sheets.js`
- Python 3.11 (3.13 bytecode locally) - `backend_ml/app/*.py`

**Secondary:**
- SQL (PostgreSQL/Supabase) - `database/schema.sql`, `alerts_trigger.sql`, `rls_hardening.sql`, `seed_data.sql`, `fix_user_delete.sql`, `storage_flood_photos.sql`
- TypeScript (Deno) - `supabase/functions/send-stage-push/index.ts`
- Google Apps Script - `google_sheets/SDAS_GoogleSheets_Logger.gs`
- Windows batch - `Run_Operator_App.bat`, `Run_Public_App.bat`, `Build_Android_APK.bat`, `start_web_dashboard.bat`

## Runtime

**Environment:**
- ESP32 microcontroller (Arduino core; uses `Preferences`, `esp_wifi`, LEDC servo PWM)
- Node.js (no version pinned; web server uses only built-ins)
- Expo / React Native 0.86.3 on Android/iOS (APKs `SDAS_Operator_Console_v2.0.0.apk`, `SDAS_Public_Portal_v2.0.0.apk` in repo root)
- Python 3.11.8 on Render (`render.yaml`)
- Deno on Supabase Edge Functions

**Package Manager:**
- npm; lockfiles `mobile_apps/*/package-lock.json` present
- Root `package.json` has scripts only (`web`, `start`, `operator`, `public`), no dependencies
- pip (`backend_ml/requirements.txt`, unpinned `>=`)

## Frameworks

**Core:**
- Expo `~57.0.28`, React `19.2.3`, React Native `0.86.3`, `react-native-svg 15.15.4` - both apps
- FastAPI `>=0.110`, Uvicorn `>=0.28`, Pydantic `>=2.6` - `backend_ml/app/main.py`
- Plain Node `http` server (no framework) - `web_dashboard/server.js`, static dashboard (HTML/CSS/vanilla JS)
- Arduino libraries (Wokwi sketch): WiFi, HTTPClient, WiFiClientSecure, ArduinoJson, ESP32Servo, DHT

**Testing:**
- pytest-style tests in `backend_ml/tests/test_api.py`, `test_rule_engine.py` (pytest not in requirements.txt)
- No JS/firmware test framework; manual `bench_test/SDAS_Bench_Test_Sheet.html`

**Build/Dev:**
- EAS Build (`mobile_apps/*/eas.json`: development, preview=apk, production=app-bundle)
- Babel `^7.25` with `babel-preset-expo ~57.0.15` (`babel.config.js`), `@expo/ngrok ^4.1.0`
- Netlify static hosting (`netlify.toml`, publish `web_dashboard`)
- Render (`render.yaml`, service `sdas-ml-backend`, Singapore, free plan)
- Wokwi simulator (`wokwi_simulation/wokwi.toml`)

## Key Dependencies

**Critical:**
- `@supabase/supabase-js ^2.117.3` - DB/realtime/auth client in both apps (`src/supabaseClient.js`); loaded from jsdelivr CDN in `web_dashboard/index.html`
- `@react-native-async-storage/async-storage 2.2.0` / `^2.2.0` - session/local persistence
- `expo-notifications ~57.0.22`, `expo-device`, `expo-location`, `expo-image-picker` - public app only
- `httpx`, `requests` - weather fetch in `backend_ml/app/weather_service.py`
- Paho MQTT JS 1.0.1 (cdnjs) - `web_dashboard/index.html`

**Infrastructure:**
- Hardware: dual HC-SR04 ultrasonic, DHT22, servo gate, RGB LED, buzzer, rain gauge (pin 34), SIM800L GSM modem, physical buttons - pins in `firmware/SDAS_ESP32_Firmware/config.h`

## Configuration

**Environment:**
- Firmware: `firmware/SDAS_ESP32_Firmware/secrets.h` (gitignore-style local file, copy of `secrets.example.h`): `WIFI_SSID`, `WIFI_PASSWORD`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, optional `SDAS_DEVICE_KEY`
- Tunables/thresholds (stage thresholds 60/80/85%, hysteresis 3%, SMS contacts, MQTT broker) in `firmware/SDAS_ESP32_Firmware/config.h`
- Apps: `EXPO_PUBLIC_SUPABASE_ANON_KEY` env override with fallback in `mobile_apps/public_app/src/supabaseClient.js`; operator equivalent in `mobile_apps/operator_app/src/supabaseClient.js`
- Node server: `PORT` (default 3000), `NO_BROWSER`
- Sheets sync: `GOOGLE_SHEETS_WEBHOOK_URL`
- Edge function: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (auto-provided by Supabase)
- `database/supabase_config.json` present (config; do not copy contents), template `supabase_config.example.json`

**Build:**
- `mobile_apps/*/app.json`, `eas.json`, `babel.config.js`; `netlify.toml`; `render.yaml`; `wokwi_simulation/wokwi.toml`

## Platform Requirements

**Development:**
- Arduino IDE/PlatformIO for ESP32 (no platformio.ini); Node for dashboard/Expo; Python 3.11+ for `backend_ml`; Windows `.bat` launchers

**Production:**
- Supabase (cloud), Netlify (dashboard), Render (rule-engine API, not called by apps), Expo EAS/APK sideload (apps), ESP32 at dam site

---

*Stack analysis: 2026-12-13*
