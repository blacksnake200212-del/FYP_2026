// SDAS Real-Time Web Telemetry Engine
// Strictly REAL Hardware Telemetry from Supabase (Zero Mock Data)

const SUPABASE_URL = "https://gpxakbveqnzqqpxvtkgf.supabase.co";
const SUPABASE_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdweGFrYnZlcW56cXFweHZ0a2dmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTE4MzAwNjcsImV4cCI6MjEwNzQwNjA2N30.dv_53Z7HzHIl8e-5BhVBx1OYYbE2L5GhyZZkbzTvEgU";

// Total reservoir height parameter (3.00 meters)
const DAM_TOTAL_HEIGHT_M = 3.00;

// Supabase client instance
let supabaseClient = null;
if (window.supabase) {
  supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
}

// Telemetry state
const state = {
  hasRealData: false,
  lastPacketTime: null,
  waterLevelPct: 0.0,
  depthM: 0.0,
  freeboardM: DAM_TOTAL_HEIGHT_M,
  gatePercent: 0,
  controlMode: 'AUTO',
  alertState: 'NORMAL',
  alertCode: 0,
  sensor1Dist: -1.0,
  sensor2Dist: -1.0,
  sensorsAgreed: true,
  temperatureC: 0.0,
  humidityPct: 0.0,
  speedOfSound: 331.4,
  recentHistory: [] // [{ time, level }]
};

// DOM Elements cache
const el = {
  syncBadge: document.getElementById('sync-badge'),
  syncText: document.getElementById('sync-text'),
  btnRefresh: document.getElementById('btn-refresh'),
  alertBanner: document.getElementById('alert-banner'),
  alertIcon: document.getElementById('alert-icon'),
  alertTitle: document.getElementById('alert-title'),
  alertSubtitle: document.getElementById('alert-subtitle'),
  gaugeBar: document.getElementById('gauge-bar'),
  gaugePct: document.getElementById('gauge-pct'),
  valDepth: document.getElementById('val-depth'),
  valFreeboard: document.getElementById('val-freeboard'),
  valVolume: document.getElementById('val-volume'),
  tankWater: document.getElementById('tank-water'),
  tankPctLabel: document.getElementById('tank-pct-label'),
  gatePercentVal: document.getElementById('gate-percent-val'),
  gateProgressFill: document.getElementById('gate-progress-fill'),
  gateAngleVal: document.getElementById('gate-angle-val'),
  gateModeVal: document.getElementById('gate-mode-val'),
  gateFlowVal: document.getElementById('gate-flow-val'),
  // Sensors
  s1Card: document.getElementById('s1-card'),
  s1Dist: document.getElementById('s1-dist'),
  s1Status: document.getElementById('s1-status'),
  s1Quality: document.getElementById('s1-quality'),
  s2Card: document.getElementById('s2-card'),
  s2Dist: document.getElementById('s2-dist'),
  s2Status: document.getElementById('s2-status'),
  s2Agreement: document.getElementById('s2-agreement'),
  dhtCard: document.getElementById('dht-card'),
  dhtTemp: document.getElementById('dht-temp'),
  dhtHum: document.getElementById('dht-hum'),
  dhtSpeed: document.getElementById('dht-speed'),
  dhtStatus: document.getElementById('dht-status'),
  nodeCard: document.getElementById('node-card'),
  nodeLatency: document.getElementById('node-latency'),
  nodePackets: document.getElementById('node-packets'),
  rawLog: document.getElementById('raw-log'),
  chartSvg: document.getElementById('chart-svg')
};

let packetCount = 0;
// FIX: remember the last row processed. The 3s polling, the realtime channel and the
// history fetch all deliver the same row, which previously added duplicate chart points,
// inflated the packet counter and re-posted the same row to Google Sheets every 3 seconds.
let lastProcessedRowKey = null;

// The dashboard shows readings from Supabase only. It used to accept telemetry from a public MQTT
// broker as well, but anyone can publish there, so a stranger could have put a false water level here.

// Parse hardware packet into state
function processTelemetryRow(row, options = {}) {
  if (!row) return;

  const rowKey = row.id !== undefined && row.id !== null
    ? `id:${row.id}`
    : (row.created_at ? `ts:${row.created_at}` : null);

  if (rowKey && rowKey === lastProcessedRowKey) {
    return; // Ignore identical cached DB rows from the 3s polling fallback
  }
  if (rowKey) {
    lastProcessedRowKey = rowKey;
  }

  // The poll and the realtime channel can deliver rows out of order; never go back to an older one.
  const rowTime = new Date(row.created_at || Date.now());
  if (state.lastPacketTime && rowTime < state.lastPacketTime) return;

  packetCount++;
  state.hasRealData = true;
  state.lastPacketTime = rowTime;

  // Extract water level
  const pct = row.level_pct !== undefined && row.level_pct !== null
    ? parseFloat(row.level_pct)
    : (row.water_level_pct !== undefined ? parseFloat(row.water_level_pct) : 0.0);
  state.waterLevelPct = Math.max(0, Math.min(100, pct));
  state.depthM = parseFloat(((state.waterLevelPct / 100.0) * DAM_TOTAL_HEIGHT_M).toFixed(2));
  state.freeboardM = parseFloat(Math.max(0, DAM_TOTAL_HEIGHT_M - state.depthM).toFixed(2));

  // Extract distances
  {
    state.sensor1Dist = row.distance_1 !== undefined && row.distance_1 !== null
      ? parseFloat(row.distance_1)
      : (row.sensor_1_dist !== undefined ? parseFloat(row.sensor_1_dist) : -1.0);

    state.sensor2Dist = row.distance_2 !== undefined && row.distance_2 !== null
      ? parseFloat(row.distance_2)
      : (row.sensor_2_dist !== undefined ? parseFloat(row.sensor_2_dist) : -1.0);

    state.sensorsAgreed = row.sensors_agreed !== undefined
      ? Boolean(row.sensors_agreed)
      : (state.sensor1Dist > 0 && state.sensor2Dist > 0 ? Math.abs(state.sensor1Dist - state.sensor2Dist) <= 5.0 : false);
  }

  // Extract environmental
  // FIX: the firmware now sends null when the DHT22 has no valid reading; parseFloat(null)
  // is NaN, so treat null as "no reading" (0 -> shown as "--" and a DHT fault).
  const rawTemp = row.temperature !== undefined ? row.temperature
    : (row.temperature_c !== undefined ? row.temperature_c : row.temp);
  if (rawTemp !== undefined) {
    const t = rawTemp === null ? NaN : parseFloat(rawTemp);
    state.temperatureC = Number.isFinite(t) ? t : 0.0;
  } else {
    state.temperatureC = 0.0;
  }

  {
    const rawHum = row.humidity !== undefined && row.humidity !== null ? row.humidity : row.humidity_pct;
    const h = rawHum === undefined || rawHum === null ? NaN : parseFloat(rawHum);
    state.humidityPct = Number.isFinite(h) ? h : 0.0;
  }

  state.speedOfSound = parseFloat((331.4 + 0.606 * state.temperatureC).toFixed(1));

  // Extract actuator and alert state
  state.gatePercent = row.gate_percent !== undefined
    ? parseInt(row.gate_percent, 10)
    : (row.gate_pct !== undefined ? parseInt(row.gate_pct, 10) : 0);
  
  const modeMap = ['AUTO', 'MANUAL', 'EMERGENCY_STOP'];
  const rawMode = row.control_mode !== undefined ? row.control_mode : row.mode;
  state.controlMode = rawMode !== undefined ? (modeMap[rawMode] || 'AUTO') : 'AUTO';

  const rawAlert = row.alert_state !== undefined ? row.alert_state : row.state;
  state.alertCode = rawAlert !== undefined ? parseInt(rawAlert, 10) : 0;
  const stateMap = ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'MAINTENANCE'];
  state.alertState = stateMap[state.alertCode] || 'NORMAL';

  // Add to recent history for chart (skipped when the history loader already added this point,
  // or when the point has the same timestamp as the last one)
  const lastHist = state.recentHistory[state.recentHistory.length - 1];
  if (!options.skipHistory && (!lastHist || lastHist.time.getTime() !== state.lastPacketTime.getTime())) {
    state.recentHistory.push({
      time: state.lastPacketTime,
      level: state.waterLevelPct
    });
  }
  if (state.recentHistory.length > 25) {
    state.recentHistory.shift();
  }

  // Update UI components
  renderUI(row);

  // Real-time Google Sheets stream forwarder (only for full Supabase DB packets)
  triggerGoogleSheetsAutoSync(row);
}

function setNodeStatus(isOnline) {
  const pill = document.getElementById('node-status');
  if (!pill) return;
  pill.className = `sensor-state-pill ${isOnline ? 'ok' : 'fault'}`;
  pill.textContent = isOnline ? 'ACTIVE' : 'OFFLINE';
}

// FIX: both ultrasonic sensors timing out means the level reading is not real.
function bothSensorsFailed() {
  return state.sensor1Dist <= 0 && state.sensor2Dist <= 0;
}

// Update DOM elements with live telemetry
function renderUI(rawRow) {
  const now = Date.now();
  const packetAgeMs = state.lastPacketTime ? (now - state.lastPacketTime.getTime()) : Infinity;
  const isOnline = state.hasRealData && packetAgeMs <= 30000; // Real hardware active within last 30s
  const timeStr = state.lastPacketTime
    ? state.lastPacketTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Waiting';

  // 1. Sync Status Badge (Strictly checks real hardware presence)
  if (isOnline) {
    el.syncBadge.className = 'status-badge live';
    el.syncText.textContent = `LIVE ${timeStr}`;
  } else {
    const ageSec = Math.round(packetAgeMs / 1000);
    const ageStr = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
    el.syncBadge.className = 'status-badge offline';
    el.syncText.textContent = state.hasRealData ? `OFFLINE (${ageStr})` : 'WAITING FOR NODE';
  }

  // 2. Alert Banner State
  if (!isOnline) {
    el.alertBanner.className = 'alert-banner pre-warning';
    el.alertIcon.textContent = '🔌';
    el.alertTitle.textContent = 'Dam node offline';
    el.alertSubtitle.textContent = state.hasRealData
      ? `Last reading at ${timeStr}. The values below are old. Check the node's power and Wi-Fi.`
      : 'Waiting for initial telemetry packet from SDAS-NODE-01...';
  } else {
    const alertConfig = {
      NORMAL: {
        class: 'alert-banner normal',
        icon: '🛡️',
        title: 'Normal',
        sub: 'Water level is below 60%. The gate stays closed.'
      },
      PRE_WARNING: {
        class: 'alert-banner pre-warning',
        icon: '⚠️',
        title: 'Pre-warning: above 60%',
        sub: 'Water is rising. Inform operators and contacts; the gate stays closed.'
      },
      CLEAR_AREA: {
        class: 'alert-banner clear-area',
        icon: '📢',
        title: 'Clear area: above 80%',
        sub: 'In automatic mode the gate opens to 20%. People must leave the river banks.'
      },
      DANGER: {
        class: 'alert-banner danger',
        icon: '🚨',
        title: 'Danger: above 85%',
        sub: 'In automatic mode the gate opens to 50%. Evacuate the river banks now.'
      },
      MAINTENANCE: {
        class: 'alert-banner pre-warning',
        icon: '🔧',
        title: 'Sensor fault',
        sub: 'The water level may be wrong: the sensors disagree or give no echo.'
      }
    };

    let currentAlert = alertConfig[state.alertState] || alertConfig.NORMAL;
    // FIX: the node was reporting NORMAL / "All sensor nodes nominal" while both
    // HC-SR04 sensors returned -1 (timeout). Never show a green "safe" banner
    // when the water level is not actually being measured.
    if (bothSensorsFailed()) {
      currentAlert = {
        class: 'alert-banner pre-warning',
        icon: '🔧',
        title: 'Water Level Unknown: Both Ultrasonic Sensors Timing Out',
        sub: 'Distance 1 and 2 are -1 cm, so the level shown is not a real measurement. Check HC-SR04 power (5V), level-shifter wiring and Trig/Echo pins.'
      };
    }
    el.alertBanner.className = currentAlert.class;
    el.alertIcon.textContent = currentAlert.icon;
    el.alertTitle.textContent = currentAlert.title;
    el.alertSubtitle.textContent = currentAlert.sub;
  }

  // 3. Circular Gauge
  el.gaugePct.textContent = `${state.waterLevelPct.toFixed(1)}%`;
  
  // Circumference = 2 * PI * 90 = ~565.48
  const strokeOffset = 565 - (565 * state.waterLevelPct) / 100;
  el.gaugeBar.style.strokeDashoffset = strokeOffset;
  
  let gaugeColor = '#0284C7';
  if (!isOnline) gaugeColor = '#64748B';
  else if (state.alertState === 'DANGER') gaugeColor = '#EF4444';
  else if (state.alertState === 'CLEAR_AREA') gaugeColor = '#F97316';
  else if (state.alertState === 'PRE_WARNING') gaugeColor = '#EAB308';
  el.gaugeBar.style.stroke = gaugeColor;

  // Metric numbers
  el.valDepth.textContent = `${state.depthM.toFixed(2)} m`;
  el.valFreeboard.textContent = `${state.freeboardM.toFixed(2)} m`;
  // Distance to the next alert stage. (This tile used to show a volume from an unsourced capacity.)
  const next = [[60, 'pre-warning'], [80, 'clear area'], [85, 'danger']].find(([t]) => state.waterLevelPct < t);
  el.valVolume.textContent = next ? `${(next[0] - state.waterLevelPct).toFixed(1)}%` : 'Over 85%';
  document.getElementById('val-next-label').textContent = next ? `to ${next[1]}` : 'danger level';

  // 4. Reservoir Tank Graphic
  el.tankWater.style.height = `${state.waterLevelPct}%`;
  el.tankPctLabel.textContent = isOnline
    ? `${state.waterLevelPct.toFixed(1)}% full`
    : `${state.waterLevelPct.toFixed(1)}% (last known)`;

  // 5. Actuator & Sluice Gate
  el.gatePercentVal.textContent = `${state.gatePercent}%`;
  el.gateProgressFill.style.width = `${state.gatePercent}%`;
  // Servo travel: 0% = 0 deg, 50% = 90 deg max safety clamp
  const servoAngle = Math.round((state.gatePercent / 100.0) * 180);
  el.gateAngleVal.textContent = `${servoAngle}° (${state.gatePercent <= 50 ? 'Safe Zone' : 'Over Limit'})`;
  el.gateModeVal.textContent = state.controlMode;
  el.gateFlowVal.textContent = state.gatePercent > 0 ? `Active Relief (${state.gatePercent}%)` : 'Closed';

  // Synchronize with Authorized Operator Control Center
  const opGatePct = document.getElementById('op-gate-pct');
  const opServoAngle = document.getElementById('op-servo-angle');
  const opGateMode = document.getElementById('op-gate-mode');
  const opDischarge = document.getElementById('op-discharge-status');
  if (opGatePct) opGatePct.textContent = `${state.gatePercent}%`;
  if (opServoAngle) opServoAngle.textContent = `${servoAngle}°`;
  if (opGateMode) {
    if (state.controlMode === 'AUTO') {
      opGateMode.innerHTML = `<span style="color:#34D399; font-weight:800;">🟢 AUTO</span>`;
    } else if (state.controlMode === 'MANUAL') {
      opGateMode.innerHTML = `<span style="color:#FBBF24; font-weight:800;">🟡 MANUAL</span>`;
    } else {
      opGateMode.innerHTML = `<span style="color:#EF4444; font-weight:800;">🛑 ESTOP</span>`;
    }
  }
  if (opDischarge) opDischarge.textContent = state.gatePercent > 0 ? `Active (${state.gatePercent}%)` : 'Closed';

  // Synchronize active mode button indicators
  const btnAutoMode = document.getElementById('btn-cmd-auto');
  const btnManualMode = document.getElementById('btn-cmd-manual');
  if (btnAutoMode && btnManualMode) {
    if (state.controlMode === 'AUTO') {
      btnAutoMode.classList.add('active-mode');
      btnManualMode.classList.remove('active-mode');
    } else if (state.controlMode === 'MANUAL') {
      btnManualMode.classList.add('active-mode');
      btnAutoMode.classList.remove('active-mode');
    } else {
      btnAutoMode.classList.remove('active-mode');
      btnManualMode.classList.remove('active-mode');
    }
  }

  // 6. Sensor 1 (HC-SR04 Primary)
  const s1Ok = isOnline && state.sensor1Dist > 0;
  el.s1Card.className = s1Ok ? 'sensor-card active' : 'sensor-card fault';
  el.s1Dist.textContent = state.sensor1Dist > 0 ? state.sensor1Dist.toFixed(1) : '--';
  el.s1Status.className = s1Ok ? 'sensor-state-pill ok' : 'sensor-state-pill fault';
  el.s1Status.textContent = isOnline ? (state.sensor1Dist > 0 ? 'ECHO OK' : 'TIMEOUT') : 'OFFLINE';
  el.s1Quality.textContent = isOnline ? (state.sensor1Dist > 0 ? '100% Pulse Return' : 'Acoustic Lost (-1.0cm)') : 'Hardware Not Connected';

  // 7. Sensor 2 (HC-SR04 Redundant)
  const s2Ok = isOnline && state.sensor2Dist > 0;
  el.s2Card.className = s2Ok ? 'sensor-card active' : 'sensor-card fault';
  el.s2Dist.textContent = state.sensor2Dist > 0 ? state.sensor2Dist.toFixed(1) : '--';
  el.s2Status.className = s2Ok ? 'sensor-state-pill ok' : 'sensor-state-pill fault';
  
  if (!isOnline) {
    el.s2Status.textContent = 'OFFLINE';
    el.s2Agreement.textContent = 'Hardware Not Connected';
  } else if (state.sensor2Dist > 0) {
    el.s2Status.textContent = 'ECHO OK';
    el.s2Agreement.textContent = state.sensorsAgreed ? 'Dual-Sensor Verified (±5cm)' : 'Sensor Disagreement';
  } else {
    el.s2Status.textContent = 'STANDBY';
    el.s2Agreement.textContent = 'Single-Sensor Mode (Sensor #2 Idle)';
  }

  // 8. DHT22 Microclimate Sensor
  const dhtOk = isOnline && (state.temperatureC > 0 || state.humidityPct > 0);
  el.dhtCard.className = dhtOk ? 'sensor-card active' : 'sensor-card fault';
  el.dhtTemp.textContent = state.temperatureC > 0 ? `${state.temperatureC.toFixed(1)}°C` : '--';
  el.dhtHum.textContent = state.humidityPct > 0 ? `${state.humidityPct.toFixed(1)}%` : '--';
  el.dhtSpeed.textContent = `${state.speedOfSound} m/s`;
  el.dhtStatus.className = dhtOk ? 'sensor-state-pill ok' : 'sensor-state-pill fault';
  // FIX: showed ONLINE even when the DHT22 gave no reading
  el.dhtStatus.textContent = isOnline ? (dhtOk ? 'ONLINE' : 'NO READING') : 'OFFLINE';

  // 9. Node Health & Packets
  el.nodePackets.textContent = `${packetCount} Packets`;
  const ageSec = Math.round(packetAgeMs / 1000);
  el.nodeLatency.textContent = isOnline ? `${Math.max(1, ageSec)}s ago` : `Offline (${ageSec}s ago)`;
  el.nodeCard.className = isOnline ? 'sensor-card active' : 'sensor-card fault';
  setNodeStatus(isOnline);

  // 10. Raw JSON Inspector
  const rawDisplay = {
    hardware_status: isOnline ? 'ONLINE' : 'OFFLINE',
    hardware_node: 'SDAS-NODE-01',
    packet_age_seconds: isFinite(ageSec) ? ageSec : null,
    ultrasonic_sensor_1_cm: state.sensor1Dist,
    ultrasonic_sensor_2_cm: state.sensor2Dist,
    sensors_in_agreement: state.sensorsAgreed,
    water_level_capacity_pct: state.waterLevelPct,
    water_depth_meters: state.depthM,
    temperature_celsius: state.temperatureC,
    relative_humidity_pct: state.humidityPct,
    speed_of_sound_calibrated_mps: state.speedOfSound,
    sluice_gate_travel_pct: state.gatePercent,
    safety_angle_degrees: servoAngle,
    alert_state_code: state.alertCode,
    alert_stage_label: state.alertState,
    control_mode_label: state.controlMode,
    raw_database_payload: rawRow
  };
  el.rawLog.textContent = JSON.stringify(rawDisplay, null, 2);

  // 11. Render Real-time Trend Chart
  drawChart();
}

// Watchdog timer running every second to catch hardware disconnect immediately
function updateHardwareWatchdog() {
  if (!state.lastPacketTime) return;
  const now = Date.now();
  const packetAgeMs = now - state.lastPacketTime.getTime();
  const isOnline = state.hasRealData && packetAgeMs <= 30000;
  const timeStr = state.lastPacketTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  if (!isOnline) {
    const ageSec = Math.round(packetAgeMs / 1000);
    const ageStr = ageSec < 60 ? `${ageSec}s ago` : `${Math.round(ageSec / 60)}m ago`;
    el.syncBadge.className = 'status-badge offline';
    el.syncText.textContent = `OFFLINE (${ageStr})`;
    el.nodeLatency.textContent = `Offline (${ageStr})`;

    el.s1Status.className = 'sensor-state-pill fault';
    el.s1Status.textContent = 'OFFLINE';
    el.s1Card.className = 'sensor-card fault';

    el.s2Status.className = 'sensor-state-pill fault';
    el.s2Status.textContent = 'OFFLINE';
    el.s2Card.className = 'sensor-card fault';

    el.dhtStatus.className = 'sensor-state-pill fault';
    el.dhtStatus.textContent = 'OFFLINE';
    el.dhtCard.className = 'sensor-card fault';

    el.nodeCard.className = 'sensor-card fault';
    setNodeStatus(false);

    el.alertBanner.className = 'alert-banner pre-warning';
    el.alertIcon.textContent = '🔌';
    el.alertTitle.textContent = 'Dam node offline';
    el.alertSubtitle.textContent = `Last reading at ${timeStr} (${ageStr}). The values below are old. Check the node's power and Wi-Fi.`;
  }
}

// Draw Real-Time Telemetry SVG Stream
function drawChart() {
  const points = state.recentHistory;
  const areaPath = document.getElementById('chart-area-path');
  const linePath = document.getElementById('chart-line-path');
  const activePoint = document.getElementById('chart-point-active');
  const emptyText = document.getElementById('chart-empty-text');

  if (!areaPath || !linePath) return;

  if (points.length < 2) {
    if (emptyText) {
      emptyText.style.display = 'block';
      emptyText.textContent = state.hasRealData
        ? `Hardware telemetry recorded (${state.waterLevelPct.toFixed(1)}%). Waiting for next packet...`
        : 'Connecting to real-time hardware telemetry stream...';
    }
    areaPath.setAttribute('d', '');
    linePath.setAttribute('d', '');
    if (activePoint) activePoint.setAttribute('cx', '-20');
    return;
  }

  if (emptyText) emptyText.style.display = 'none';

  const svgWidth = 700;
  const svgHeight = 220;
  const startX = 60;
  const endX = svgWidth - 25;
  const startY = svgHeight - 35; // 0% baseline
  const endY = 20; // 100% line
  const chartHeight = startY - endY;

  const getX = (i) => startX + (i / (points.length - 1)) * (endX - startX);
  const getY = (val) => startY - (Math.max(0, Math.min(100, val)) / 100.0) * chartHeight;

  let pathD = '';
  points.forEach((pt, idx) => {
    const x = getX(idx).toFixed(1);
    const y = getY(pt.level).toFixed(1);
    if (idx === 0) {
      pathD += `M ${x} ${y}`;
    } else {
      pathD += ` L ${x} ${y}`;
    }
  });

  linePath.setAttribute('d', pathD);

  // Area path: start at first point, go along line, down to 0% baseline, back to start
  const firstX = getX(0).toFixed(1);
  const lastX = getX(points.length - 1).toFixed(1);
  const areaD = `${pathD} L ${lastX} ${startY} L ${firstX} ${startY} Z`;
  areaPath.setAttribute('d', areaD);

  // Update active point marker on latest point
  if (activePoint) {
    const latestPt = points[points.length - 1];
    activePoint.setAttribute('cx', lastX);
    activePoint.setAttribute('cy', getY(latestPt.level).toFixed(1));
  }
}

// Fetch Latest Real Readings from Supabase REST API
async function fetchLatestHardwareReading() {
  try {
    const endpoint = `${SUPABASE_URL}/rest/v1/readings?select=*&order=created_at.desc&limit=1`;
    const res = await fetch(endpoint, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`
      }
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    const data = await res.json();
    if (Array.isArray(data) && data.length > 0) {
      processTelemetryRow(data[0]);
    }
  } catch (err) {
    console.warn('[SDAS Web] REST Fetch Warning:', err.message);
  }
}

// Fetch Initial Historical Points (Last 15 readings)
async function fetchHistoricalPoints() {
  try {
    const endpoint = `${SUPABASE_URL}/rest/v1/readings?select=*&order=created_at.desc&limit=15`;
    const res = await fetch(endpoint, {
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`
      }
    });

    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        // Reverse so oldest first
        const sorted = data.reverse();
        state.recentHistory = sorted.map((r) => ({
          time: new Date(r.created_at),
          level: parseFloat(r.level_pct || r.water_level_pct || 0.0)
        }));
        // FIX: the latest point is already in recentHistory, so do not push it a second time
        processTelemetryRow(sorted[sorted.length - 1], { skipHistory: true });
        drawChart(); // redraw even if the latest row had already been processed by the poller
      }
    }
  } catch (e) {
    console.warn('[SDAS Web] History Fetch:', e.message);
  }
}

// Subscribe to Supabase Realtime Channels
function setupRealtimeSubscription() {
  if (!supabaseClient) return;

  const channel = supabaseClient
    .channel('sdas_web_dashboard_realtime')
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'readings' },
      (payload) => {
        if (payload && payload.new) {
          console.log('[SDAS Web Realtime] New Packet:', payload.new);
          processTelemetryRow(payload.new);
        }
      }
    )
    .subscribe((status) => {
      console.log('[SDAS Web Realtime] Subscription status:', status);
    });
}

// Refresh button listener
if (el.btnRefresh) {
  el.btnRefresh.addEventListener('click', () => {
    el.btnRefresh.textContent = '⏳ Syncing...';
    fetchLatestHardwareReading().finally(() => {
      setTimeout(() => {
        el.btnRefresh.textContent = '🔄 Refresh';
      }, 500);
    });
  });
}

// ============================================================================
// AUTHORIZED OPERATOR CONTROL CENTER & EMERGENCY DISPATCH ENGINE
// ============================================================================

// ============================================================================
// AUTHORIZED OPERATOR SUPABASE AUTHENTICATION & USER MANAGEMENT ENGINE
// ============================================================================

const operatorSession = {
  isAuthorized: false,
  user: null,
  id: null,
  email: null,
  fullName: 'Guest Viewer',
  role: 'VIEWER'
};

// Emergency contacts come only from the Supabase contacts table (operators only). Phone numbers are
// personal data, so none are written in this public page any more.
let contactsList = [];

// Initialize Supabase Auth & Session Listener
async function initSupabaseAuth() {
  if (!supabaseClient) return;

  // 1. Listen for real-time auth changes (Sign-In, Sign-Out, Token Refresh)
  // The profile query runs after the callback returns: supabase-js holds its auth lock during the
  // callback, so a query awaited inside it can hang.
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (session?.user) {
      if (operatorSession.id !== session.user.id) setTimeout(() => applyAuthenticatedUser(session.user), 0);
    } else if (event === 'SIGNED_OUT') {
      applyLoggedOutState();
    }
  });

  // 2. Check existing active session on page launch
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    // Only a real Supabase session can unlock the console (the old Master-PIN session that
    // was restored from sessionStorage has been removed).
    sessionStorage.removeItem('sdas_operator_auth');
    sessionStorage.removeItem('sdas_operator_name');
    if (session?.user) {
      await applyAuthenticatedUser(session.user);
    }
  } catch (e) {
    console.warn('[Supabase Auth] Session fetch:', e.message);
  }
}

// Apply authenticated Supabase user profile. Returns true only for OPERATOR / ADMIN.
async function applyAuthenticatedUser(user) {
  if (!user) return false;

  // Only the profiles row decides the role (an admin sets it). user_metadata is whatever the
  // person typed at sign-up, so it must never grant access; a missing profile or a failed
  // lookup means no access, and new accounts stay PENDING until an admin approves them.
  let profile = null;
  try {
    const { data, error } = await supabaseClient
      .from('profiles')
      .select('role, full_name, email')
      .eq('user_id', user.id)
      .maybeSingle();
    if (!error) profile = data;
  } catch (err) {}

  const role = profile?.role;
  if (role !== 'OPERATOR' && role !== 'ADMIN') {
    try { await supabaseClient.auth.signOut(); } catch (e) {}
    applyLoggedOutState();
    const errBox = document.getElementById('signin-error');
    if (errBox) {
      errBox.textContent = profile
        ? '⏳ This account is waiting for an administrator to approve it as an operator.'
        : '⚠️ Could not confirm an operator role for this account. Try again or contact an administrator.';
      errBox.style.display = 'block';
    }
    return false;
  }
  const fullName = profile.full_name || user.user_metadata?.full_name || user.email.split('@')[0];

  operatorSession.isAuthorized = true;
  operatorSession.user = user;
  operatorSession.id = user.id;
  operatorSession.email = user.email;
  operatorSession.fullName = fullName;
  operatorSession.role = role;

  updateOperatorUiState();
  closeAuthModal();
  loadEmergencyContacts();
  document.dispatchEvent(new CustomEvent('sdas:auth'));
  return true;
}

function applyLoggedOutState() {
  operatorSession.isAuthorized = false;
  operatorSession.user = null;
  operatorSession.id = null;
  operatorSession.email = null;
  operatorSession.fullName = 'Guest Viewer';
  operatorSession.role = 'VIEWER';

  sessionStorage.removeItem('sdas_operator_auth');
  sessionStorage.removeItem('sdas_operator_name');

  contactsList = [];
  renderContactsTable();
  updateOperatorUiState();
  showCommandFeedback('Signed out.', 'waiting');
  document.dispatchEvent(new CustomEvent('sdas:auth'));
}

// Update UI elements based on authorization status. Sections marked .operator-only / .guest-only
// follow the is-operator class on <body>.
function updateOperatorUiState() {
  const authStatus = document.getElementById('operator-auth-status');
  const authLabel = document.getElementById('operator-auth-label');
  const btnToggleAuth = document.getElementById('btn-toggle-auth');
  const ok = operatorSession.isAuthorized;

  document.body.classList.toggle('is-operator', ok);
  if (authStatus) {
    authStatus.className = `operator-badge ${ok ? 'authorized' : 'locked'}`;
    authStatus.title = ok ? (operatorSession.email || '') : 'Sign in to control the gate';
  }
  if (authLabel) authLabel.textContent = ok ? `${operatorSession.fullName} (${operatorSession.role})` : 'View only';
  if (btnToggleAuth) {
    btnToggleAuth.textContent = ok ? 'Sign out' : '🔐 Operator Login';
    btnToggleAuth.className = ok ? 'btn-auth-toggle unlocked' : 'btn-auth-toggle';
  }
}

// Open / Close Operator Auth Modal & Tab Switching
function openAuthModal(defaultTab = 'signin') {
  const modal = document.getElementById('operator-auth-modal');
  if (modal) modal.style.display = 'flex';
  switchAuthTab(defaultTab);
}

function closeAuthModal() {
  const modal = document.getElementById('operator-auth-modal');
  if (modal) modal.style.display = 'none';
}

function switchAuthTab(tabName) {
  const btnSignin = document.getElementById('tab-btn-signin');
  const btnSignup = document.getElementById('tab-btn-signup');
  const contentSignin = document.getElementById('tab-content-signin');
  const contentSignup = document.getElementById('tab-content-signup');
  const signinErr = document.getElementById('signin-error');
  const signupErr = document.getElementById('signup-error');
  if (signinErr) signinErr.style.display = 'none';
  if (signupErr) signupErr.style.display = 'none';

  if (tabName === 'signup') {
    if (btnSignin) btnSignin.className = 'auth-tab-btn';
    if (btnSignup) btnSignup.className = 'auth-tab-btn active';
    if (contentSignin) contentSignin.style.display = 'none';
    if (contentSignup) contentSignup.style.display = 'block';
    const nameInput = document.getElementById('signup-name');
    if (nameInput) nameInput.focus();
  } else {
    if (btnSignin) btnSignin.className = 'auth-tab-btn active';
    if (btnSignup) btnSignup.className = 'auth-tab-btn';
    if (contentSignin) contentSignin.style.display = 'block';
    if (contentSignup) contentSignup.style.display = 'none';
    const emailInput = document.getElementById('signin-email');
    if (emailInput) emailInput.focus();
  }
}

// Handle Supabase Sign In
async function handleSupabaseSignIn(email, password) {
  const errBox = document.getElementById('signin-error');
  const okBox = document.getElementById('signin-success');
  const submitBtn = document.getElementById('btn-submit-signin');
  if (errBox) errBox.style.display = 'none';
  if (okBox) okBox.style.display = 'none';

  if (!email || !password) {
    if (errBox) {
      errBox.textContent = '⚠️ Please enter both email and password.';
      errBox.style.display = 'block';
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';
  }

  try {
    if (!supabaseClient) throw new Error('Supabase client is not initialized.');

    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email: email.trim(),
      password: password
    });

    if (error) {
      // Check for email confirmation requirement
      if (error.message && error.message.toLowerCase().includes('email not confirmed')) {
        if (errBox) {
          errBox.innerHTML = `⚠️ <b>Email Confirmation Pending!</b><br>Supabase has sent a confirmation link to <code>${escapeHtml(email)}</code>.<br><small>Confirm the email, then sign in again.</small>`;
          errBox.style.display = 'block';
        }
        return;
      }
      throw error;
    }

    if (data?.user && await applyAuthenticatedUser(data.user)) {
      showCommandFeedback(`Signed in as ${operatorSession.fullName}.`, 'success');
    }
  } catch (err) {
    if (errBox) {
      errBox.textContent = `⚠️ Sign In Failed: ${err.message || 'Invalid email or password'}`;
      errBox.style.display = 'block';
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Sign in';
    }
  }
}

// Handle Register / Add New Operator
async function handleSupabaseSignUp(fullName, email, password) {
  const errBox = document.getElementById('signup-error');
  const okBox = document.getElementById('signup-success');
  const submitBtn = document.getElementById('btn-submit-signup');
  if (errBox) errBox.style.display = 'none';
  if (okBox) okBox.style.display = 'none';

  if (!fullName || !email || !password) {
    if (errBox) {
      errBox.textContent = '⚠️ All fields are required.';
      errBox.style.display = 'block';
    }
    return;
  }

  if (password.length < 6) {
    if (errBox) {
      errBox.textContent = '⚠️ Password must be at least 6 characters.';
      errBox.style.display = 'block';
    }
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Sending request...';
  }

  try {
    if (!supabaseClient) throw new Error('Supabase client is not initialized.');

    const { data, error } = await supabaseClient.auth.signUp({
      email: email.trim(),
      password: password,
      options: {
        data: {
          full_name: fullName.trim()
        }
      }
    });

    if (error) throw error;

    if (data?.user) {
      // The database creates the profile as PENDING (rls_hardening.sql). An administrator
      // must change the role to OPERATOR before this account can control the dam.
      if (data.session) {
        try { await supabaseClient.auth.signOut(); } catch (e) {}
      }

      if (okBox) {
        okBox.innerHTML = `✅ <b>Account created</b> for <b>${escapeHtml(fullName)}</b> (<small>${escapeHtml(email)}</small>).<br><small>An administrator must approve it as an operator before it can sign in to the console.</small>`;
        okBox.style.display = 'block';
      }

      showCommandFeedback(`✅ Account request created for '${fullName}'. Waiting for administrator approval.`, 'success');
    }
  } catch (err) {
    if (errBox) {
      errBox.textContent = `⚠️ Registration Error: ${err.message}`;
      errBox.style.display = 'block';
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Request account';
    }
  }
}

// Handle Sign Out
async function handleSignOut() {
  try {
    if (supabaseClient) {
      await supabaseClient.auth.signOut();
    }
  } catch (e) {}
  applyLoggedOutState();
}

// Show command feedback in UI
function showCommandFeedback(msg, type = 'waiting') {
  const box = document.getElementById('cmd-feedback-box');
  const text = document.getElementById('cmd-feedback-text');
  const icon = document.getElementById('cmd-feedback-icon');
  // The same line is shown on the Contacts and System pages, where commands can also be sent.
  const contactsBox = document.getElementById('contacts-feedback');
  const contactsText = document.getElementById('contacts-feedback-text');
  const systemText = document.getElementById('system-feedback');
  if (contactsBox) contactsBox.className = `cmd-feedback-box ${type}`;
  if (contactsText) contactsText.textContent = msg;
  if (systemText) systemText.textContent = msg;
  if (!box || !text) return;

  box.className = `cmd-feedback-box ${type}`;
  text.textContent = msg;

  if (type === 'success') {
    if (icon) icon.textContent = '⚡';
  } else if (type === 'error') {
    if (icon) icon.textContent = '⚠️';
  } else {
    if (icon) icon.textContent = '📡';
  }
}

// Puts a command in the Supabase commands table. The dam node reads that table about every 5 s.
// Returns { ok, id, expiresAt }. ok means "queued", NOT "done": console.js follows the row and
// reports the real result, and the gate and mode on screen change only when a new reading says so.
async function dispatchGateCommand(cmdType, targetPct = 0, extraParams = {}) {
  if (!operatorSession.isAuthorized) {
    openAuthModal();
    return { ok: false };
  }

  const clampedPct = Math.max(0, Math.min(50, targetPct)); // 50% hard limit
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
  showCommandFeedback(`Sending ${cmdType}...`, 'waiting');

  try {
    if (!supabaseClient) throw new Error('database library did not load');
    const { data, error } = await supabaseClient.from('commands').insert({
      schema_version: 1,
      type: cmdType,
      issued_by: operatorSession.id,
      params: {
        operator: operatorSession.fullName,
        operator_email: operatorSession.email,
        operator_role: operatorSession.role,
        target_percent: clampedPct,
        issued_via: 'SDAS Web Dashboard',
        timestamp: new Date().toISOString(),
        ...extraParams
      },
      status: 'PENDING',
      expires_at: expiresAt
    }).select('id, status, type, created_at, expires_at');
    if (error) throw error;

    const row = Array.isArray(data) ? data[0] : data;
    showCommandFeedback(`${cmdType} queued. Waiting for the dam node to confirm...`, 'waiting');
    document.dispatchEvent(new CustomEvent('sdas:command', { detail: row }));
    return { ok: true, id: row?.id, expiresAt };
  } catch (err) {
    showCommandFeedback(`${cmdType} was NOT sent: ${err.message}`, 'error');
    return { ok: false, error: err.message };
  }
}

// Emergency Contacts Management
function normalizePhoneNumber(raw) {
  let cleaned = raw.replace(/[\s\-\(\)]/g, '');
  if (cleaned.startsWith('07')) {
    cleaned = '+94' + cleaned.substring(1);
  } else if (cleaned.startsWith('7') && cleaned.length === 9) {
    cleaned = '+94' + cleaned;
  } else if (!cleaned.startsWith('+')) {
    cleaned = '+' + cleaned;
  }
  return cleaned;
}

function formatPhoneDisplay(num) {
  if (num.startsWith('+94') && num.length === 12) {
    return `${num.substring(0, 3)} ${num.substring(3, 5)} ${num.substring(5, 8)} ${num.substring(8)}`;
  }
  return num;
}

// Load contacts from Supabase. Only operators may read them; everyone else sees an empty list.
async function loadEmergencyContacts() {
  try { localStorage.removeItem('sdas_custom_contacts'); } catch (e) {} // old browser copy of the numbers
  if (!operatorSession.isAuthorized || !supabaseClient) {
    contactsList = [];
    renderContactsTable();
    return;
  }
  const { data, error } = await supabaseClient.from('contacts').select('*').order('created_at', { ascending: true });
  if (error) {
    showCommandFeedback(`Could not load contacts: ${error.message}`, 'error');
    return;
  }
  contactsList = (data || [])
    .map((row) => ({
      id: row.id,
      name: row.name || 'Emergency contact',
      phone: (row.phone_encrypted || '').replace(/^enc_aes256_/, ''),
      role: row.role || 'OPERATOR',
      optedIn: row.opted_in !== false
    }))
    .filter((c) => c.phone);
  renderContactsTable();
}

// Render contacts table
function renderContactsTable() {
  const tbody = document.getElementById('contacts-table-body');
  const countBadge = document.getElementById('contacts-count-badge');
  if (!tbody) return;

  tbody.innerHTML = '';
  if (countBadge) countBadge.textContent = `${contactsList.length} number${contactsList.length === 1 ? '' : 's'}`;
  if (!contactsList.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">No contacts yet. Add the first number above.</td></tr>';
    return;
  }

  contactsList.forEach((c) => {
    const tr = document.createElement('tr');
    const roleClass = (c.role || 'operator').toLowerCase().replace(/[^a-z0-9]/g, '_');

    tr.innerHTML = `
      <td><strong>${escapeHtml(c.name)}</strong></td>
      <td><code style="color: #38BDF8; font-weight: 700;">${escapeHtml(formatPhoneDisplay(c.phone))}</code></td>
      <td><span class="contact-role-pill ${roleClass}">${escapeHtml(c.role || 'OPERATOR')}</span></td>
      <td><span class="${c.optedIn ? 'contact-status-active' : 'contact-status-off'}">${c.optedIn ? '● Gets SMS' : '○ Opted out'}</span></td>
      <td>
        <button class="btn-ping-contact" data-phone="${escapeHtml(c.phone)}" data-name="${escapeHtml(c.name)}" title="Test ping this contact">
          Test SMS
        </button>
        <button class="btn-del-contact" data-id="${escapeHtml(c.id)}" title="Remove contact" aria-label="Remove ${escapeHtml(c.name)}">🗑️</button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  // Attach button events
  tbody.querySelectorAll('.btn-ping-contact').forEach(btn => {
    btn.addEventListener('click', () => {
      const phone = btn.getAttribute('data-phone');
      const name = btn.getAttribute('data-name');
      testSingleContactSms(phone, name);
    });
  });

  tbody.querySelectorAll('.btn-del-contact').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-id');
      deleteEmergencyContact(id);
    });
  });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Add new emergency contact
async function addEmergencyContact(name, rawPhone, role) {
  if (!operatorSession.isAuthorized) {
    openAuthModal();
    return;
  }

  const phone = normalizePhoneNumber(rawPhone);
  if (phone.length < 10) {
    showCommandFeedback('Please enter a valid phone number (e.g. 0771234567 or +94771234567).', 'error');
    return;
  }

  // Check duplicate
  if (contactsList.some(c => c.phone === phone)) {
    showCommandFeedback(`${phone} is already in the contact list.`, 'error');
    return;
  }

  const { error } = await supabaseClient.from('contacts').insert({
    name,
    phone_encrypted: phone,
    role: role || 'OPERATOR',
    recipient_group: 'OPERATOR',
    tier: 1,
    opted_in: true
  });
  if (error) {
    showCommandFeedback(`Could not save '${name}': ${error.message}`, 'error');
    return false;
  }
  logAudit('CONTACT_ADDED', { name, role });
  await loadEmergencyContacts();
  showCommandFeedback(`Saved '${name}'. The node updates its SMS list every 10 minutes (first 10 contacts).`, 'success');
  return true;
}

// Records an operator action. Operators may add entries; only administrators can read them.
async function logAudit(action, payload = {}) {
  if (!operatorSession.isAuthorized || !supabaseClient) return;
  const { error } = await supabaseClient.from('audit_log').insert({
    action,
    payload: { ...payload, operator: operatorSession.email, via: 'web dashboard' }
  });
  if (error) console.warn('[Audit]', error.message);
}

// Delete emergency contact
// FIX: previously only removed the row from the page and localStorage, so the number came
// straight back from the Supabase contacts table on the next reload and kept receiving SMS.
async function deleteEmergencyContact(id) {
  if (!operatorSession.isAuthorized) {
    openAuthModal();
    return;
  }

  const removed = contactsList.find((c) => String(c.id) === String(id));
  if (!removed) return;
  const yes = await askConfirm({
    title: 'Remove this contact?',
    body: `${removed.name} (${removed.phone}) will stop getting SMS alerts from the dam.`,
    ok: 'Remove', danger: true
  });
  if (!yes) return;

  const { error } = await supabaseClient.from('contacts').delete().eq('id', removed.id);
  if (error) {
    showCommandFeedback(`Could not remove '${removed.name}': ${error.message}`, 'error');
    return;
  }
  logAudit('CONTACT_REMOVED', { name: removed.name });
  await loadEmergencyContacts();
  showCommandFeedback(`Removed '${removed.name}'.`, 'success');
}

// Test individual contact SMS ping
// FIX: this used to send PREWARN_SMS (an alert to EVERY contact) and then, after a fixed
// 1.2 s timer, claimed the SMS had been delivered even though nothing confirmed it.
// It now tells the firmware which single number to test and reports only what really happened.
async function testSingleContactSms(phone, name) {
  if (!operatorSession.isAuthorized) {
    openAuthModal();
    return;
  }

  await dispatchGateCommand('PREWARN_SMS', 0, { test_only: true, target_phone: phone, target_name: name });
}

// Broadcast full emergency SMS
async function triggerFullEmergencyBroadcast() {
  if (!operatorSession.isAuthorized) {
    openAuthModal();
    return;
  }

  if (!contactsList.length) {
    showCommandFeedback('There are no contacts to text. Add a number first.', 'error');
    return;
  }
  const yes = await askConfirm({
    title: `Text all ${contactsList.length} contacts?`,
    body: `The dam node will send its PRE-WARNING text to everyone on this list. The level is now ${state.waterLevelPct.toFixed(1)}%.`,
    ok: 'Send SMS', danger: true
  });
  if (!yes) return;
  const r = await dispatchGateCommand('PREWARN_SMS', 0, { test_only: false });
  if (r.ok) logAudit('SMS_BROADCAST_REQUESTED', { recipients: contactsList.length });
}

// ============================================================================
// GOOGLE SHEETS LIVE TELEMETRY BRIDGE
// Target Sheet: https://docs.google.com/spreadsheets/d/1Qx9yU15Ht66sRxXjezvFSamN4StEV8ylWi5XWCFwSFw
// ============================================================================

function triggerGoogleSheetsAutoSync(row) {
  const chkAuto = document.getElementById('chk-sheets-auto-sync');
  const inputUrl = document.getElementById('input-sheets-webhook');
  const url = inputUrl ? inputUrl.value.trim() : (localStorage.getItem('sdas_sheets_webhook_url') || '');

  if (!url || (chkAuto && !chkAuto.checked)) return;

  const payload = {
    created_at: row.created_at || new Date().toISOString(),
    node_id: "SDAS-NODE-01",
    water_level_pct: state.waterLevelPct,
    depth_m: state.depthM,
    freeboard_m: state.freeboardM,
    sensor_1_dist: state.sensor1Dist,
    sensor_2_dist: state.sensor2Dist,
    sensors_agreed: state.sensorsAgreed,
    temperature_c: state.temperatureC,
    humidity_pct: state.humidityPct,
    gate_percent: state.gatePercent,
    alert_stage: state.alertState,
    control_mode: state.controlMode,
    source: "SDAS Web Live Stream"
  };

  sendTelemetryToGoogleSheet(payload);
}

// FIX: Batch Export sent raw database rows (level_pct, distance_1, alert_state = 3 ...) while
// live sync sent water_level_pct, sensor_1_dist, alert_stage = 'DANGER' ... so the Apps Script
// received two different formats. Both now use the same row shape.
function readingToSheetRow(r) {
  const level = parseFloat(r.level_pct ?? r.water_level_pct ?? 0) || 0;
  const depth = (level / 100) * DAM_TOTAL_HEIGHT_M;
  const stages = ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'MAINTENANCE'];
  const modes = ['AUTO', 'MANUAL', 'EMERGENCY_STOP'];
  return {
    created_at: r.created_at,
    node_id: r.device_id || 'SDAS-NODE-01',
    water_level_pct: level,
    depth_m: parseFloat(depth.toFixed(2)),
    freeboard_m: parseFloat(Math.max(0, DAM_TOTAL_HEIGHT_M - depth).toFixed(2)),
    sensor_1_dist: r.distance_1 ?? -1,
    sensor_2_dist: r.distance_2 ?? -1,
    sensors_agreed: Boolean(r.sensors_agreed),
    temperature_c: r.temperature ?? 0,
    humidity_pct: r.humidity ?? 0,
    gate_percent: r.gate_percent ?? 0,
    alert_stage: stages[r.alert_state] || 'UNKNOWN',
    control_mode: modes[r.control_mode] || 'UNKNOWN',
    source: 'SDAS Web Batch Export'
  };
}

async function sendTelemetryToGoogleSheet(data, isBatch = false) {
  const statusBox = document.getElementById('sheets-sync-status');
  const inputUrl = document.getElementById('input-sheets-webhook');
  const url = inputUrl ? inputUrl.value.trim() : (localStorage.getItem('sdas_sheets_webhook_url') || '');

  if (!url) {
    if (statusBox) {
      statusBox.className = 'sheets-status-bar waiting';
      statusBox.innerHTML = `ℹ️ <b>Live Stream Ready</b>: Deploy <code>google_sheets/SDAS_GoogleSheets_Logger.gs</code> in your Sheet and paste the Web App URL above to enable real-time rows.`;
    }
    return;
  }

  const timeStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (statusBox) {
    statusBox.className = 'sheets-status-bar waiting';
    statusBox.textContent = `⏳ Streaming packet to Google Sheet at ${timeStr}...`;
  }

  try {
    await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify(data),
      mode: 'no-cors'
    });

    // Note: mode 'no-cors' means the browser cannot read Google's reply, so "sent" is the most
    // this page can know. Check the Sheet itself to confirm rows arrived.
    if (statusBox) {
      statusBox.className = 'sheets-status-bar success';
      statusBox.textContent = isBatch
        ? `📤 Sent ${Array.isArray(data) ? data.length : 1} readings to Google Sheet at ${timeStr} (check the sheet to confirm).`
        : `🟢 Telemetry row sent to Google Sheet at ${timeStr} (Level: ${state.waterLevelPct.toFixed(1)}%)`;
    }
  } catch (err) {
    if (statusBox) {
      statusBox.className = 'sheets-status-bar error';
      statusBox.textContent = `❌ Google Sheets Error: ${err.message}`;
    }
  }
}

// ---------------------------------------------------------------------------
// Rule-based advice panel (advisory only; the ESP32 controls the gate).
// Uses its own 60-minute history so the trend is not based on just the last 2 minutes.
// ---------------------------------------------------------------------------
async function updateRuleAdvice() {
  const rules = window.SDASRules;
  const setText = (id, text, cls) => {
    const node = document.getElementById(id);
    if (!node) return;
    node.textContent = text;
    if (cls !== undefined) node.className = `advice-value ${cls}`;
  };
  if (!rules) return;
  try {
    // Newest first: with a row limit, oldest-first would drop the latest readings.
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const endpoint = `${SUPABASE_URL}/rest/v1/readings?select=created_at,level_pct,distance_1,distance_2` +
      `&created_at=gte.${encodeURIComponent(since)}&order=created_at.desc&limit=1000`;
    const res = await fetch(endpoint, { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = (await res.json()).reverse();
    if (!Array.isArray(rows) || rows.length === 0) {
      setText('advice-forecast', '--', '');
      setText('advice-forecast-sub', 'No readings in the last 60 minutes.');
      setText('advice-sensors', '--', '');
      setText('advice-sensors-sub', 'No readings in the last 60 minutes.');
      setText('advice-stage', '--', '');
      setText('advice-stage-sub', 'Advice appears when the node sends data.');
      return;
    }
    const pts = rows.map((r) => ({ t: new Date(r.created_at).getTime(), level: parseFloat(r.level_pct) }));
    const last = rows[rows.length - 1];
    const level = parseFloat(last.level_pct) || 0;

    const tr = rules.trend(pts, level);
    if (tr.ok) {
      const cls = tr.projectedStage === 'DANGER' ? 'bad' : tr.projectedStage === 'NORMAL' ? 'ok' : 'warn';
      setText('advice-forecast', `${tr.projected.toFixed(1)}% (${tr.label})`, cls);
      const eta = tr.minutesToNext !== null ? ` · reaches ${tr.nextThreshold}% in about ${Math.round(tr.minutesToNext)} min` : '';
      setText('advice-forecast-sub', `Rate ${(tr.rate * 60).toFixed(1)}% per hour from ${tr.points} readings over ${tr.spanMin.toFixed(0)} min${eta}.`);
    } else {
      setText('advice-forecast', '--', '');
      setText('advice-forecast-sub', tr.reason);
    }

    const sc = rules.sensorCheck(parseFloat(last.distance_1), parseFloat(last.distance_2));
    setText('advice-sensors', sc.verdict, sc.level);
    setText('advice-sensors-sub', sc.text);

    const adv = rules.advice(level, tr);
    const stageCls = adv.adviceStage === 'DANGER' ? 'bad' : adv.adviceStage === 'NORMAL' ? 'ok' : 'warn';
    setText('advice-stage', adv.adviceStage.replace('_', ' '), stageCls);
    setText('advice-stage-sub', adv.text);
    setText('advice-updated', `Advisory only · updated ${new Date().toLocaleTimeString()}`);
  } catch (err) {
    setText('advice-forecast-sub', `Could not load history: ${err.message}`);
  }
}

// Initialize on page load
window.addEventListener('DOMContentLoaded', () => {
  fetchHistoricalPoints();
  updateRuleAdvice();
  setInterval(updateRuleAdvice, 60000);
  fetchLatestHardwareReading();
  setupRealtimeSubscription();
  updateOperatorUiState();
  initSupabaseAuth();
  renderContactsTable();

  // Watchdog timer checking hardware freshness every second
  setInterval(updateHardwareWatchdog, 1000);

  // Polling fallback every 3 seconds to guarantee telemetry freshness
  setInterval(fetchLatestHardwareReading, 3000);

  // Resize canvas on window change
  window.addEventListener('resize', drawChart);

  // Operator Auth Modal event listeners
  const btnToggleAuth = document.getElementById('btn-toggle-auth');
  const btnModalClose = document.getElementById('btn-modal-close');

  const tabBtnSignin = document.getElementById('tab-btn-signin');
  const tabBtnSignup = document.getElementById('tab-btn-signup');

  const formSignin = document.getElementById('form-operator-signin');
  const formSignup = document.getElementById('form-operator-signup');
  const btnTogglePass = document.getElementById('btn-toggle-signin-pass');


  // Toggle Auth: Sign Out if authorized, or Open Sign In modal
  if (btnToggleAuth) {
    btnToggleAuth.addEventListener('click', () => {
      if (operatorSession.isAuthorized) {
        handleSignOut();
      } else {
        openAuthModal('signin');
      }
    });
  }

  document.querySelectorAll('[data-open-auth]').forEach((b) => b.addEventListener('click', () => openAuthModal('signin')));
  if (btnModalClose) btnModalClose.addEventListener('click', closeAuthModal);

  // Modal Tab switching
  if (tabBtnSignin) tabBtnSignin.addEventListener('click', () => switchAuthTab('signin'));
  if (tabBtnSignup) tabBtnSignup.addEventListener('click', () => switchAuthTab('signup'));

  // Toggle password visibility
  if (btnTogglePass) {
    btnTogglePass.addEventListener('click', () => {
      const passInput = document.getElementById('signin-password');
      if (passInput) {
        if (passInput.type === 'password') {
          passInput.type = 'text';
          btnTogglePass.textContent = 'Hide Password';
        } else {
          passInput.type = 'password';
          btnTogglePass.textContent = 'Show Password';
        }
      }
    });
  }

  // Handle Sign In submission
  if (formSignin) {
    formSignin.addEventListener('submit', (e) => {
      e.preventDefault();
      const emailInput = document.getElementById('signin-email');
      const passInput = document.getElementById('signin-password');
      if (emailInput && passInput) {
        handleSupabaseSignIn(emailInput.value, passInput.value);
      }
    });
  }

  // Handle Sign Up / Register Operator submission
  if (formSignup) {
    formSignup.addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('signup-name');
      const emailInput = document.getElementById('signup-email');
      const passInput = document.getElementById('signup-password');

      if (nameInput && emailInput && passInput) {
        handleSupabaseSignUp(
          nameInput.value,
          emailInput.value,
          passInput.value
        );
      }
    });
  }

  // Gate Command Action Buttons
  const btnAuto = document.getElementById('btn-cmd-auto');
  const btnManual = document.getElementById('btn-cmd-manual');
  const btnOpen20 = document.getElementById('btn-cmd-open20');
  const btnOpen50 = document.getElementById('btn-cmd-open50');
  const btnClose = document.getElementById('btn-cmd-close');
  const btnEstop = document.getElementById('btn-cmd-estop');

  // Every command that can move the gate asks first. Emergency stop never waits for a question.
  const confirmCommand = async (cmd, pct, title, body) => {
    if (!operatorSession.isAuthorized) { openAuthModal(); return; }
    if (await askConfirm({ title, body, ok: title.replace('?', ''), danger: cmd === 'OPEN_50' })) dispatchGateCommand(cmd, pct);
  };
  const nowText = () => `The level is ${state.waterLevelPct.toFixed(1)}% and the gate is ${state.gatePercent}% open.`;
  const holdText = 'This position holds for 10 minutes, then the gate returns to automatic.';

  if (btnAuto) btnAuto.addEventListener('click', () => confirmCommand('AUTO', 0, 'Return to automatic?',
    `${nowText()} The node will set the gate from the water level.`));
  if (btnManual) btnManual.addEventListener('click', () => confirmCommand('MANUAL', state.gatePercent, 'Switch to manual?',
    `${nowText()} ${holdText}`));
  if (btnOpen20) btnOpen20.addEventListener('click', () => confirmCommand('OPEN_20', 20, 'Open gate to 20%?',
    `${nowText()} Water will rise downstream. ${holdText}`));
  if (btnOpen50) btnOpen50.addEventListener('click', () => confirmCommand('OPEN_50', 50, 'Open gate to 50%?',
    `${nowText()} This is the maximum release. Make sure the river banks are clear. ${holdText}`));
  if (btnClose) btnClose.addEventListener('click', () => confirmCommand('CLOSE', 0, 'Close the gate?',
    `${nowText()}${state.waterLevelPct >= 80 ? ' The level is high: closing stops flood relief.' : ''} ${holdText}`));
  if (btnEstop) btnEstop.addEventListener('click', () => dispatchGateCommand('ESTOP', 0));

  const btnDualSensors = document.getElementById('btn-toggle-dual-sensors');
  if (btnDualSensors) btnDualSensors.addEventListener('click', () => dispatchGateCommand('SENSOR_2', 0));
  const btnToggleRgb = document.getElementById('btn-toggle-rgb');
  if (btnToggleRgb) btnToggleRgb.addEventListener('click', () => dispatchGateCommand('RGB', 0));

  // Gate Position Slider
  const gateSlider = document.getElementById('gate-slider');
  const gateSliderVal = document.getElementById('gate-slider-val');
  const btnApplySlider = document.getElementById('btn-apply-slider');

  if (gateSlider && gateSliderVal) {
    gateSlider.addEventListener('input', () => {
      const val = parseInt(gateSlider.value, 10);
      const preset = val === 0 ? 0 : (val <= 20 ? 20 : 50);
      const angle = Math.round((preset / 100.0) * 180);
      gateSliderVal.textContent = preset === val
        ? `${val}% (${angle}°)`
        : `${val}% → sends ${preset}% (${angle}°)`;
    });
  }

  // FIX: the hardware only understands the presets CLOSE / OPEN_20 / OPEN_50 (the old payload was
  // just the command name). Choosing 30% used to send OPEN_50 while the log said "30%", so the gate
  // opened further than the operator asked. The slider now says which preset will be sent and asks
  // for confirmation when it differs from the chosen value.
  const sliderToPreset = (val) => {
    if (val === 0) return { cmd: 'CLOSE', pct: 0 };
    if (val <= 20) return { cmd: 'OPEN_20', pct: 20 };
    return { cmd: 'OPEN_50', pct: 50 };
  };

  if (btnApplySlider && gateSlider) {
    btnApplySlider.addEventListener('click', () => {
      const preset = sliderToPreset(parseInt(gateSlider.value, 10));
      confirmCommand(preset.cmd, preset.pct, preset.pct === 0 ? 'Close the gate?' : `Open gate to ${preset.pct}%?`,
        `${nowText()} The gate supports 0%, 20% and 50% only. ${holdText}`);
    });
  }

  // Emergency Broadcast Buttons
  const btnBroadcastAlert = document.getElementById('btn-broadcast-alert');
  const btnTestSms = document.getElementById('btn-test-sms');

  if (btnBroadcastAlert) btnBroadcastAlert.addEventListener('click', triggerFullEmergencyBroadcast);
  if (btnTestSms) {
    btnTestSms.addEventListener('click', () => {
      if (!operatorSession.isAuthorized) {
        openAuthModal();
        return;
      }
      // FIX: flag this as a test so the firmware can send a test message instead of a real flood alert
      dispatchGateCommand('PREWARN_SMS', 0, { test_only: true });
    });
  }

  // Add Contact Form
  const formAddContact = document.getElementById('form-add-contact');
  if (formAddContact) {
    formAddContact.addEventListener('submit', (e) => {
      e.preventDefault();
      const nameInput = document.getElementById('contact-name');
      const phoneInput = document.getElementById('contact-phone');
      const roleInput = document.getElementById('contact-role');

      if (nameInput && phoneInput) {
        const name = nameInput.value.trim();
        const phone = phoneInput.value.trim();
        const role = roleInput ? roleInput.value : 'OPERATOR';

        if (name && phone) {
          addEmergencyContact(name, phone, role).then((saved) => {
            if (!saved) return; // keep what was typed so it can be corrected
            nameInput.value = '';
            phoneInput.value = '';
          });
        }
      }
    });
  }

  // Google Sheets Integration Controls
  const inputWebhook = document.getElementById('input-sheets-webhook');
  const btnSaveWebhook = document.getElementById('btn-save-sheets-url');
  const btnSyncNow = document.getElementById('btn-sheets-sync-now');
  const btnBatchSync = document.getElementById('btn-sheets-batch-sync');
  const statusBox = document.getElementById('sheets-sync-status');

  if (inputWebhook) {
    const savedUrl = localStorage.getItem('sdas_sheets_webhook_url') || '';
    inputWebhook.value = savedUrl;
    if (savedUrl && statusBox) {
      statusBox.className = 'sheets-status-bar success';
      statusBox.innerHTML = `🟢 <b>Google Sheets Bridge Linked</b>: Ready to stream live telemetry to sheet.`;
    }
  }

  if (btnSaveWebhook && inputWebhook) {
    btnSaveWebhook.addEventListener('click', () => {
      const val = inputWebhook.value.trim();
      localStorage.setItem('sdas_sheets_webhook_url', val);
      if (statusBox) {
        statusBox.className = 'sheets-status-bar success';
        statusBox.innerHTML = `✅ <b>Webhook URL Saved!</b> Live rows will now stream to Google Sheet.`;
      }
    });
  }

  if (btnSyncNow) {
    btnSyncNow.addEventListener('click', () => {
      triggerGoogleSheetsAutoSync({
        created_at: new Date().toISOString()
      });
    });
  }

  if (btnBatchSync) {
    btnBatchSync.addEventListener('click', async () => {
      if (statusBox) {
        statusBox.className = 'sheets-status-bar waiting';
        statusBox.textContent = '⏳ Querying Supabase cloud for historical telemetry readings...';
      }

      try {
        const res = await fetch(`${SUPABASE_URL}/rest/v1/readings?select=*&order=created_at.desc&limit=50`, {
          headers: {
            'apikey': SUPABASE_KEY,
            'Authorization': `Bearer ${SUPABASE_KEY}`
          }
        });

        if (res.ok) {
          const readings = await res.json();
          if (Array.isArray(readings) && readings.length > 0) {
            // oldest first so rows land in time order
            await sendTelemetryToGoogleSheet(readings.slice().reverse().map(readingToSheetRow), true);
          } else {
            if (statusBox) statusBox.textContent = 'ℹ️ No readings found in Supabase database.';
          }
        } else {
          throw new Error(`HTTP ${res.status}`);
        }
      } catch (err) {
        if (statusBox) {
          statusBox.className = 'sheets-status-bar error';
          statusBox.textContent = `❌ Batch export failed: ${err.message}`;
        }
      }
    });
  }
});
