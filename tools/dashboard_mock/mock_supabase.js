// TEST ONLY. Stands in for supabase-js so the dashboard can be checked without touching the real
// project. Served only by tools/dashboard_mock/server.js, never by web_dashboard/server.js.
(function () {
  const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
  const q = new URLSearchParams(location.search);
  const level = Number(q.get('level') || 72);
  const offline = q.has('offline');
  const stage = (v) => (v >= 85 ? 3 : v >= 80 ? 2 : v >= 60 ? 1 : 0);
  const wave = (min) => Math.max(5, level - 18 * (1 - Math.cos(min / 300)) - min / 900);
  const reading = (min) => {
    const v = Number(wave(min).toFixed(1));
    return {
      id: 1e6 - Math.round(min * 12), device_id: 'SDAS-NODE-01', level_pct: v, distance_1: 50 - v * 0.4, distance_2: 50.6 - v * 0.4,
      temperature: 29.4, humidity: 78, alert_state: stage(v), control_mode: 0, gate_percent: v >= 85 ? 50 : v >= 80 ? 20 : 0,
      sensors_agreed: true, created_at: ago(min)
    };
  };
  const lag = offline ? 14 : 0.05;
  const user = { id: '11111111-1111-4111-8111-111111111111', email: 'operator@example.test', user_metadata: {} };
  const T = {
    profiles: [{ user_id: user.id, role: 'ADMIN', full_name: 'Test Operator', email: user.email }],
    commands: [
      { id: 'c1', type: 'OPEN_20', status: 'EXECUTED', params: { operator: 'Test Operator' }, created_at: ago(95), expires_at: ago(90) },
      { id: 'c2', type: 'AUTO', status: 'PENDING', params: { operator: 'Test Operator' }, created_at: ago(300), expires_at: ago(295) }
    ],
    alerts: [
      { id: 'a1', stage: 'PRE_WARNING', source: 'AUTO', message: 'Tabbowa Dam [PRE-WARNING]: Water level reached 60.4% (rising).', water_level_pct: 60.4, gate_percent: 0, created_at: ago(120) },
      { id: 'a2', stage: 'NORMAL', source: 'AUTO', message: 'Tabbowa Dam: Water level normalized to 57.0%.', water_level_pct: 57, gate_percent: 0, created_at: ago(1500) },
      { id: 'a3', stage: 'DANGER', source: 'MANUAL', message: 'Move to higher ground now.', water_level_pct: 86, gate_percent: 50, created_at: ago(1900) }
    ],
    flood_reports: [
      { id: 'f1', status: 'PENDING', location_name: 'Low bridge, Karuwalagaswewa road', description: 'Water is over the road. <b>Cars cannot pass</b>', latitude: 8.05, longitude: 79.85, distance_km: 2.8, water_depth_est: 'Knee deep', reporter_name: 'Resident A', created_at: ago(12) },
      { id: 'f2', status: 'PENDING', location_name: 'Paddy field (typed by citizen, no GPS)', description: 'Canal is overflowing.', latitude: 8.0362, longitude: 79.8283, photo_url: 'javascript:alert(1)', created_at: ago(40) },
      { id: 'f3', status: 'VERIFIED', location_name: 'School lane', description: 'Ankle-deep water.', latitude: 8.03, longitude: 79.84, created_at: ago(200) }
    ],
    community_messages: [
      { id: 'm1', sender_name: 'Community Member', sender_role: 'CITIZEN', message: 'Is the bridge open?', created_at: ago(30) },
      { id: 'm2', sender_name: 'Test Operator', sender_role: 'OPERATOR', message: 'The low bridge is closed. Use the main road.', created_at: ago(20) }
    ],
    contacts: [
      { id: 'k1', name: 'Duty Engineer', phone_encrypted: '+94700000001', role: 'OPERATOR', opted_in: true, created_at: ago(9000) },
      { id: 'k2', name: 'Police Post', phone_encrypted: 'enc_aes256_+94700000002', role: 'POLICE', opted_in: false, created_at: ago(8000) }
    ],
    audit_log: [{ id: 'l1', action: 'FLOOD_REPORT_VERIFIED', payload: { operator: user.email }, created_at: ago(190) }]
  };
  window.__mock = { T, writes: [], nodeReplies: !q.has('silent') };
  let seq = 0;

  function readings(filters, order, limit) {
    let from = Date.now() - 30 * 864e5;
    let to = Date.now() - lag * 60000;
    filters.forEach(([op, k, v]) => {
      if (k !== 'created_at') return;
      if (op === 'gte') from = Math.max(from, +new Date(v));
      if (op === 'lt') to = Math.min(to, +new Date(v) - 1);
    });
    if (to < from) return [];
    const cap = Math.min(limit || 1000, 1000); // the same row cap as the real API
    const span = (to - from) / 60000;
    let rows;
    if (order && order[0] === 'created_at' && !order[1]) rows = Array.from({ length: cap }, (_, i) => (Date.now() - to) / 60000 + i * 0.08);
    else rows = Array.from({ length: 2000 }, (_, i) => (Date.now() - to) / 60000 + (span * i) / 2000);
    rows = rows.filter((m) => m <= (Date.now() - from) / 60000).map(reading);
    if (order && order[0] === 'level_pct') rows.sort((a, b) => (order[1] ? 1 : -1) * (a.level_pct - b.level_pct));
    return rows.slice(0, cap);
  }

  function query(table) {
    const s = { op: 'select', filters: [], order: null, limit: null, single: false };
    const signedIn = () => Boolean(window.__mock.session);
    const run = () => {
      const PRIVATE = ['commands', 'contacts', 'audit_log', 'profiles'];
      if (!signedIn() && (s.op !== 'select' || PRIVATE.includes(table))) {
        return s.op === 'select' ? { data: s.single ? null : [], error: null } : { data: null, error: { message: 'new row violates row-level security policy' } };
      }
      if (table === 'readings') return { data: readings(s.filters, s.order, s.limit), error: null };
      const match = (r) => s.filters.every(([op, k, v]) => (op === 'eq' ? String(r[k]) === String(v) : op === 'neq' ? r[k] !== v : true));
      if (s.op === 'insert') {
        const rows = [].concat(s.body).map((b) => ({ id: `n${(seq += 1)}`, created_at: new Date().toISOString(), ...b }));
        T[table].push(...rows);
        window.__mock.writes.push({ table, op: 'insert', rows });
        if (table === 'commands' && window.__mock.nodeReplies) {
          setTimeout(() => { rows[0].status = 'ACKNOWLEDGED'; }, 2500);
          setTimeout(() => { rows[0].status = 'EXECUTED'; }, 5000);
        }
        return { data: JSON.parse(JSON.stringify(rows)), error: null };
      }
      let rows = (T[table] || []).filter(match);
      if (s.op === 'update') { rows.forEach((r) => Object.assign(r, s.body)); window.__mock.writes.push({ table, op: 'update', body: s.body }); }
      if (s.op === 'delete') { T[table] = T[table].filter((r) => !match(r)); window.__mock.writes.push({ table, op: 'delete' }); }
      if (s.order) rows = rows.slice().sort((a, b) => (s.order[1] ? 1 : -1) * (a[s.order[0]] > b[s.order[0]] ? 1 : -1));
      if (s.limit) rows = rows.slice(0, s.limit);
      rows = JSON.parse(JSON.stringify(rows));
      return { data: s.single ? rows[0] || null : rows, error: null };
    };
    const api = {
      select() { return api; },
      insert(b) { s.op = 'insert'; s.body = b; return api; },
      update(b) { s.op = 'update'; s.body = b; return api; },
      delete() { s.op = 'delete'; return api; },
      order(k, o) { s.order = [k, !o || o.ascending !== false]; return api; },
      limit(n) { s.limit = n; return api; },
      maybeSingle() { s.single = true; return api; },
      then(ok, bad) { return new Promise((r) => { setTimeout(() => r(run()), 15); }).then(ok, bad); }
    };
    ['eq', 'neq', 'gte', 'lt'].forEach((op) => { api[op] = (k, v) => { s.filters.push([op, k, v]); return api; }; });
    return api;
  }

  let authCb = null;
  window.supabase = {
    createClient: () => ({
      from: query,
      channel: () => ({ on() { return this; }, subscribe(cb) { if (cb) setTimeout(() => cb('SUBSCRIBED'), 20); return this; } }),
      removeChannel() {},
      auth: {
        onAuthStateChange(cb) { authCb = cb; return { data: { subscription: { unsubscribe() {} } } }; },
        async getSession() { return { data: { session: window.__mock.session || null } }; },
        async signInWithPassword({ password }) {
          if (password !== 'test-only') return { data: {}, error: { message: 'Invalid login credentials' } };
          window.__mock.session = { user };
          if (authCb) authCb('SIGNED_IN', window.__mock.session);
          return { data: { user }, error: null };
        },
        async signOut() { window.__mock.session = null; if (authCb) authCb('SIGNED_OUT', null); }
      }
    })
  };

  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opt) => {
    const u = String(url);
    if (u.includes('.supabase.co/')) {
      const p = new URL(u).searchParams;
      const filters = p.get('created_at') ? [['gte', 'created_at', p.get('created_at').replace('gte.', '')]] : [];
      const [k, dir] = (p.get('order') || 'created_at.desc').split('.');
      return new Response(JSON.stringify(readings(filters, [k, dir === 'asc'], Number(p.get('limit')))), { status: 200 });
    }
    if (u.includes('open-meteo')) {
      const day = new Date().toISOString().slice(0, 10);
      const time = Array.from({ length: 48 }, (_, i) => `${day}T${String(i % 24).padStart(2, '0')}:00`);
      const days = Array.from({ length: 5 }, (_, i) => new Date(Date.now() + i * 864e5).toISOString().slice(0, 10));
      return new Response(JSON.stringify({
        current: { time: `${day}T09:00`, temperature_2m: 29.1, relative_humidity_2m: 81, precipitation: 0, wind_speed_10m: 14.2, weather_code: 61 },
        hourly: { time, precipitation: time.map((_, i) => Number(Math.max(0, 6 * Math.sin(i / 4) - 1).toFixed(1))), precipitation_probability: time.map((_, i) => (i * 7) % 100) },
        daily: { time: days, weather_code: [61, 80, 95, 3, 1], temperature_2m_max: [30, 29, 28, 30, 31], temperature_2m_min: [24, 24, 23, 24, 25], precipitation_sum: [22, 31, 48, 4, 0] }
      }), { status: 200 });
    }
    return realFetch(url, opt);
  };
})();
