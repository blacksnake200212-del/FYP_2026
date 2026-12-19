// Water level history for a time range (same file in both apps).
//
// The database returns at most 1000 rows per request and the dam sends one reading every few
// seconds, so a plain query covers under 2 hours. Instead the range is read as 48 equal slots,
// taking the last good reading of each. The highest and lowest are asked for directly, so they are
// exact for the whole range. Finished slots never change and are cached.
import { supabase } from './supabaseClient';

export const SLOTS = 48;
const WORKERS = 6;
const SENSOR_FAULT = 4; // alert_state 4: the level in that row is not a real measurement
const cache = new Map();

const good = () => supabase.from('readings').select('created_at, level_pct').neq('alert_state', SENSOR_FAULT);
const toPoint = (r) => ({ t: new Date(r.created_at).getTime(), v: Number(r.level_pct) });

export async function loadLevelHistory(hours, now = Date.now()) {
  const size = (hours * 3600 * 1000) / SLOTS;
  const to = Math.ceil(now / size) * size;
  const from = to - SLOTS * size;
  const starts = Array.from({ length: SLOTS }, (_, i) => from + i * size);
  const found = new Map();
  const queue = starts.slice();

  const worker = async () => {
    while (queue.length) {
      const s = queue.shift();
      const key = `${size}:${s}`;
      if (cache.has(key)) {
        found.set(s, cache.get(key));
        continue;
      }
      const { data, error } = await good()
        .gte('created_at', new Date(s).toISOString())
        .lt('created_at', new Date(s + size).toISOString())
        .order('created_at', { ascending: false })
        .limit(1);
      if (error) throw error;
      const point = data && data[0] ? toPoint(data[0]) : null;
      if (s + size < now - 60000) cache.set(key, point);
      found.set(s, point);
    }
  };
  const edge = async (ascending) => {
    const { data, error } = await good()
      .gte('created_at', new Date(from).toISOString())
      .order('level_pct', { ascending })
      .limit(1);
    if (error) throw error;
    return data && data[0] ? toPoint(data[0]) : null;
  };

  const [high, low] = await Promise.all([edge(false), edge(true), ...Array.from({ length: WORKERS }, worker)]);
  const points = starts.map((s) => found.get(s)).filter((p) => p && Number.isFinite(p.v));
  return { points, from, to, high, low, last: points[points.length - 1] || null };
}

// Splits the points where readings are missing, so the chart shows a gap instead of a made-up line.
export function splitAtGaps(points, from, to) {
  const limit = ((to - from) / SLOTS) * 2.1;
  const parts = [];
  points.forEach((p, i) => {
    if (i === 0 || p.t - points[i - 1].t > limit) parts.push([]);
    parts[parts.length - 1].push(p);
  });
  return parts;
}
