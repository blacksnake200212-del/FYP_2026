// The latest row of public.readings, kept current for any screen that needs it.
//
// Realtime alone is not enough: if the websocket goes quiet, the screen never sees the rows the
// ESP32 posts after it reconnects. So the latest row is also fetched every 5 seconds and whenever
// the channel (re)joins.
import { useEffect, useRef, useState } from 'react';
import { supabase } from './supabaseClient';

const POLL_MS = 5000;
export const LIVE_WINDOW_MS = 30000;
const FETCH_STUCK_MS = 15000; // a request from before the network dropped may never answer

// True when `row` is the row already on screen, or an older one arriving late.
function isNotNewer(row, current) {
  if (!current || !current.created_at || !row.created_at) return false;
  const a = new Date(row.created_at).getTime();
  const b = new Date(current.created_at).getTime();
  return !Number.isNaN(a) && !Number.isNaN(b) && a <= b;
}

export default function useLiveReading(channelName) {
  const [row, setRow] = useState(null);
  // Re-render on a clock too, so "Live" turns into "Offline" even when nothing arrives.
  const [, tick] = useState(0);
  const startedAt = useRef(0);

  const apply = (next) => {
    if (next) setRow((current) => (isNotNewer(next, current) ? current : next));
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
      if (data && data.length > 0) apply(data[0]);
    } catch (err) {
      console.warn('Latest reading:', err.message);
    } finally {
      if (startedAt.current === mine) startedAt.current = 0;
    }
  };

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      tick((t) => t + 1);
      refresh();
    }, POLL_MS);
    const channel = supabase
      .channel(channelName)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'readings' }, (payload) => apply(payload && payload.new))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') refresh(); // rows may have been added while the channel was down
      });
    return () => {
      clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, []);

  const ageMs = row && row.created_at ? Date.now() - new Date(row.created_at).getTime() : Infinity;
  return { row, isLive: ageMs <= LIVE_WINDOW_MS, ageMs, refresh };
}
