// SDAS dashboard pages: navigation, command tracking, flood reports, alerts, history, weather,
// community messages and the audit log. Live readings, sign-in, commands and contacts are in app.js.
(function () {
  const $ = (id) => document.getElementById(id);
  const db = supabaseClient;
  const PAGES = ['overview', 'control', 'reports', 'alerts', 'history', 'weather', 'contacts', 'system'];

  const STAGES = {
    NORMAL: { label: 'All clear', icon: '✅', cls: 'ok' },
    PRE_WARNING: { label: 'Pre-warning', icon: '⚠️', cls: 'pre' },
    CLEAR_AREA: { label: 'Clear area', icon: '📢', cls: 'clear' },
    DANGER: { label: 'Danger', icon: '🚨', cls: 'danger' },
    SENSOR_FAULT: { label: 'Sensor fault', icon: '🔧', cls: 'info' }
  };
  const COMMANDS = {
    AUTO: 'Return to automatic', MANUAL: 'Manual mode', OPEN_20: 'Open gate to 20%', OPEN_50: 'Open gate to 50%',
    CLOSE: 'Close gate', ESTOP: 'Emergency stop', PREWARN_SMS: 'Send SMS', SENSOR_2: 'Turn on both water sensors', RGB: 'Invert warning light'
  };

  const hhmm = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const when = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '--';
    return d.toDateString() === new Date().toDateString() ? `Today ${hhmm(d)}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${hhmm(d)}`;
  };
  const empty = (text) => `<div class="feed-empty">${escapeHtml(text)}</div>`;
  const failed = (what, error) => `<div class="feed-empty error">Could not load ${what}: ${escapeHtml(error.message || String(error))}</div>`;
  const isOperator = () => operatorSession.isAuthorized;

  // ------------------------------------------------------------------ confirm dialog
  let closeConfirm = null;
  window.askConfirm = ({ title, body, ok = 'Continue', danger = false }) => new Promise((resolve) => {
    if (closeConfirm) closeConfirm(false);
    const modal = $('confirm-modal');
    const opener = document.activeElement;
    $('confirm-title').textContent = title;
    $('confirm-body').textContent = body;
    $('confirm-ok').textContent = ok;
    $('confirm-ok').classList.toggle('btn-danger', danger);
    modal.style.display = 'flex';
    $('confirm-cancel').focus(); // pressing Enter by reflex must not move the gate
    closeConfirm = (answer) => {
      closeConfirm = null;
      modal.style.display = 'none';
      if (opener && opener.focus) opener.focus();
      resolve(answer);
    };
  });
  $('confirm-ok').addEventListener('click', () => closeConfirm && closeConfirm(true));
  $('confirm-cancel').addEventListener('click', () => closeConfirm && closeConfirm(false));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (closeConfirm) closeConfirm(false);
    else closeAuthModal();
  });
  const tell = (title, body) => window.askConfirm({ title, body, ok: 'OK' });

  // ------------------------------------------------------------------ pages
  let currentPage = null;
  const loaders = {
    overview: () => loadAlerts(),
    control: () => loadCommands(),
    reports: () => { loadReports(); loadCommunity(); },
    alerts: () => loadAlerts(),
    history: () => loadHistory(),
    weather: () => loadWeather(),
    contacts: () => {},
    system: () => loadAudit()
  };
  function showPage() {
    const wanted = location.hash.slice(1);
    const page = PAGES.includes(wanted) ? wanted : 'overview';
    if (currentPage && page !== currentPage) window.scrollTo(0, 0);
    currentPage = page;
    document.querySelectorAll('.page').forEach((s) => { s.hidden = s.dataset.page !== page; });
    document.querySelectorAll('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === page;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
      if (on) $('page-nav').scrollLeft = a.offsetLeft - 60;
    });
    loaders[page]();
  }

  // ------------------------------------------------------------------ commands
  // PENDING past its expiry is never run by the node, even though the row still says PENDING.
  const commandState = (c) => (c.status === 'PENDING' && c.expires_at && new Date(c.expires_at) < new Date() ? 'EXPIRED' : c.status);
  const COMMAND_STATES = {
    PENDING: { label: 'Waiting for node', cls: 'pre' },
    ACKNOWLEDGED: { label: 'Received by node', cls: 'info' },
    EXECUTED: { label: 'Done', cls: 'ok' },
    REJECTED: { label: 'Rejected by node', cls: 'danger' },
    EXPIRED: { label: 'Expired, not run', cls: 'muted' }
  };

  async function loadCommands() {
    const box = $('cmd-history');
    if (!db || !isOperator()) { box.innerHTML = ''; return; }
    const { data, error } = await db.from('commands').select('*').order('created_at', { ascending: false }).limit(15);
    if (error) { box.innerHTML = failed('commands', error); return; }
    if (!data.length) { box.innerHTML = empty('No commands have been sent yet.'); return; }
    box.innerHTML = data.map((c) => {
      const st = COMMAND_STATES[commandState(c)] || { label: c.status, cls: 'muted' };
      const name = c.type === 'PREWARN_SMS' && c.params && c.params.test_only ? 'Send test SMS' : (COMMANDS[c.type] || c.type);
      return `<div class="feed-item">
        <div class="feed-top"><strong>${escapeHtml(name)}</strong><span class="tag ${st.cls}">${escapeHtml(st.label)}</span></div>
        <div class="feed-meta">${escapeHtml(when(c.created_at))} &bull; ${escapeHtml((c.params && c.params.operator) || 'operator')}</div>
      </div>`;
    }).join('');
  }

  let trackTimer = null;
  function trackCommand(row) {
    clearInterval(trackTimer);
    if (!row || !row.id) return;
    const started = Date.now();
    const name = COMMANDS[row.type] || row.type;
    const box = $('cmd-tracker');
    let current = row;

    const draw = () => {
      const st = commandState(current);
      const waited = Math.round((Date.now() - started) / 1000);
      const finished = ['EXECUTED', 'REJECTED', 'EXPIRED'].includes(st);
      let msg = `Waiting for the dam node (${waited} s)`;
      let type = 'waiting';
      if (st === 'EXECUTED') { msg = 'The dam node confirmed this command.'; type = 'success'; }
      else if (st === 'REJECTED') { msg = 'The dam node rejected this command. Nothing was changed.'; type = 'error'; }
      else if (st === 'EXPIRED') { msg = 'Expired before the node received it. It will not run.'; type = 'error'; }
      else if (st === 'ACKNOWLEDGED') msg = 'The dam node received it and is working on it.';
      else if (waited > 30) { msg = `Not confirmed. The node may be offline. It will still run if the node reconnects before ${hhmm(row.expires_at)}.`; type = 'error'; }
      const reached = st === 'PENDING' ? 1 : st === 'ACKNOWLEDGED' ? 2 : 3;
      const lastStep = finished && st !== 'EXECUTED' ? COMMAND_STATES[st].label : 'Done';
      box.hidden = false;
      box.className = `cmd-tracker ${type}`;
      box.innerHTML = `<strong>${escapeHtml(name)}</strong>
        <div class="steps" aria-hidden="true">${['Sent', 'Received', lastStep].map((s, i) => `<span class="${i < reached ? 'on' : ''}">${s}</span>`).join('')}</div>
        <p>${escapeHtml(msg)}</p>`;
      showCommandFeedback(`${name}: ${msg}`, type);
      return finished;
    };

    draw();
    loadCommands();
    trackTimer = setInterval(async () => {
      const { data, error } = await db.from('commands').select('id, status, expires_at').eq('id', row.id).maybeSingle();
      const before = current.status;
      if (!error && data) current = { ...row, ...data };
      if (current.status !== before) loadCommands();
      if (draw()) {
        clearInterval(trackTimer);
        loadCommands();
        fetchLatestHardwareReading();
      }
    }, 2000);
  }
  document.addEventListener('sdas:command', (e) => {
    trackCommand(e.detail);
    if (e.detail) logAudit('COMMAND_SENT', { type: e.detail.type, command_id: e.detail.id });
  });

  // ------------------------------------------------------------------ flood reports
  let reports = [];
  let reportFilter = 'PENDING';
  const REPORT_TAGS = {
    PENDING: ['Waiting', 'pre'], VERIFIED: ['Verified', 'danger'], RESOLVED: ['Resolved', 'ok'], REJECTED: ['Rejected', 'muted']
  };
  async function loadReports() {
    if (!db) return;
    const { data, error } = await db.from('flood_reports').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) { $('report-list').innerHTML = failed('flood reports', error); return; }
    reports = data;
    const waiting = reports.filter((r) => r.status === 'PENDING').length;
    $('nav-reports-count').hidden = !waiting;
    $('nav-reports-count').textContent = waiting;
    drawReports();
  }
  // Residents supply this value, so only http(s) links are shown.
  const safeUrl = (u) => {
    try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : null; } catch (e) { return null; }
  };
  function drawReports() {
    const rows = reports.filter((r) => reportFilter === 'ALL' || r.status === reportFilter);
    if (!rows.length) {
      $('report-list').innerHTML = empty(reportFilter === 'PENDING' ? 'No reports are waiting.' : 'No reports here.');
      return;
    }
    $('report-list').innerHTML = rows.map((r) => {
      const [label, cls] = REPORT_TAGS[r.status] || [r.status, 'muted'];
      const photo = safeUrl(r.photo_url);
      // Reports sent without GPS carry the dam's own position and say so in the place name.
      const hasGps = r.latitude !== null && Number.isFinite(Number(r.latitude)) && !/no GPS/i.test(r.location_name || '');
      const act = (status, text, kind) => `<button type="button" class="btn-small ${kind}" data-report="${escapeHtml(r.id)}" data-status="${status}">${text}</button>`;
      let actions = '';
      if (isOperator() && r.status === 'PENDING') actions = act('VERIFIED', 'Verify', 'go') + act('REJECTED', 'Reject', '');
      if (isOperator() && r.status === 'VERIFIED') actions = act('RESOLVED', 'Mark resolved', 'go');
      const meta = [when(r.created_at)];
      if (r.water_depth_est) meta.push(`Water: ${r.water_depth_est}`);
      if (r.distance_km != null) meta.push(`${Number(r.distance_km).toFixed(1)} km from dam`);
      if (isOperator() && r.reporter_name) meta.push(r.reporter_name);
      return `<article class="feed-item">
        <div class="feed-top"><strong>${escapeHtml(r.location_name || 'Unknown place')}</strong><span class="tag ${cls}">${escapeHtml(label)}</span></div>
        <p>${escapeHtml(r.description || 'No description')}</p>
        ${photo ? `<a href="${escapeHtml(photo)}" target="_blank" rel="noopener noreferrer"><img class="report-photo" src="${escapeHtml(photo)}" alt="Photo sent with this report" loading="lazy"></a>` : ''}
        <div class="feed-meta">${meta.map(escapeHtml).join(' &bull; ')}</div>
        <div class="feed-actions">${actions}${hasGps
          ? `<a class="btn-small" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps?q=${Number(r.latitude)},${Number(r.longitude)}">Open map</a>`
          : '<span class="hint">No GPS position</span>'}</div>
      </article>`;
    }).join('');
  }
  $('report-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-report]');
    if (!btn) return;
    const id = btn.dataset.report;
    const status = btn.dataset.status;
    const r = reports.find((x) => String(x.id) === id);
    if (!r) return;
    const ask = {
      VERIFIED: ['Verify this report?', `"${r.location_name}" will show as a verified flood to every resident.`, 'Verify'],
      REJECTED: ['Reject this report?', `"${r.location_name}" will not be shown as verified.`, 'Reject'],
      RESOLVED: ['Mark as resolved?', `"${r.location_name}" will no longer show as an active flood.`, 'Mark resolved']
    }[status];
    if (!await window.askConfirm({ title: ask[0], body: ask[1], ok: ask[2] })) return;
    const change = { status };
    if (status !== 'RESOLVED') { change.verified_by = operatorSession.id; change.verified_at = new Date().toISOString(); }
    btn.disabled = true;
    // select() returns the changed rows: without permission an update reports no error but changes nothing
    const { data, error } = await db.from('flood_reports').update(change).eq('id', id).select('id');
    if (error || !data || !data.length) {
      btn.disabled = false;
      tell('Not saved', error ? error.message : 'Your account could not change this report.');
      return;
    }
    logAudit(`FLOOD_REPORT_${status}`, { report_id: id, location: r.location_name });
    loadReports();
  });

  // ------------------------------------------------------------------ community
  async function loadCommunity() {
    if (!db) return;
    const box = $('community-list');
    const { data, error } = await db.from('community_messages').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) { box.innerHTML = failed('messages', error); return; }
    if (!data.length) { box.innerHTML = empty('No messages yet.'); return; }
    box.innerHTML = data.reverse().map((m) => {
      const official = m.sender_role === 'OPERATOR' || m.is_system;
      return `<div class="feed-item ${official ? 'official' : ''}">
        <div class="feed-top"><strong>${escapeHtml(m.sender_name || 'Resident')}</strong>${official ? '<span class="tag info">Official</span>' : ''}</div>
        <p>${escapeHtml(m.message)}</p><div class="feed-meta">${escapeHtml(when(m.created_at))}</div></div>`;
    }).join('');
    box.scrollTop = box.scrollHeight;
  }
  $('form-community').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = $('community-text');
    const message = input.value.trim();
    if (!message || !isOperator()) return;
    if (!await window.askConfirm({ title: 'Post as an official message?', body: message, ok: 'Post' })) return;
    const { error } = await db.from('community_messages').insert({
      dam_id: 'TABBOWA-01', sender_name: operatorSession.fullName, sender_role: 'OPERATOR', message, is_system: false
    });
    if (error) { tell('Not posted', error.message); return; }
    input.value = '';
    logAudit('COMMUNITY_MESSAGE_POSTED', { message });
    loadCommunity();
  });

  // ------------------------------------------------------------------ alerts
  let alerts = [];
  let alertFilter = 'ALL';
  const alertItem = (a) => {
    const s = STAGES[a.stage] || { label: a.stage, icon: 'ℹ️', cls: 'muted' };
    const meta = [when(a.created_at)];
    if (a.water_level_pct != null) meta.push(`Level ${Number(a.water_level_pct).toFixed(1)}%`);
    if (a.gate_percent != null) meta.push(`Gate ${Number(a.gate_percent)}%`);
    return `<div class="feed-item stage-${s.cls}">
      <div class="feed-top"><strong>${s.icon} ${escapeHtml(s.label)}</strong><span class="tag muted">${a.source === 'MANUAL' ? 'Operator' : 'Automatic'}</span></div>
      <p>${escapeHtml(a.message)}</p>
      <div class="feed-meta">${meta.map(escapeHtml).join(' &bull; ')}</div>
    </div>`;
  };
  async function loadAlerts() {
    if (!db) return;
    const { data, error } = await db.from('alerts').select('*').order('created_at', { ascending: false }).limit(100);
    if (error) {
      $('alert-list').innerHTML = failed('alerts', error);
      $('ov-alerts').innerHTML = failed('alerts', error);
      return;
    }
    alerts = data;
    $('ov-alerts').innerHTML = alerts.length ? alerts.slice(0, 4).map(alertItem).join('') : empty('No alerts have been sent yet.');
    drawAlerts();
  }
  function drawAlerts() {
    const rows = alerts.filter((a) => alertFilter === 'ALL' || a.stage === alertFilter);
    $('alert-list').innerHTML = rows.length ? rows.map(alertItem).join('') : empty('No alerts here.');
  }

  const TEMPLATES = {
    PRE_WARNING: 'Tabbowa Dam: the water level is rising. Stay alert and keep away from the river.',
    CLEAR_AREA: 'Tabbowa Dam: water will be released. Leave the river banks and the spillway area now.',
    DANGER: 'Tabbowa Dam: DANGER. Move to higher ground now. Do not cross moving water. Call 117 for help.',
    NORMAL: 'Tabbowa Dam: all clear. The water level is back to normal. Keep away from damaged roads and banks.'
  };
  const stageSelect = $('alert-stage');
  const alertMessage = $('alert-message');
  const countAlert = () => { $('alert-count').textContent = `${alertMessage.value.length} / 400`; };
  const fillTemplate = () => { alertMessage.value = TEMPLATES[stageSelect.value]; countAlert(); };
  stageSelect.addEventListener('change', fillTemplate);
  alertMessage.addEventListener('input', countAlert);
  fillTemplate();
  $('form-alert').addEventListener('submit', async (e) => {
    e.preventDefault();
    const stage = stageSelect.value;
    const message = alertMessage.value.trim();
    const status = $('alert-status');
    if (!message || !isOperator()) return;
    const fresh = state.lastPacketTime && Date.now() - state.lastPacketTime.getTime() <= 30000;
    const live = fresh && TEMPLATES[state.alertState] ? state.alertState : null;
    const liveName = live === 'NORMAL' ? 'Normal' : live ? STAGES[live].label : '';
    const now = live ? `The dam is at ${state.waterLevelPct.toFixed(1)}% (${liveName}).` : 'The dam is not sending live readings.';
    const mismatch = Boolean(live && live !== stage);
    if (!await window.askConfirm({
      title: `Send "${STAGES[stage].label}" to all residents?`,
      body: `${now}${mismatch ? ' This does NOT match the stage you chose.' : ''}\n\n${message}`,
      ok: 'Send alert',
      danger: stage !== 'NORMAL' || mismatch
    })) return;
    status.className = 'form-status';
    status.textContent = 'Sending...';
    const { error } = await db.from('alerts').insert({
      stage, source: 'MANUAL', message,
      water_level_pct: live ? state.waterLevelPct : null, gate_percent: live ? state.gatePercent : null
    });
    if (error) { status.className = 'form-status bad'; status.textContent = `Not sent: ${error.message}`; return; }
    status.className = 'form-status good';
    status.textContent = `Sent at ${hhmm(Date.now())}. It is now in the public app.`;
    logAudit('PUBLIC_ALERT_SENT', { stage, message });
    loadAlerts();
  });

  // ------------------------------------------------------------------ charts
  const THRESHOLDS = [[60, 'Pre-warning 60%', '#FACC15'], [80, 'Clear area 80%', '#FB923C'], [85, 'Danger 85%', '#F87171']];
  const SLOTS = 48;
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  document.body.appendChild(tip);
  const showTip = (x, y, html) => {
    tip.innerHTML = html;
    tip.hidden = false;
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(8, Math.min(x - w / 2, window.innerWidth - w - 8))}px`;
    tip.style.top = `${Math.max(8, y - tip.offsetHeight - 14)}px`;
  };
  const hideTip = () => { tip.hidden = true; };

  function drawLevelChart(box, points, from, to) {
    const W = Math.max(300, box.clientWidth);
    const H = 300;
    const m = { l: 44, r: 12, t: 12, b: 28 };
    const x = (t) => m.l + ((t - from) / (to - from)) * (W - m.l - m.r);
    const y = (v) => m.t + (1 - v / 100) * (H - m.t - m.b);
    const multiDay = to - from > 36 * 3600e3;
    const label = (t) => (multiDay ? new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }) : hhmm(t));
    // An empty slot means the node sent nothing: break the line instead of inventing values.
    const gap = ((to - from) / SLOTS) * 2.1;
    const joined = (i) => i > 0 && points[i].t - points[i - 1].t < gap;
    const line = points.map((p, i) => `${joined(i) ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
    const lonely = points.filter((p, i) => !joined(i) && !(i + 1 < points.length && joined(i + 1)));
    const ticks = W < 560 ? 3 : 6;
    const tickTimes = Array.from({ length: ticks + 1 }, (_, i) => from + ((to - from) * i) / ticks);
    const anchor = (i) => (i === 0 ? 'start' : i === ticks ? 'end' : 'middle');
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Water level over time">
      ${[0, 25, 50, 75, 100].map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('')}
      ${THRESHOLDS.map(([v, , c]) => `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke="${c}" stroke-width="1.5" stroke-dasharray="5 4"/>`).join('')}
      ${tickTimes.map((t, i) => `<text class="axis" x="${x(t)}" y="${H - 8}" text-anchor="${anchor(i)}">${label(t)}</text>`).join('')}
      <path d="${line}" fill="none" stroke="#38BDF8" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${lonely.map((p) => `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="3" fill="#38BDF8"/>`).join('')}
      <g class="cross" visibility="hidden"><line y1="${m.t}" y2="${H - m.b}" stroke="#94A3B8"/><circle r="5" fill="#38BDF8" stroke="#111C35" stroke-width="2"/></g>
    </svg><div class="chart-key">${THRESHOLDS.map(([, t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div>`;
    if (!points.length) return;
    const svg = box.querySelector('svg');
    const cross = box.querySelector('.cross');
    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const t = from + ((((e.clientX - r.left) / r.width) * W - m.l) / (W - m.l - m.r)) * (to - from);
      const p = points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
      cross.setAttribute('visibility', 'visible');
      cross.querySelector('line').setAttribute('x1', x(p.t));
      cross.querySelector('line').setAttribute('x2', x(p.t));
      cross.querySelector('circle').setAttribute('cx', x(p.t));
      cross.querySelector('circle').setAttribute('cy', y(p.v));
      showTip(r.left + (x(p.t) * r.width) / W, r.top + (y(p.v) * r.height) / H,
        `<strong>${p.v.toFixed(1)}%</strong><span>${escapeHtml(when(p.t))}</span><span>Gate ${p.gate}%</span>`);
    });
    svg.addEventListener('pointerleave', () => { cross.setAttribute('visibility', 'hidden'); hideTip(); });
  }

  // ------------------------------------------------------------------ history
  // The database returns at most 1000 rows per request, under 2 hours of readings. So a range is read
  // as 48 equal slots, taking the last good reading of each; the highest and lowest are asked for
  // directly, so they are exact for the whole range. Finished slots never change, so they are cached.
  const slotCache = new Map();
  let historyHours = 24;
  let historyPoints = [];
  let historyRun = 0;
  const FIELDS = 'created_at, level_pct, gate_percent';
  const goodReadings = () => db.from('readings').select(FIELDS).neq('alert_state', 4); // 4 = sensor fault, not a real level
  const toPoint = (r) => ({ t: new Date(r.created_at).getTime(), v: Number(r.level_pct), gate: Number(r.gate_percent) || 0 });

  async function loadHistory() {
    if (!db) return;
    const run = ++historyRun;
    const size = (historyHours * 3600e3) / SLOTS;
    const to = Math.ceil(Date.now() / size) * size;
    const from = to - SLOTS * size;
    const starts = Array.from({ length: SLOTS }, (_, i) => from + i * size);
    if (!historyPoints.length) $('history-note').textContent = 'Loading...';
    try {
      const queue = starts.slice();
      const found = new Map();
      const worker = async () => {
        while (queue.length && run === historyRun) {
          const s = queue.shift();
          const key = `${size}:${s}`;
          if (slotCache.has(key)) { found.set(s, slotCache.get(key)); continue; }
          const { data, error } = await goodReadings()
            .gte('created_at', new Date(s).toISOString()).lt('created_at', new Date(s + size).toISOString())
            .order('created_at', { ascending: false }).limit(1);
          if (error) throw error;
          const p = data[0] ? toPoint(data[0]) : null;
          if (s + size < Date.now() - 60000) slotCache.set(key, p);
          found.set(s, p);
        }
      };
      const edge = (ascending) => goodReadings().gte('created_at', new Date(from).toISOString()).order('level_pct', { ascending }).limit(1);
      const [hi, lo] = await Promise.all([edge(false), edge(true), ...Array.from({ length: 6 }, worker)]);
      if (run !== historyRun) return;
      if (hi.error || lo.error) throw hi.error || lo.error;
      historyPoints = starts.map((s) => found.get(s)).filter(Boolean);
      const stat = (label, r) => `<div class="stat"><span>${label}</span><strong>${r ? `${r.v.toFixed(1)}%` : '--'}</strong><small>${r ? escapeHtml(when(r.t)) : 'No readings'}</small></div>`;
      $('history-stats').innerHTML = stat('Latest', historyPoints[historyPoints.length - 1])
        + stat('Highest', hi.data[0] && toPoint(hi.data[0])) + stat('Lowest', lo.data[0] && toPoint(lo.data[0]));
      drawLevelChart($('history-chart'), historyPoints, from, to);
      const every = size >= 3600e3 ? `${size / 3600e3} h` : `${size / 60e3} min`;
      $('history-note').textContent = historyPoints.length
        ? `One reading every ${every}. Gaps mean the dam sent no good reading. Highest and lowest use every reading.`
        : 'The dam sent no readings in this period.';
      $('history-table').innerHTML = `<table class="contacts-table"><thead><tr><th>Time</th><th>Level</th><th>Gate</th></tr></thead><tbody>${historyPoints.slice().reverse()
        .map((p) => `<tr><td>${escapeHtml(when(p.t))}</td><td>${p.v.toFixed(1)}%</td><td>${p.gate}%</td></tr>`).join('')}</tbody></table>`;
    } catch (err) {
      if (run === historyRun) $('history-note').textContent = `Could not load history: ${err.message}`;
    }
  }
  $('btn-history-csv').addEventListener('click', () => {
    if (!historyPoints.length) return;
    const csv = ['time,level_pct,gate_pct', ...historyPoints.map((p) => `${new Date(p.t).toISOString()},${p.v},${p.gate}`)].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `tabbowa-water-level-${historyHours}h.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });

  // ------------------------------------------------------------------ weather (Open-Meteo, no key)
  const WX_URL = 'https://api.open-meteo.com/v1/forecast?latitude=8.0362&longitude=79.8283'
    + '&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m,weather_code'
    + '&hourly=precipitation_probability,precipitation&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum'
    + '&timezone=Asia%2FColombo&forecast_days=5';
  const sky = (c) => {
    if (c === 0) return ['Clear', '☀️'];
    if (c <= 2) return ['Partly cloudy', '⛅'];
    if (c === 3) return ['Overcast', '☁️'];
    if (c === 45 || c === 48) return ['Fog', '🌫️'];
    if (c >= 51 && c <= 57) return ['Drizzle', '🌦️'];
    if (c >= 61 && c <= 67) return ['Rain', '🌧️'];
    if (c >= 80 && c <= 82) return ['Showers', '🌧️'];
    if (c >= 95) return ['Thunderstorm', '⛈️'];
    return ['Cloudy', '☁️'];
  };
  let rain = [];
  let weatherAt = 0;
  async function loadWeather() {
    if (Date.now() - weatherAt < 10 * 60e3) { drawRain(); return; }
    try {
      const res = await fetch(WX_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      const c = j.current;
      const start = Math.max(0, j.hourly.time.findIndex((t) => t.slice(0, 13) === c.time.slice(0, 13)));
      rain = j.hourly.time.slice(start, start + 24).map((t, i) => ({
        hour: t.slice(11, 16), mm: j.hourly.precipitation[start + i] || 0, chance: j.hourly.precipitation_probability[start + i]
      }));
      const total = rain.reduce((s, r) => s + r.mm, 0);
      const stat = (label, value) => `<div class="stat"><span>${label}</span><strong>${value}</strong></div>`;
      $('wx-now').innerHTML = stat('Sky', `${sky(c.weather_code)[1]} ${sky(c.weather_code)[0]}`) + stat('Temperature', `${c.temperature_2m}°C`)
        + stat('Humidity', `${c.relative_humidity_2m}%`) + stat('Wind', `${c.wind_speed_10m} km/h`) + stat('Rain, next 24 h', `${total.toFixed(1)} mm`);
      $('wx-days').innerHTML = j.daily.time.map((d, i) => {
        const [text, icon] = sky(j.daily.weather_code[i]);
        const day = new Date(`${d}T12:00`).toLocaleDateString([], { weekday: 'long' });
        return `<div class="wx-day"><span>${day}</span><b role="img" aria-label="${text}">${icon}</b><span>${Math.round(j.daily.temperature_2m_max[i])}° / ${Math.round(j.daily.temperature_2m_min[i])}°</span><span>${(j.daily.precipitation_sum[i] || 0).toFixed(1)} mm</span></div>`;
      }).join('');
      $('wx-updated').textContent = `Updated ${hhmm(Date.now())}`;
      weatherAt = Date.now();
      drawRain();
    } catch (err) {
      if (!weatherAt) $('wx-now').innerHTML = failed('the weather', err);
    }
  }
  function drawRain() {
    const box = $('wx-rain');
    if (!rain.length || !box.clientWidth) return;
    const W = Math.max(300, box.clientWidth);
    const H = 230;
    const m = { l: 48, r: 8, t: 10, b: 26 };
    const max = Math.max(2, Math.ceil(Math.max(...rain.map((r) => r.mm))));
    const bw = (W - m.l - m.r) / rain.length;
    const y = (v) => m.t + (1 - v / max) * (H - m.t - m.b);
    box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Rain per hour">
      ${[0, max / 2, max].map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/><text class="axis" x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v} mm</text>`).join('')}
      ${rain.map((r, i) => {
        const x = m.l + i * bw + 1;
        const w = bw - 2;
        const h = y(0) - y(r.mm);
        const k = Math.min(4, h, w / 2);
        const bar = h > 0 ? `<path d="M${x} ${y(0)}V${y(r.mm) + k}q0 ${-k} ${k} ${-k}h${w - 2 * k}q${k} 0 ${k} ${k}V${y(0)}Z" fill="#38BDF8"/>` : '';
        const tick = i % 4 === 0 ? `<text class="axis" x="${x + w / 2}" y="${H - 8}" text-anchor="middle">${r.hour}</text>` : '';
        return `${bar}${tick}<rect data-i="${i}" x="${x - 1}" y="${m.t}" width="${bw}" height="${H - m.t - m.b}" fill="transparent"/>`;
      }).join('')}</svg>${rain.every((r) => !r.mm) ? '<p class="hint">No rain is forecast.</p>' : ''}`;
    const svg = box.querySelector('svg');
    svg.addEventListener('pointermove', (e) => {
      const i = e.target.dataset ? e.target.dataset.i : undefined;
      if (i === undefined) { hideTip(); return; }
      const b = e.target.getBoundingClientRect();
      showTip(b.left + b.width / 2, b.top + b.height * (1 - rain[i].mm / max),
        `<strong>${rain[i].mm} mm</strong><span>${rain[i].hour}</span><span>Chance ${rain[i].chance ?? '--'}%</span>`);
    });
    svg.addEventListener('pointerleave', hideTip);
  }

  // ------------------------------------------------------------------ audit log
  async function loadAudit() {
    const box = $('audit-list');
    if (!db || !isOperator()) { box.innerHTML = ''; return; }
    if (operatorSession.role !== 'ADMIN') { box.innerHTML = empty('Sign in as an administrator to read the audit log.'); return; }
    const { data, error } = await db.from('audit_log').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) { box.innerHTML = failed('the audit log', error); return; }
    const title = (s) => String(s).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());
    box.innerHTML = data.length ? data.map((a) => `<div class="feed-item"><div class="feed-top"><strong>${escapeHtml(title(a.action))}</strong></div>
      <div class="feed-meta">${escapeHtml(when(a.created_at))} &bull; ${escapeHtml((a.payload && a.payload.operator) || 'unknown')}</div></div>`).join('') : empty('Nothing has been recorded yet.');
  }

  // ------------------------------------------------------------------ wiring
  const chips = (rowId, attr, onPick) => $(rowId).addEventListener('click', (e) => {
    const b = e.target.closest(`[${attr}]`);
    if (!b) return;
    $(rowId).querySelectorAll(`[${attr}]`).forEach((c) => c.classList.toggle('active', c === b));
    onPick(b.getAttribute(attr));
  });
  chips('report-filters', 'data-report-filter', (v) => { reportFilter = v; drawReports(); });
  chips('alert-filters', 'data-alert-filter', (v) => { alertFilter = v; drawAlerts(); });
  chips('history-ranges', 'data-hours', (v) => { historyHours = Number(v); historyPoints = []; loadHistory(); });

  const refreshers = { commands: loadCommands, reports: loadReports, community: loadCommunity, alerts: loadAlerts, audit: loadAudit };
  document.querySelectorAll('[data-refresh]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    await refreshers[b.dataset.refresh]();
    b.disabled = false;
  }));
  document.addEventListener('sdas:auth', () => {
    if (!isOperator()) { clearInterval(trackTimer); $('cmd-tracker').hidden = true; }
    loaders[currentPage]();
    if (currentPage !== 'reports') loadReports();
  });
  window.addEventListener('hashchange', showPage);
  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (currentPage === 'history') loadHistory();
      if (currentPage === 'weather') drawRain();
    }, 250);
  });

  showPage();
  if (currentPage !== 'reports') loadReports(); // fills the count in the menu
  if (db) {
    const on = (table, fn) => db.channel(`dash-${table}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, () => fn())
      .subscribe((s) => { if (s === 'SUBSCRIBED') fn(); });
    on('alerts', loadAlerts);
    on('flood_reports', loadReports);
    on('community_messages', () => { if (currentPage === 'reports') loadCommunity(); });
  }
  // Realtime can go quiet without an error, so also re-check what is on screen.
  setInterval(() => {
    if (document.hidden) return;
    loadAlerts();
    loadReports();
    if (currentPage === 'control') loadCommands();
    if (currentPage === 'history') loadHistory();
    if (currentPage === 'weather') loadWeather();
  }, 30000);
})();
