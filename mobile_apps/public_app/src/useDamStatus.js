// The latest dam reading for the public app, and whether it is really live.
//
// - Realtime brings new rows at once; the latest row is also fetched every 10 seconds and whenever
//   the channel (re)joins, because a quiet websocket would otherwise leave an old value on screen.
// - The last reading is saved on the phone and shown (marked as not live) when there is no internet.
// - "Live" depends only on the age of the reading, checked on a clock.
import { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from './supabaseClient';

const LAST_READING_KEY = 'sdas_last_reading';
const POLL_MS = 10000;
const TICK_MS = 5000;
const LIVE_WINDOW_MS = 30000;
const FETCH_STUCK_MS = 15000;
export const FULL_HEIGHT_M = 3.0;

const STAGES = ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'SENSOR_FAULT'];

// The stage sent by the dam, never lower than the stage the level itself means.
export function stageOf(row) {
  if (!row) return null;
  const sent = Number(row.alert_state) || 0;
  if (sent === 4) return 'SENSOR_FAULT';
  const pct = Number(row.level_pct) || 0;
  const byLevel = pct >= 85 ? 3 : pct >= 80 ? 2 : pct >= 60 ? 1 : 0;
  return STAGES[Math.max(sent, byLevel)] || 'SENSOR_FAULT';
}

const timeOf = (row) => (row && row.created_at ? new Date(row.created_at).getTime() : NaN);

export default function useDamStatus() {
  const [row, setRow] = useState(null);
  const [failed, setFailed] = useState(false); // the last request did not get an answer
  const [answered, setAnswered] = useState(false); // the first request has finished
  const [, tick] = useState(0);
  const startedAt = useRef(0);

  // Keep the newest row: a late answer must not replace a newer reading.
  const apply = (next) => {
    if (next) setRow((current) => (timeOf(next) <= timeOf(current) ? current : next));
  };

  const refresh = async () => {
    if (startedAt.current && Date.now() - startedAt.current < FETCH_STUCK_MS) return;
    const mine = Date.now();
    startedAt.current = mine;
    try {
      const { data, error } = await supabase
        .from('readings')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      setFailed(false);
      if (data && data[0]) apply(data[0]);
    } catch (err) {
      setFailed(true);
      console.warn('Latest reading:', err.message);
    } finally {
      if (startedAt.current === mine) startedAt.current = 0;
      setAnswered(true);
    }
  };

  useEffect(() => {
    AsyncStorage.getItem(LAST_READING_KEY).then((raw) => apply(raw && JSON.parse(raw))).catch(() => {});
    refresh();
    const poll = setInterval(refresh, POLL_MS);
    const clock = setInterval(() => tick((n) => n + 1), TICK_MS);
    const channel = supabase
      .channel('sdas_public_telemetry_feed')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'readings' }, (payload) => {
        setFailed(false);
        apply(payload && payload.new);
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refresh();
      });
    return () => {
      clearInterval(poll);
      clearInterval(clock);
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    if (row) AsyncStorage.setItem(LAST_READING_KEY, JSON.stringify(row)).catch(() => {});
  }, [row]);

  const ageMs = row ? Date.now() - timeOf(row) : Infinity;
  const level = row ? Number(row.level_pct) || 0 : 0;
  // The database stores 0 / 0 when the DHT22 has no reading: treat that as missing.
  const hasDht = Boolean(row) && Boolean(Number(row.temperature) || Number(row.humidity));
  const isLive = ageMs <= LIVE_WINDOW_MS;

  return {
    loading: !row && !answered,
    hasReading: Boolean(row),
    failed,
    isLive,
    ageMs,
    readAt: row ? new Date(row.created_at) : null,
    stage: stageOf(row),
    level,
    levelM: (level / 100) * FULL_HEIGHT_M,
    gate: row ? Number(row.gate_percent) || 0 : 0,
    damTemp: hasDht && isLive ? Number(row.temperature) : null,
    damHumidity: hasDht && isLive ? Number(row.humidity) : null,
    refresh
  };
}
