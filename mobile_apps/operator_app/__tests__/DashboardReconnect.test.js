// Simulated bench test for the "stale readings after the ESP32 reconnects" fix
// (.planning/debug/operator-app-shows-stale.md).
//
// Renders the real DashboardScreen against a fake Supabase and a fake clock, then plays out:
// ESP32 live -> ESP32 drops off the network -> ESP32 comes back. The realtime channel is kept
// silent the whole time (the original failure: the websocket went quiet), so the screen can only
// recover through the 5 s poll or a channel re-join. No pull-to-refresh is ever done.
import React from 'react';
import { render, screen, act } from '@testing-library/react-native';
import DashboardScreen from '../src/components/DashboardScreen';

// ---- fake Supabase -------------------------------------------------------------------------
const db = { latest: null, readQueries: 0 };
const rt = { onInsert: null, onStatus: null, removed: false };

jest.mock('../src/supabaseClient', () => {
  const query = (table) => {
    let cols = '*';
    const q = {
      select(c) { cols = c; return q; },
      order() { return q; },
      limit() { return q; },
      gte() { return q; },
      eq() { return q; },
      then(resolve, reject) {
        let result = { data: [], error: null };
        if (table === 'readings' && cols === '*') {
          db.readQueries += 1;
          result = { data: db.latest ? [db.latest] : [], error: null };
        }
        return Promise.resolve(result).then(resolve, reject);
      }
    };
    return q;
  };
  const channel = {
    on(_event, _filter, cb) { rt.onInsert = cb; return channel; },
    subscribe(cb) { rt.onStatus = cb; return channel; }
  };
  return {
    supabase: {
      from: (table) => query(table),
      channel: () => channel,
      removeChannel: () => { rt.removed = true; }
    }
  };
});

// The trend chart runs its own queries and is not part of this fix.
jest.mock('../src/LevelChart', () => () => null);
jest.mock('../src/commandService', () => ({ sendGateCommand: jest.fn() }));

// ---- helpers -------------------------------------------------------------------------------
const T0 = new Date('2026-12-13T08:00:00Z').getTime();

function row(createdMs, levelPct = 42) {
  return {
    created_at: new Date(createdMs).toISOString(),
    level_pct: levelPct,
    distance_1: 120,
    distance_2: 121,
    sensors_agreed: true,
    gate_percent: 0,
    alert_state: 0,
    control_mode: 0,
    temperature: 29.5,
    humidity: 71
  };
}

// The ESP32 posts a reading "now" (it lands in the table; realtime stays silent).
function espPosts(levelPct) {
  db.latest = row(Date.now(), levelPct);
}

// Advance the fake clock and let the async fetches settle.
async function wait(ms) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

const isLive = () => screen.queryByText(/Live Sync/) !== null && screen.queryByText(/Node Offline/) === null;
const isOffline = () => screen.queryByText(/Offline \(Last:/) !== null && screen.queryByText(/Node Offline/) !== null;

beforeEach(() => {
  jest.useFakeTimers({ now: T0 });
  db.latest = null;
  db.readQueries = 0;
  rt.onInsert = null;
  rt.onStatus = null;
  rt.removed = false;
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

// ---- the bench test --------------------------------------------------------------------------
test('ESP32 drops off, then reconnects: live reading comes back without a refresh', async () => {
  // 1. ESP32 online: the dashboard opens and shows "Live Sync".
  espPosts(42);
  await render(<DashboardScreen operatorUser={{ email: 'op@test' }} />);
  await wait(0);
  expect(isLive()).toBe(true);

  // 2. ESP32 goes offline (no new rows). After the 30 s freshness window the badge must switch
  //    to "Node Offline" by the next 5 s tick, even though nothing new arrives.
  await wait(30000);
  expect(isLive()).toBe(true); // exactly 30 s old: still counts as live
  await wait(5000);
  expect(isOffline()).toBe(true);

  // Stays offline while the ESP32 is away.
  await wait(60000);
  expect(isOffline()).toBe(true);

  // 3. ESP32 reconnects and posts a new reading. Realtime stays silent; the poll must pick it up
  //    within one interval (5 s) and clear the offline banner.
  espPosts(55);
  await wait(5000);
  expect(isLive()).toBe(true);
  expect(screen.queryByText(/Offline \(Last:/)).toBeNull();

  // And it keeps following new readings.
  await wait(3000);
  espPosts(57);
  await wait(5000);
  expect(isLive()).toBe(true);
});

test('realtime channel re-joining fetches the missed reading straight away', async () => {
  espPosts(40);
  await render(<DashboardScreen operatorUser={{ email: 'op@test' }} />);
  await wait(0);
  await wait(40000); // ESP32 away
  expect(isOffline()).toBe(true);

  // ESP32 posts while the channel is down; the channel then re-joins between polls.
  await wait(1000);
  espPosts(50);
  const before = db.readQueries;
  await act(async () => {
    rt.onStatus('SUBSCRIBED');
  });
  await wait(0);
  expect(db.readQueries).toBe(before + 1);
  expect(isLive()).toBe(true);
});

test('realtime INSERT updates the screen, and a late older row does not roll it back', async () => {
  espPosts(40);
  await render(<DashboardScreen operatorUser={{ email: 'op@test' }} />);
  await wait(0);

  await wait(2000);
  const fresh = row(Date.now(), 61);
  await act(async () => { rt.onInsert({ new: fresh }); });
  const freshTime = new Date(fresh.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  expect(screen.queryByText(`Live Sync: ${freshTime}`)).not.toBeNull();

  // An older row (e.g. the poll's response that was already in flight) must be ignored.
  await act(async () => { rt.onInsert({ new: row(T0, 40) }); });
  expect(screen.queryByText(`Live Sync: ${freshTime}`)).not.toBeNull();
});

test('leaving the screen stops the poll and closes the channel', async () => {
  espPosts(40);
  const view = await render(<DashboardScreen operatorUser={{ email: 'op@test' }} />);
  await wait(0);
  await view.unmount();
  const before = db.readQueries;
  await act(async () => { await jest.advanceTimersByTimeAsync(20000); });
  expect(db.readQueries).toBe(before);
  expect(rt.removed).toBe(true);
});
