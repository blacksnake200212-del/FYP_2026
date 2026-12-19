// Gate commands against a fake Supabase: the screen must only report what the dam node confirmed.
import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import GateControlScreen from '../src/components/GateControlScreen';
import { watchCommandStatus } from '../src/commandService';

const mockDb = { reading: null, command: null, inserts: [], insertError: null };

jest.mock('../src/supabaseClient', () => {
  const query = (table) => {
    let inserted = null;
    const q = {
      insert(rows) { inserted = rows; return q; },
      then(resolve, reject) {
        let result = { data: [], error: null };
        if (inserted) {
          if (table === 'commands' && mockDb.insertError) result = { data: null, error: { message: mockDb.insertError } };
          else {
            mockDb.inserts.push({ table, row: inserted[0] });
            if (table === 'commands') mockDb.command = { id: 'cmd-1', created_at: new Date().toISOString(), ...inserted[0] };
            result = { data: [{ id: 'cmd-1', status: 'PENDING' }], error: null };
          }
        } else if (table === 'readings') result.data = mockDb.reading ? [mockDb.reading] : [];
        else if (table === 'commands') result.data = mockDb.command ? [mockDb.command] : [];
        return Promise.resolve(result).then(resolve, reject);
      }
    };
    ['select', 'order', 'limit', 'eq'].forEach((m) => { q[m] = () => q; });
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { supabase: { from: query, channel: () => channel, removeChannel: () => {} } };
});

const reading = (over) => ({
  created_at: new Date().toISOString(), level_pct: 72, gate_percent: 0, control_mode: 0, alert_state: 1, ...over
});
const wait = (ms) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const commands = () => mockDb.inserts.filter((i) => i.table === 'commands').map((i) => i.row.type);

// Press the button, then choose the option with this text in the confirmation
async function pressAndConfirm(label, option) {
  const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fireEvent.press(screen.getByText(label));
  const [, body, buttons] = spy.mock.calls[spy.mock.calls.length - 1];
  spy.mockRestore();
  await act(async () => { const b = buttons.find((x) => x.text === option); if (b.onPress) b.onPress(); });
  await wait(0);
  return body;
}

beforeEach(() => {
  jest.useFakeTimers({ now: new Date('2026-12-19T06:00:00Z').getTime() });
  Object.assign(mockDb, { reading: reading(), command: null, inserts: [], insertError: null });
});
afterEach(() => { jest.useRealTimers(); });

async function open() {
  await render(<GateControlScreen operatorUser={{ id: null, email: 'op@example.test' }} />);
  await wait(0);
}

test('the gate position does not change until the node reports it', async () => {
  await open();
  expect(screen.getByText('Closed')).toBeTruthy();
  const body = await pressAndConfirm('Open 20%', 'Open gate to 20%');
  expect(body).toMatch(/72\.0%/);
  expect(commands()).toEqual(['OPEN_20']);
  expect(screen.getByText('Closed')).toBeTruthy();
  expect(screen.queryByText('Open 20%')).toBeTruthy(); // the button, not the status

  mockDb.command = { ...mockDb.command, status: 'EXECUTED' };
  mockDb.reading = reading({ gate_percent: 20, control_mode: 1, created_at: new Date(Date.now() + 1000).toISOString() });
  await wait(2600);
  expect(screen.getByText('The dam node confirmed this command.')).toBeTruthy();
  expect(screen.getAllByText('Open 20%')).toHaveLength(2); // status and button
});

test('cancelling sends nothing; emergency stop is sent at once', async () => {
  await open();
  await pressAndConfirm('Open 50%', 'Cancel');
  expect(commands()).toEqual([]);
  await fireEvent.press(screen.getByText('EMERGENCY STOP'));
  await wait(0);
  expect(commands()).toEqual(['ESTOP']);
});

test('a silent node gives "not confirmed", and says the command may still run', async () => {
  await open();
  await pressAndConfirm('Close', 'Close gate');
  await wait(31000);
  expect(screen.getByText(/Not confirmed yet.*will still run if the node reconnects before/)).toBeTruthy();
});

test('a refused insert is shown as not sent', async () => {
  mockDb.insertError = 'permission denied';
  await open();
  await pressAndConfirm('Close', 'Close gate');
  expect(screen.getByText('Not sent: permission denied')).toBeTruthy();
});

test('emergency stop mode is not shown as Manual', async () => {
  mockDb.reading = reading({ control_mode: 2 });
  await open();
  expect(screen.getByText('Emergency stop')).toBeTruthy();
});

test('the screen recovers by itself after the node comes back', async () => {
  mockDb.reading = reading({ created_at: new Date(Date.now() - 600000).toISOString() });
  await open();
  expect(screen.getByText(/Offline, last/)).toBeTruthy();
  mockDb.reading = reading({ level_pct: 64 });
  await wait(5000);
  expect(screen.getByText('Live')).toBeTruthy();
  expect(screen.getByText('Water level 64.0%')).toBeTruthy();
});

test('an expired command is reported as not run', async () => {
  const seen = [];
  mockDb.command = { id: 'x', status: 'PENDING', expires_at: new Date(Date.now() + 1000).toISOString() };
  const stop = watchCommandStatus('x', (s) => seen.push(s.status));
  await wait(2600);
  stop();
  expect(seen).toEqual(['PENDING', 'EXPIRED']);
});
