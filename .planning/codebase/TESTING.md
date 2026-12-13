---
last_mapped_commit: 9265e4e6a452473a6f855dfc4b0360337db56324
---
# Testing Patterns

**Analysis Date:** 2026-12-13

Automated tests exist only for the Python decision-support backend. Mobile apps, web dashboard, edge function, SQL, and firmware have no automated tests (no jest/vitest config, no `test` script in any `package.json`, no CI config).

## Test Framework

**Runner:**
- pytest (not pinned in `backend_ml/requirements.txt`; install separately). Tests are also runnable as plain scripts.
- No config file (`pytest.ini`, `conftest.py`, `pyproject.toml` absent).

**Assertion Library:**
- Bare `assert` statements.

**Run Commands:**
```bash
python -m pytest backend_ml/tests -q          # Run all tests (from repo root)
python backend_ml/tests/test_rule_engine.py   # Script mode, prints [PASS] per test
python backend_ml/tests/test_api.py           # Script mode (needs fastapi + httpx)
```
No watch or coverage commands are defined.

## Test File Organization

**Location:** separate `backend_ml/tests/` directory (not co-located).

**Naming:** `test_<module>.py`, functions `test_<behavior>`.

```
backend_ml/tests/
├── test_rule_engine.py   # pure unit tests of backend_ml/app/rule_engine.py
└── test_api.py           # FastAPI endpoint tests via TestClient
```

## Test Structure

Flat module-level functions, no classes, no fixtures. A module-level engine instance is shared.

```python
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "app")))
from rule_engine import RuleEngine, stage_for_level, distance_to_level_pct, linear_slope  # noqa: E402

eng = RuleEngine()

def test_stage_thresholds_match_firmware():
    assert stage_for_level(59.9) == "NORMAL"
    assert stage_for_level(60.0) == "PRE_WARNING"
```

**Patterns:**
- Boundary-value assertions at the firmware thresholds 60/80/85 %.
- Hand-computed expected values documented in inline comments (`# (80 - 73.85) / 0.15 = 41`); floats compared with `abs(a - b) < tol`.
- Several related assertions per test function.
- Each file ends with an `if __name__ == "__main__":` runner looping over `test_*` globals and printing `[PASS] name`. Keep this footer in new test files.
- Import path handling: `test_rule_engine.py` adds `backend_ml/app` to `sys.path`; `test_api.py` adds cwd and imports `backend_ml.app.main`, so it must run from the repo root.

## Mocking

**Framework:** None. No mocks, monkeypatching, or patches.

**Patterns:**
- Rule engine is pure Python so it needs no mocks.
- API tests use `starlette.testclient.TestClient(app)` against real routes.
- `/api/v1/weather/puttalam` (Open-Meteo network call in `backend_ml/app/weather_service.py`) is not tested; if added, mock `weather_service.get_weather` rather than hitting the network.

**What NOT to mock:** `RuleEngine` logic; use real payload dicts.

## Fixtures and Factories

- Inline payload dicts and list comprehensions for histories, e.g. `[65.0 + 0.15 * i for i in range(60)]` (a +0.15 %/min ramp). No fixture files or factories.

## Coverage

**Requirements:** None enforced; no tool configured. Coverage is tracked implicitly by test names (forecast, sensors, risk, endpoints).

## Test Types

**Unit Tests:** `backend_ml/tests/test_rule_engine.py` covers stage thresholds, distance-to-level conversion, slope, forecast, sensor rules (R2 disagreement, fault, spike R3), risk advice.

**Integration Tests:** `backend_ml/tests/test_api.py` covers `/`, `/api/v1/forecast`, `/api/v1/anomaly-check`, `/api/v1/classify-risk`, `/api/v1/telemetry-hook`.

**Manual / hardware testing (substitutes for automated tests):**
- `bench_test/SDAS_Bench_Test_Sheet.html` (and `.pdf`): printable bench test checklist for the physical build.
- `hardware_docs/CALIBRATION_AND_TESTING_GUIDE.md`: sensor calibration and test procedure.
- `wokwi_simulation/` (`sketch/sketch.ino`, `diagram.json`, `wokwi.toml`): Wokwi simulated ESP32 for firmware behavior checks.
- `FIXES.md`: log of bugs found in manual code checks.
- Firmware diagnostics are via Serial Monitor (`[BUTTONS] Boot Check`, `[RGB]` self-test).

**E2E Tests:** Not used.

## Common Patterns

**API testing:**
```python
client = TestClient(app)
r = client.post("/api/v1/forecast", json=payload)
assert r.status_code == 200
d = r.json()
assert d["trend"] == "RISING"
```

**Error testing:** No tests exercise the HTTP 500 paths or invalid-payload (422) responses; add via `client.post(..., json={})` and assert `status_code == 422`.

**Adding tests:**
- Backend logic: add `test_*` functions to `backend_ml/tests/test_rule_engine.py` and keep thresholds identical to `firmware/SDAS_ESP32_Firmware/config.h`.
- If the JS threshold mirrors (`web_dashboard/rule_advisor.js`, `mobile_apps/operator_app/src/ruleAdvisor.js`) are tested, they are pure functions suitable for a jest/node:test setup (not present yet).

---

*Testing analysis: 2026-12-13*
