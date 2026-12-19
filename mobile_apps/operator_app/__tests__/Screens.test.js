// Every other operator screen opens with data, and the level history is read correctly.
import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { loadLevelHistory, splitAtGaps, SLOTS } from '../src/levelHistory';
import HistoryInsightsScreen from '../src/components/HistoryInsightsScreen';
import ContactsScreen from '../src/components/ContactsScreen';
import AlertsSMSScreen from '../src/components/AlertsSMSScreen';
import SettingsScreen from '../src/components/SettingsScreen';
import FloodReportsScreen from '../src/components/FloodReportsScreen';
import ActivityScreen from '../src/components/ActivityScreen';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const mockDb = { tables: {}, writes: [], error: null, denied: false };

jest.mock('../src/supabaseClient', () => {
  const query = (table) => {
    const s = { filters: [], order: null, limit: 1000, write: null };
    const q = {
      select() { return q; },
      eq() { return q; },
      neq(k, v) { s.filters.push((r) => r[k] !== v); return q; },
      gte(k, v) { s.filters.push((r) => r[k] >= v); return q; },
      lt(k, v) { s.filters.push((r) => r[k] < v); return q; },
      order(k, o) { s.order = [k, o.ascending]; return q; },
      limit(n) { s.limit = Math.min(n, 1000); return q; },
      insert(v) { s.write = ['insert', v]; return q; },
      update(v) { s.write = ['update', v]; return q; },
      delete() { s.write = ['delete']; return q; },
      then(ok, bad) {
        if (s.write) {
          if (mockDb.error) return Promise.resolve({ data: null, error: { message: mockDb.error } }).then(ok, bad);
          mockDb.writes.push([table, ...s.write]);
          return Promise.resolve({ data: mockDb.denied ? [] : [{ id: 'new', status: 'PENDING' }], error: null }).then(ok, bad);
        }
        let rows = (mockDb.tables[table] || []).filter((r) => s.filters.every((f) => f(r)));
        if (s.order) rows = rows.slice().sort((a, b) => (s.order[1] ? 1 : -1) * (a[s.order[0]] > b[s.order[0]] ? 1 : -1));
        return Promise.resolve({ data: rows.slice(0, s.limit), error: null }).then(ok, bad);
      }
    };
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from: query, channel: () => channel, removeChannel: () => {}, auth: { signOut: jest.fn() } } };
});

const NOW = new Date('2026-12-19T06:00:00Z').getTime();
const iso = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'op@example.test', fullName: 'Test Operator', role: 'ADMIN' };
const settle = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  Object.assign(mockDb, { writes: [], error: null, denied: false });
  mockDb.tables = {
    readings: [{ created_at: iso(0.1), level_pct: 72, gate_percent: 0, control_mode: 0, alert_state: 1 }],
    contacts: [{ id: 1, name: 'Duty Engineer', phone_encrypted: '+94700000001', role: 'OFFICER', tier: 1, created_at: iso(50) }],
    flood_reports: [{ id: 'f1', location_name: 'Low bridge', description: 'Water on road', status: 'PENDING', created_at: iso(5) }],
    community_messages: [{ id: 'm1', sender_name: 'Resident', sender_role: 'CITIZEN', message: 'Is the bridge open?', created_at: iso(9) }],
    audit_log: [{ id: 'a1', action: 'COMMAND_SENT', payload: { operator: 'op@example.test' }, created_at: iso(3) }]
  };
});
afterEach(() => { jest.useRealTimers(); });

test('history covers the whole range, skips sensor faults and has exact extremes', async () => {
  // one reading a minute for 24 h = 1440 rows, more than the 1000-row limit
  mockDb.tables.readings = Array.from({ length: 1440 }, (_, m) => ({ created_at: iso(m), level_pct: 50, alert_state: 0 }));
  mockDb.tables.readings[777].level_pct = 91.5;
  mockDb.tables.readings[333].level_pct = 12.5;
  mockDb.tables.readings[400] = { created_at: iso(400), level_pct: 0, alert_state: 4 };
  const h = await loadLevelHistory(24, NOW);
  expect(h.points.length).toBeGreaterThanOrEqual(SLOTS - 1);
  expect(h.points[0].t).toBeLessThan(NOW - 22 * 3600e3);
  expect(h.high.v).toBe(91.5);
  expect(h.low.v).toBe(12.5);
  expect(h.last.v).toBe(50);
});

test('the chart line breaks where readings are missing', () => {
  const step = 1000;
  const pts = [0, 1, 2, 8, 9].map((i) => ({ t: i * step, v: 1 }));
  expect(splitAtGaps(pts, 0, SLOTS * step).map((p) => p.length)).toEqual([3, 2]);
});

test('history screen shows the real highest value', async () => {
  await render(<HistoryInsightsScreen onBack={() => {}} />);
  await settle();
  expect(screen.getAllByText(/2\.16 m/).length).toBe(3);
});

test('contacts come only from the database', async () => {
  await render(<ContactsScreen operatorUser={user} />);
  await settle();
  expect(screen.getByText('Duty Engineer')).toBeTruthy();
  expect(screen.getAllByText('1 contact')).toHaveLength(2); // header and badge
});

test('a public alert that the server refuses is not reported as sent, and no SMS goes out', async () => {
  mockDb.error = 'permission denied';
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<AlertsSMSScreen operatorUser={user} />);
  await settle();
  const hold = screen.getByText('SEND PRE WARNING');
  await fireEvent(hold, 'pressIn');
  await settle(2500);
  expect(alert).toHaveBeenCalledWith('Alert NOT Sent', 'permission denied');
  expect(mockDb.writes).toEqual([]);
  alert.mockRestore();
});

test('a danger alert warns about the mismatch and does not send the pre-warning SMS', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<AlertsSMSScreen operatorUser={user} />);
  await settle();
  await fireEvent.press(screen.getByText('Danger'));
  expect(screen.getByText(/does NOT match/)).toBeTruthy();
  await fireEvent(screen.getByText('SEND DANGER'), 'pressIn');
  await settle(2500);
  expect(mockDb.writes.map((w) => w[0])).toEqual(expect.arrayContaining(['alerts']));
  expect(mockDb.writes.map((w) => w[0])).not.toContain('commands');
  alert.mockRestore();
});

test('a report that could not be changed stays pending', async () => {
  mockDb.denied = true;
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await render(<FloodReportsScreen operatorUser={user} />);
  await settle();
  await fireEvent.press(screen.getByText('✓ Verify'));
  const buttons = alert.mock.calls[0][2];
  await act(async () => { await buttons[1].onPress(); });
  expect(alert.mock.calls[1][0]).toBe('Not Saved');
  expect(screen.getByText('✓ Verify')).toBeTruthy();
  alert.mockRestore();
});

test('settings shows the real node status', async () => {
  mockDb.tables.readings[0].created_at = iso(60);
  await render(<SettingsScreen operatorUser={user} />);
  await settle();
  expect(screen.getByText(/Offline since/)).toBeTruthy();
});

test('activity screen lists messages and, for an administrator, the audit log', async () => {
  await render(<ActivityScreen operatorUser={user} onBack={() => {}} />);
  await settle();
  expect(screen.getByText('Is the bridge open?')).toBeTruthy();
  await fireEvent.press(screen.getByText('Audit log'));
  await settle();
  expect(screen.getByText('Command sent')).toBeTruthy();
});
