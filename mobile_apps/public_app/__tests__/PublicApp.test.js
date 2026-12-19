// The public app must never say "safe" without live data, must work in three languages,
// and must not claim that something was sent when it was not.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import PublicApp from '../App';
import ChatScreen, { answer, topicOf } from '../src/ChatScreen';
import CommunityChatScreen from '../src/CommunityChatScreen';
import NotificationsScreen from '../src/NotificationsScreen';
import { showStageNotification } from '../src/notificationService';
import { stageOf } from '../src/useDamStatus';
import { translations } from '../src/i18n';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  setNotificationChannelAsync: jest.fn(async () => {}),
  AndroidImportance: { MAX: 5 }
}));
jest.mock('expo-device', () => ({ isDevice: false }));
jest.mock('expo-location', () => ({}));
jest.mock('expo-image-picker', () => ({}));
jest.mock('../src/updateService', () => ({ APP_VERSION: '2.0.0', checkAppVersion: async () => null }));
jest.mock('../src/weatherService', () => ({ fetchPuttalamWeather: async () => null }));
jest.mock('../src/brand/AnimatedSplash', () => {
  const { useEffect } = require('react');
  return function Splash({ onFinish }) { useEffect(() => { onFinish(); }, []); return null; };
});

const mockDb = { tables: {}, error: null };
jest.mock('../src/supabaseClient', () => {
  const query = (table) => {
    const s = { order: null, limit: 1000, filters: [], insert: null };
    const q = {
      select: () => q,
      eq: (k, v) => { s.filters.push((r) => r[k] === v); return q; },
      neq: (k, v) => { s.filters.push((r) => r[k] !== v); return q; },
      gte: (k, v) => { s.filters.push((r) => r[k] >= v); return q; },
      lt: (k, v) => { s.filters.push((r) => r[k] < v); return q; },
      order: (k, o) => { s.order = [k, o.ascending]; return q; },
      limit: (n) => { s.limit = n; return q; },
      insert: (rows) => { s.insert = rows; return q; },
      then: (ok, bad) => {
        if (mockDb.error) return Promise.resolve({ data: null, error: { message: mockDb.error } }).then(ok, bad);
        if (s.insert) {
          const saved = s.insert.map((r, i) => ({ ...r, id: 900 + i, created_at: new Date().toISOString() }));
          mockDb.tables[table] = [...(mockDb.tables[table] || []), ...saved];
          return Promise.resolve({ data: saved, error: null }).then(ok, bad);
        }
        let rows = (mockDb.tables[table] || []).filter((r) => s.filters.every((f) => f(r)));
        if (s.order) rows = rows.slice().sort((a, b) => (s.order[1] ? 1 : -1) * (a[s.order[0]] > b[s.order[0]] ? 1 : -1));
        return Promise.resolve({ data: rows.slice(0, s.limit), error: null }).then(ok, bad);
      }
    };
    return q;
  };
  const channel = { on: () => channel, subscribe: () => channel };
  return { SUPABASE_CONFIG: { URL: 'http://localhost', PUBLISHABLE_KEY: 'x' }, supabase: { from: query, channel: () => channel, removeChannel: () => {} } };
});

const NOW = new Date('2026-12-19T06:00:00Z').getTime();
const iso = (secAgo) => new Date(NOW - secAgo * 1000).toISOString();
const reading = (level_pct, alert_state, secAgo = 2, gate_percent = 0) => ({ level_pct, alert_state, gate_percent, temperature: 29, humidity: 80, created_at: iso(secAgo) });
const settle = (ms = 0) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
const en = translations.en;

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW });
  mockDb.tables = {};
  mockDb.error = null;
  Notifications.scheduleNotificationAsync.mockClear();
  await AsyncStorage.clear();
  await AsyncStorage.setItem('sdas_language', 'en');
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => jest.useRealTimers());

const open = async () => { await render(<PublicApp />); await settle(500); };

test('a live normal reading shows the stage, level and gate', async () => {
  mockDb.tables.readings = [reading(40, 0)];
  await open();
  expect(screen.getByText(en.stageSub.NORMAL)).toBeTruthy();
  expect(screen.getByText('1.20 m')).toBeTruthy();
  expect(screen.getByText(en.gateClosed)).toBeTruthy();
});

test('when the dam goes silent the app stops saying that there is no danger', async () => {
  mockDb.tables.readings = [reading(40, 0)];
  await open();
  await settle(40000);
  expect(screen.queryByText(en.stageSub.NORMAL)).toBeNull();
  expect(screen.getByText(en.damSilent)).toBeTruthy();
  expect(screen.getByText(en.notLive)).toBeTruthy();
});

test('a server error with a saved reading shows it as last known', async () => {
  await AsyncStorage.setItem('sdas_last_reading', JSON.stringify(reading(72, 1, 7200)));
  mockDb.error = 'server error';
  await open();
  expect(screen.getByText(en.noInternet)).toBeTruthy();
  expect(screen.getByText(/Last known: 72% \(Pre-warning\), 2 h ago/)).toBeTruthy();
});

test('a server error on the first start does not stay on "Connecting"', async () => {
  mockDb.error = 'server error';
  await open();
  expect(screen.queryByText(en.connectingSub)).toBeNull();
  expect(screen.getByText(en.noReading)).toBeTruthy();
});

test('live DANGER opens the full-screen alarm in the chosen language', async () => {
  await AsyncStorage.setItem('sdas_language', 'ta');
  mockDb.tables.readings = [reading(90, 3, 2, 50)];
  await open();
  const ta = translations.ta;
  expect(screen.getByText(ta.dangerSub(90, 50))).toBeTruthy();
  expect(screen.getByText(ta.steps.DANGER[0])).toBeTruthy();
  await fireEvent.press(screen.getByText(ta.iAmSafe));
  await settle();
  expect(screen.queryByText(ta.dangerSub(90, 50))).toBeNull();
});

test('an old DANGER reading does not start the alarm', async () => {
  mockDb.tables.readings = [reading(90, 3, 600, 50)];
  await open();
  expect(screen.queryByText(en.iAmSafe)).toBeNull();
  expect(screen.getByText(en.damSilent)).toBeTruthy();
});

test('the first start asks for the language and remembers it', async () => {
  await AsyncStorage.clear();
  await open();
  await fireEvent.press(screen.getByText('සිංහල'));
  await fireEvent.press(screen.getByText(translations.si.start));
  await settle(500);
  expect(screen.getAllByText(translations.si.home).length).toBeGreaterThan(0);
  expect(await AsyncStorage.getItem('sdas_language')).toBe('si');
});

test('the stage is never lower than the level means', () => {
  expect(stageOf({ level_pct: 82, alert_state: 0 })).toBe('CLEAR_AREA');
  expect(stageOf({ level_pct: 50, alert_state: 3 })).toBe('DANGER');
  expect(stageOf({ level_pct: 10, alert_state: 4 })).toBe('SENSOR_FAULT');
  expect(stageOf(null)).toBeNull();
});

test('the assistant gives no safety answer without live data', async () => {
  const dam = { isLive: false, stage: 'NORMAL', level: 40, levelM: 1.2, gate: 0 };
  ['water', 'gate', 'safe'].forEach((topic) => expect(answer(topic, en, dam, null)).toBe(en.ansOffline));
  expect(answer('safe', en, { ...dam, isLive: true, stage: 'SENSOR_FAULT' }, null)).toBe(en.stageSub.SENSOR_FAULT);
  expect(topicOf('is it safe near the water')).toBe('safe');
  ['si', 'ta'].forEach((l) => Object.entries(translations[l].ask).forEach(([topic, q]) => expect(topicOf(q)).toBe(topic)));
  await render(<ChatScreen t={en} dam={dam} weather={null} onBack={() => {}} />);
  await fireEvent.press(screen.getByText(en.ask.safe));
  expect(screen.getByText(en.ansOffline)).toBeTruthy();
});

test('a community message that was refused is marked as not sent, then sent once', async () => {
  await render(<CommunityChatScreen t={en} />);
  await settle();
  mockDb.error = 'refused';
  await fireEvent.changeText(screen.getByPlaceholderText(en.typeMessage), 'Road is wet');
  await fireEvent.press(screen.getByText('➤'));
  await settle();
  expect(screen.getByText(en.notSent)).toBeTruthy();
  mockDb.error = null;
  await fireEvent.press(screen.getByText(en.notSent));
  await settle();
  expect(screen.queryByText(en.notSent)).toBeNull();
  expect(screen.getAllByText('Road is wet')).toHaveLength(1);
});

test('the chat loads the newest messages, not the oldest', async () => {
  mockDb.tables.community_messages = Array.from({ length: 60 }, (_, i) => ({ id: i, message: `m${i}`, sender_role: 'CITIZEN', created_at: iso(6000 - i * 60) }));
  await render(<CommunityChatScreen t={en} />);
  await settle();
  expect(screen.getByText('m59')).toBeTruthy();
  expect(screen.queryByText('m5')).toBeNull();
});

test('the alerts screen shows the all clear, and nothing invented when empty', async () => {
  await render(<NotificationsScreen t={en} onBack={() => {}} />);
  await settle();
  expect(screen.getByText(en.noAlerts)).toBeTruthy();
  await screen.unmount();
  mockDb.tables.alerts = [{ id: 1, stage: 'NORMAL', message: 'Level normal', created_at: iso(60) }];
  await render(<NotificationsScreen t={en} onBack={() => {}} />);
  await settle();
  expect(screen.getByText(en.alertTitle.NORMAL)).toBeTruthy();
});

test('phone notifications include the all clear and use the chosen language', async () => {
  await showStageNotification({ id: 5, stage: 'NORMAL', message: 'Level normal' }, translations.si);
  const { content } = Notifications.scheduleNotificationAsync.mock.calls[0][0];
  expect(content.title).toContain(translations.si.alertTitle.NORMAL);
  expect(content.body).toContain(translations.si.stageSub.NORMAL);
});
