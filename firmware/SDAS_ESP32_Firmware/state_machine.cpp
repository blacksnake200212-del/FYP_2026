#include "state_machine.h"

SDASStateMachine::SDASStateMachine()
    : previousFaultState(false),
      physicalButtonsEnabled(ENABLE_PHYSICAL_BUTTONS),
      btnStopHoldStartMs(0), btnCloseHoldStartMs(0), btnOpenHoldStartMs(0),
      btnStopHandled(false), btnCloseHandled(false), btnOpenHandled(false) {
    memset(&currentStatus, 0, sizeof(SystemStatus));
    currentStatus.alertState = STATE_NORMAL;
    currentStatus.controlMode = MODE_AUTO;
    currentStatus.targetGatePercent = GATE_PCT_CLOSED;
    currentStatus.actualGatePercent = GATE_PCT_CLOSED;
    currentStatus.smsDispatchRequired = false;
    currentStatus.smsIsPriority = false;
    currentStatus.lastAlertMessage = "NORMAL: Reservoir levels stable.";
}

void SDASStateMachine::begin() {
    preferences.begin("sdas_fsm", false);
    
    // Enable and configure physical push buttons with internal pullups
    #if ENABLE_PHYSICAL_BUTTONS
    physicalButtonsEnabled = true;
    preferences.putBool("btn_en", true);
    #else
    physicalButtonsEnabled = preferences.getBool("btn_en", ENABLE_PHYSICAL_BUTTONS);
    #endif
    
    pinMode(PIN_BTN_OPEN, INPUT_PULLUP);
    pinMode(PIN_BTN_CLOSE, INPUT_PULLUP);
    pinMode(PIN_BTN_STOP, INPUT_PULLUP);
    
    if (physicalButtonsEnabled) {
        Serial.println("[BUTTONS] Physical push buttons ENABLED (GPIO14=Open, GPIO26=Close, GPIO22=Stop)");
        // Print live startup diagnostic
        int rO = digitalRead(PIN_BTN_OPEN);
        int rC = digitalRead(PIN_BTN_CLOSE);
        int rS = digitalRead(PIN_BTN_STOP);
        Serial.printf("[BUTTONS] Boot Check -> OPEN(14): %s | CLOSE(26): %s | STOP(22): %s\n",
            rO == LOW ? "LOW (⚠️ PRESSED / SHORTED TO GND)" : "HIGH (IDLE / OK)",
            rC == LOW ? "LOW (⚠️ PRESSED / SHORTED TO GND)" : "HIGH (IDLE / OK)",
            rS == LOW ? "LOW (⚠️ PRESSED / SHORTED TO GND)" : "HIGH (IDLE / OK)");
        if (rO == LOW || rC == LOW || rS == LOW) {
            Serial.println("[BUTTONS] ⚠️ WARNING: If a button is LOW without touching it, rotate the tactile switch 90 degrees on your breadboard!");
        }
    } else {
        Serial.println("[BUTTONS] Physical push buttons DISABLED in software.");
    }
    
    // Load last persistent gate position & control mode from ESP32 NVS flash
    int savedGate = loadGateStateFromNVS();
    currentStatus.targetGatePercent = savedGate;
    currentStatus.actualGatePercent = savedGate;

    int savedMode = preferences.getInt("ctrl_mode", (int)MODE_AUTO);
    if (savedMode == (int)MODE_MANUAL) {
        currentStatus.controlMode = MODE_MANUAL;
        // MANUAL holds until AUTO (MANUAL_WATCHDOG_TIMEOUT_SEC = 0), or reverts after that time.
        currentStatus.manualModeExpiryMs = (MANUAL_WATCHDOG_TIMEOUT_SEC > 0)
            ? millis() + (MANUAL_WATCHDOG_TIMEOUT_SEC * 1000UL) : 0;
        if (MANUAL_WATCHDOG_TIMEOUT_SEC > 0 && currentStatus.manualModeExpiryMs == 0) {
            currentStatus.manualModeExpiryMs = 1; // 0 means "no timeout"
        }
        if (MANUAL_WATCHDOG_TIMEOUT_SEC > 0) {
            Serial.printf("[FSM] Restored MANUAL mode from NVS (Gate: %d%%). Auto-revert in %d s.\n",
                savedGate, MANUAL_WATCHDOG_TIMEOUT_SEC);
        } else {
            Serial.printf("[FSM] Restored MANUAL mode from NVS (Gate: %d%%). Holds until AUTO.\n", savedGate);
        }
    } else {
        currentStatus.controlMode = MODE_AUTO;
        currentStatus.manualModeExpiryMs = 0;
        Serial.printf("[FSM] Operating in autonomous AUTO mode (Gate: %d%%)\n", savedGate);
    }
}

void SDASStateMachine::setButtonsEnabled(bool enabled) {
    physicalButtonsEnabled = enabled;
    preferences.putBool("btn_en", enabled);
    if (enabled) {
        pinMode(PIN_BTN_OPEN, INPUT_PULLUP);
        pinMode(PIN_BTN_CLOSE, INPUT_PULLUP);
        pinMode(PIN_BTN_STOP, INPUT_PULLUP);
    }
    Serial.printf("[BUTTONS] Physical buttons %s (Saved to Flash)\n", enabled ? "ENABLED" : "DISABLED");
}

int SDASStateMachine::loadGateStateFromNVS() {
    int saved = preferences.getInt("gate_pct", 0);
    if (saved < 0 || saved > GATE_PCT_MAX_LIMIT) saved = 0;
    return saved;
}

void SDASStateMachine::saveGateStateToNVS(int percent) {
    preferences.putInt("gate_pct", percent);
}

void SDASStateMachine::printButtonStatus() const {
    if (!physicalButtonsEnabled) {
        Serial.println("\n[BUTTONS] Physical push buttons are currently DISABLED in software.");
        Serial.println("Type 'BUTTONS ON' in Serial Monitor to enable hardware push buttons.\n");
        return;
    }
    
    int readOpen  = digitalRead(PIN_BTN_OPEN);
    int readClose = digitalRead(PIN_BTN_CLOSE);
    int readStop  = digitalRead(PIN_BTN_STOP);
    
    Serial.println("\n=======================================================");
    Serial.println("         PHYSICAL PUSH BUTTON DIAGNOSTIC CHECK");
    Serial.println("=======================================================");
    Serial.printf("1. OPEN Button  (GPIO14):  %s [%s]\n",
        readOpen == LOW ? "LOW (PRESSED / CLOSED TO GND)" : "HIGH (RELEASED / OPEN)",
        readOpen == LOW ? "ACTIVE" : "IDLE");
    Serial.printf("2. CLOSE Button (GPIO26):  %s [%s]\n",
        readClose == LOW ? "LOW (PRESSED / CLOSED TO GND)" : "HIGH (RELEASED / OPEN)",
        readClose == LOW ? "ACTIVE" : "IDLE");
    Serial.printf("3. STOP Button  (GPIO22):  %s [%s]\n",
        readStop == LOW ? "LOW (PRESSED / E-STOP TRIGGERED)" : "HIGH (RELEASED / SAFE)",
        readStop == LOW ? "EMERGENCY" : "NORMAL");
    Serial.printf("Current Control Mode:      %s\n",
        currentStatus.controlMode == MODE_AUTO ? "AUTO (Autonomous Sluice Regulation)" :
        currentStatus.controlMode == MODE_MANUAL ? "MANUAL (Operator Push-Button Control)" : "EMERGENCY (E-STOP Lockout Active)");
    Serial.println("Tip: If a button shows LOW without touching it, rotate the tactile switch 90 deg!");
    Serial.println("=======================================================\n");
}

void SDASStateMachine::checkPhysicalButtons(ActuatorManager* actuators) {
    // If buttons are disabled or not installed, abort immediately
    if (!physicalButtonsEnabled) return;
    
    unsigned long now = millis();
    int readStop  = digitalRead(PIN_BTN_STOP);
    int readClose = digitalRead(PIN_BTN_CLOSE);
    int readOpen  = digitalRead(PIN_BTN_OPEN);
    
    // Continuous Sustained-Hold Debounce (40ms response - crisp, instant human tap)
    // Rejects all single-sample transient spikes, inductive noise, and contact bounce!
    
    // 1. Emergency STOP Button (GPIO 22)
    if (readStop == LOW) {
        if (btnStopHoldStartMs == 0) {
            btnStopHoldStartMs = now;
        } else if (!btnStopHandled && (now - btnStopHoldStartMs >= 40)) {
            btnStopHandled = true;
            if (currentStatus.controlMode == MODE_EMERGENCY) {
                releaseEmergencyStop();
                if (actuators != nullptr) {
                    actuators->setBuzzerPattern(BUZZER_SHORT_BEEP);
                    actuators->setRGBAlert(currentStatus.alertState);
                }
                Serial.println("[BUTTON] 🟢 Physical STOP pressed (GPIO22): Released E-STOP! Resumed AUTO mode.");
            } else {
                triggerEmergencyStop(actuators);
                if (actuators != nullptr) {
                    actuators->setRGBAlert(STATE_DANGER); // Red
                }
                Serial.println("[BUTTON] 🔴 Physical STOP pressed (GPIO22): Triggered E-STOP! Sluice gate locked in position.");
            }
        }
    } else {
        btnStopHoldStartMs = 0;
        btnStopHandled = false;
    }
    
    // If currently in hardware E-STOP, ignore other manual buttons
    if (currentStatus.controlMode == MODE_EMERGENCY) return;
    
    // 2. Manual CLOSE Button (GPIO 26) - Direct Immediate Gate Closure to 0%
    if (readClose == LOW) {
        if (btnCloseHoldStartMs == 0) {
            btnCloseHoldStartMs = now;
        } else if (!btnCloseHandled && (now - btnCloseHoldStartMs >= 40)) {
            btnCloseHandled = true;
            requestManualGatePercent(GATE_PCT_CLOSED, MANUAL_WATCHDOG_TIMEOUT_SEC);
            if (actuators != nullptr) {
                actuators->setTargetGatePercent(GATE_PCT_CLOSED);
                actuators->setBuzzerPattern(BUZZER_SHORT_BEEP);
                actuators->setRGBAlert(currentStatus.alertState); // Green
            }
            Serial.println("[BUTTON] 🔽 Physical CLOSE pressed (GPIO26) -> Sluice Gate CLOSING to 0% (Manual Lock, Green LED)");
        }
    } else {
        btnCloseHoldStartMs = 0;
        btnCloseHandled = false;
    }
    
    // 3. Manual OPEN Button (GPIO 14) - Stepped Gate Opening (0% -> 20% -> 50%)
    if (readOpen == LOW) {
        if (btnOpenHoldStartMs == 0) {
            btnOpenHoldStartMs = now;
        } else if (!btnOpenHandled && (now - btnOpenHoldStartMs >= 40)) {
            btnOpenHandled = true;
            int targetPct = (currentStatus.targetGatePercent < GATE_PCT_CLEAR_AREA) ? GATE_PCT_CLEAR_AREA : GATE_PCT_DANGER;
            requestManualGatePercent(targetPct, MANUAL_WATCHDOG_TIMEOUT_SEC);
            if (actuators != nullptr) {
                actuators->setTargetGatePercent(targetPct);
                actuators->setBuzzerPattern(BUZZER_SHORT_BEEP);
                if (targetPct >= GATE_PCT_DANGER) {
                    actuators->setRGBAlert(STATE_DANGER); // Red (50%)
                } else {
                    actuators->setRGBAlert(STATE_CLEAR_AREA); // Orange (20%)
                }
            }
            Serial.printf("[BUTTON] 🔼 Physical OPEN pressed (GPIO14) -> Sluice Gate OPENING to %d%% (Manual Lock)\n", targetPct);
        }
    } else {
        btnOpenHoldStartMs = 0;
        btnOpenHandled = false;
    }
}

void SDASStateMachine::triggerEmergencyStop(ActuatorManager* actuators) {
    currentStatus.controlMode = MODE_EMERGENCY;
    currentStatus.lastAlertMessage = "EMERGENCY: Hardware E-STOP triggered! Gate immobilized.";
    if (actuators != nullptr) {
        actuators->emergencyStop();
    }
}

void SDASStateMachine::releaseEmergencyStop() {
    currentStatus.controlMode = MODE_AUTO;
    currentStatus.manualModeExpiryMs = 0;
    preferences.putInt("ctrl_mode", (int)MODE_AUTO);
    currentStatus.lastAlertMessage = "NORMAL: Emergency cleared. Resumed autonomous regulation.";
}

void SDASStateMachine::requestManualGatePercent(int targetPercent, uint32_t durationSec) {
    if (currentStatus.controlMode == MODE_EMERGENCY) return; // Emergency takes precedence
    
    currentStatus.controlMode = MODE_MANUAL;
    // Hard clamp to safety limit (never exceed 50% max limit)
    currentStatus.targetGatePercent = constrain(targetPercent, 0, GATE_PCT_MAX_LIMIT);
    
    // durationSec == 0 holds MANUAL until the operator commands AUTO; otherwise it times out.
    if (durationSec == 0) {
        currentStatus.manualModeExpiryMs = 0; // Indefinite manual hold
    } else {
        currentStatus.manualModeExpiryMs = millis() + (durationSec * 1000UL);
        if (currentStatus.manualModeExpiryMs == 0) currentStatus.manualModeExpiryMs = 1; // 0 means "no timeout"
    }
    
    saveGateStateToNVS(currentStatus.targetGatePercent);
    preferences.putInt("ctrl_mode", (int)MODE_MANUAL);
}

void SDASStateMachine::revertToAuto() {
    currentStatus.controlMode = MODE_AUTO;
    currentStatus.manualModeExpiryMs = 0;
    preferences.putInt("ctrl_mode", (int)MODE_AUTO);
    Serial.println("[FSM] 🟢 Control mode set to AUTO (Autonomous flood regulation active).");
}

bool SDASStateMachine::checkAndClearSmsTrigger(bool* isPriorityOut) {
    if (currentStatus.smsDispatchRequired) {
        currentStatus.smsDispatchRequired = false;
        if (isPriorityOut != nullptr) {
            *isPriorityOut = currentStatus.smsIsPriority;
        }
        return true;
    }
    return false;
}

void SDASStateMachine::evaluate(const SensorData& sensorData, ActuatorManager& actuators) {
    unsigned long now = millis();
    
    // Check hardware push buttons first with direct actuator reference
    checkPhysicalButtons(&actuators);
    
    // --- Step 1: Watchdog Auto-Revert for Manual Mode ---
    // Reverts once the timed hold (MANUAL_WATCHDOG_TIMEOUT_SEC) has elapsed.
    // manualModeExpiryMs == 0 means no timeout (only when MANUAL_WATCHDOG_TIMEOUT_SEC is 0).
    if (currentStatus.controlMode == MODE_MANUAL && currentStatus.manualModeExpiryMs > 0) {
        // Signed difference so the check still works when millis() wraps (~49.7 days).
        if ((long)(now - currentStatus.manualModeExpiryMs) >= 0) {
            Serial.println("[WATCHDOG] Manual timed override elapsed. Reverting to AUTO mode.");
            revertToAuto();
        }
    }
    
    // --- Step 2: Handle Emergency Mode ---
    if (currentStatus.controlMode == MODE_EMERGENCY) {
        actuators.emergencyStop();
        return;
    }
    
    // --- Step 3: Handle Sensor Fault / Degraded Mode ---
    if (sensorData.critical_sensor_fault) {
        currentStatus.alertState = STATE_SENSOR_FAULT;
        actuators.setRGBAlert(STATE_SENSOR_FAULT);
        
        // Single advisory alert on fault transition (never scream continuous siren for sensor fault)
        if (!previousFaultState) {
            previousFaultState = true;
            actuators.setBuzzerPattern(BUZZER_SHORT_BEEP);
            currentStatus.lastAlertMessage = "[SDAS CRITICAL FAULT] Water level sensors offline. Automated gate holds position. Urgent inspection required.";
            // FIX: a loose wire that flickers between OK and fault used to send a new SMS to
            // all 4 numbers on every flicker. Limit fault SMS to one per FAULT_SMS_MIN_INTERVAL_MS.
            static unsigned long lastFaultSmsMs = 0;
            static bool faultSmsSent = false;
            if (!faultSmsSent || (now - lastFaultSmsMs) >= FAULT_SMS_MIN_INTERVAL_MS) {
                faultSmsSent = true;
                lastFaultSmsMs = now;
                currentStatus.smsDispatchRequired = true;
                currentStatus.smsIsPriority = true;
            }
        }
        // Keep the servo moving to any target set before the fault (gate holds that target)
        actuators.updateServoMotion();
        currentStatus.actualGatePercent = actuators.getCurrentGatePercent();
        return;
    } else {
        previousFaultState = false;
    }
    
    // --- Step 4: Evaluate 4-Tier State Machine with 3% Hysteresis ---
    float level = sensorData.water_level_pct;
    AlertState previousAlert = currentStatus.alertState;
    AlertState nextAlert = previousAlert;
    
    // In MANUAL mode, respect the operator lock until it times out. If reservoir hits Critical Danger (>= 85%),
    // escalate alert state so alarms/LED warn the dam facility, without hijacking the operator's mode lock!
    if (currentStatus.controlMode == MODE_MANUAL && level >= THRESH_DANGER_PCT) {
        nextAlert = STATE_DANGER;
    }
    
    switch (previousAlert) {
        case STATE_NORMAL:
            if (level >= THRESH_DANGER_PCT) {
                nextAlert = STATE_DANGER;
            } else if (level >= THRESH_CLEARAREA_PCT) {
                nextAlert = STATE_CLEAR_AREA;
            } else if (level >= THRESH_PREWARN_PCT) {
                nextAlert = STATE_PRE_WARNING;
            }
            break;
            
        case STATE_PRE_WARNING:
            if (level >= THRESH_DANGER_PCT) {
                nextAlert = STATE_DANGER;
            } else if (level >= THRESH_CLEARAREA_PCT) {
                nextAlert = STATE_CLEAR_AREA;
            } else if (level < EXIT_PREWARN_PCT) { // < 57.0%
                nextAlert = STATE_NORMAL;
            }
            break;
            
        case STATE_CLEAR_AREA:
            if (level >= THRESH_DANGER_PCT) {
                nextAlert = STATE_DANGER;
            } else if (level < EXIT_CLEARAREA_PCT) { // < 77.0%
                nextAlert = STATE_PRE_WARNING;
            }
            break;
            
        case STATE_DANGER:
            if (level < EXIT_DANGER_PCT) { // < 82.0%
                nextAlert = STATE_CLEAR_AREA;
            }
            break;
            
        case STATE_SENSOR_FAULT:
            // FIX: on recovery the old code always went to NORMAL first and only reached the real
            // stage 2 s later. Evaluate the real level immediately using the entry thresholds.
            if (level >= THRESH_DANGER_PCT) {
                nextAlert = STATE_DANGER;
            } else if (level >= THRESH_CLEARAREA_PCT) {
                nextAlert = STATE_CLEAR_AREA;
            } else if (level >= THRESH_PREWARN_PCT) {
                nextAlert = STATE_PRE_WARNING;
            } else {
                nextAlert = STATE_NORMAL;
            }
            break;
    }
    
    // Check if alert state stepped UP (escalation only) to trigger automatic SMS.
    // FIX: STATE_SENSOR_FAULT has the value 4, so DANGER (3) after a fault never counted as an
    // escalation and no DANGER SMS was sent. Compare a recovering fault against NORMAL instead.
    AlertState escalationBase = (previousAlert == STATE_SENSOR_FAULT) ? STATE_NORMAL : previousAlert;
    if (nextAlert != previousAlert) {
        if (nextAlert > escalationBase) {
            // Escalation: Send SMS broadcast
            if (nextAlert == STATE_PRE_WARNING) {
                currentStatus.smsDispatchRequired = true;
                currentStatus.smsIsPriority = false;
                currentStatus.lastAlertMessage = "PRE-WARNING ALERT: Reservoir reached 60% capacity. Sluice gates on standby.";
            } else if (nextAlert == STATE_CLEAR_AREA) {
                currentStatus.smsDispatchRequired = true;
                currentStatus.smsIsPriority = false;
                currentStatus.lastAlertMessage = "CLEAR AREA ALERT: Reservoir at 80%+. Sluice gate opening 20%. Evacuate spillway zones.";
            } else if (nextAlert == STATE_DANGER) {
                currentStatus.smsDispatchRequired = true;
                currentStatus.smsIsPriority = true;
                currentStatus.lastAlertMessage = "CRITICAL DANGER: Reservoir at 85%+. Sluice gate opening 50%. High flood risk imminent!";
            }
        }
        currentStatus.alertState = nextAlert;
    }
    
    // --- Step 5: Update Visual and Audible Actuators ---
    // In AUTO: reflects true reservoir flood stage. In MANUAL: reflects active discharge stage!
    AlertState displayAlert = currentStatus.alertState;
    if (currentStatus.controlMode == MODE_MANUAL) {
        AlertState gateStage = STATE_NORMAL;
        if (currentStatus.targetGatePercent >= GATE_PCT_DANGER) {
            gateStage = STATE_DANGER;      // 50% Emergency flood release: RED
        } else if (currentStatus.targetGatePercent >= GATE_PCT_CLEAR_AREA) {
            gateStage = STATE_CLEAR_AREA;  // 20% Advisory relief: ORANGE
        } else if (currentStatus.targetGatePercent > 0) {
            gateStage = STATE_PRE_WARNING; // Partial gate: YELLOW
        }
        // FIX: the real water stage must never be hidden by the gate stage. Before, a manual 20%
        // gate showed ORANGE with the siren OFF even when the reservoir was above 85% (DANGER).
        // The proposal requires DANGER alarms to continue in MANUAL mode: show the higher one.
        displayAlert = (currentStatus.alertState > gateStage) ? currentStatus.alertState : gateStage;
    } else if (currentStatus.controlMode == MODE_EMERGENCY) {
        displayAlert = STATE_DANGER; // Red for emergency stop
    }
    
    actuators.setRGBAlert(displayAlert);
    
    if (displayAlert == STATE_DANGER) {
        actuators.setBuzzerPattern(BUZZER_PULSE_DANGER);
    } else if (!actuators.isBeeping()) {
        // Preserve short confirmation beeps from being prematurely silenced
        actuators.setBuzzerPattern(BUZZER_OFF);
    }
    
    // --- Step 6: Determine Gate Position (If in AUTO Mode) ---
    if (currentStatus.controlMode == MODE_AUTO) {
        switch (currentStatus.alertState) {
            case STATE_NORMAL:
            case STATE_PRE_WARNING:
                // Preserve water: Gate remains 0% closed
                currentStatus.targetGatePercent = GATE_PCT_CLOSED;
                break;
                
            case STATE_CLEAR_AREA:
                // Pre-emptive discharge: Gate 20% open (Advisory)
                currentStatus.targetGatePercent = GATE_PCT_CLEAR_AREA;
                break;
                
            case STATE_DANGER:
                // Major emergency discharge: Gate 50% open (Danger limit)
                currentStatus.targetGatePercent = GATE_PCT_DANGER;
                break;
                
            case STATE_SENSOR_FAULT:
                // Hold last gate position
                break;
        }
    }
    
    // Apply gate position to servo with smooth motion
    actuators.setTargetGatePercent(currentStatus.targetGatePercent);
    actuators.updateServoMotion();
    currentStatus.actualGatePercent = actuators.getCurrentGatePercent();
    
    // Save to flash if target changed
    static int lastSavedTarget = -1;
    if (currentStatus.targetGatePercent != lastSavedTarget) {
        lastSavedTarget = currentStatus.targetGatePercent;
        saveGateStateToNVS(lastSavedTarget);
    }
}
