// SDAS 24-hour water level chart (same file in both apps).
// Reads the last 24 h of readings from Supabase, draws the level line with the
// 60 / 80 / 85 % stage lines, and refreshes every minute. Uses react-native-svg only.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Defs, G, Line, LinearGradient, Path, Rect, Stop, Text as SvgText, Circle } from 'react-native-svg';
import { supabase } from './supabaseClient';

const STAGES = [
  { pct: 60, color: '#EAB308', label: 'Pre-warning 60%' },
  { pct: 80, color: '#F97316', label: 'Clear area 80%' },
  { pct: 85, color: '#EF4444', label: 'Danger 85%' }
];
const RANGES = [6, 24];

const PALETTE = {
  light: { card: '#FFFFFF', border: '#E2E8F0', title: '#0F172A', sub: '#64748B', grid: '#E2E8F0', line: '#0284C7', fill: '#38BDF8', chipBg: '#F1F5F9', chipOn: '#0284C7' },
  dark: { card: '#1E293B', border: '#334155', title: '#F1F5F9', sub: '#94A3B8', grid: '#334155', line: '#38BDF8', fill: '#0EA5E9', chipBg: '#0F172A', chipOn: '#0EA5E9' }
};

// Keep at most `max` points (average per bucket) so the chart stays fast with 1 reading per few seconds.
function downsample(points, max) {
  if (points.length <= max) return points;
  const size = points.length / max;
  const out = [];
  for (let i = 0; i < max; i += 1) {
    const chunk = points.slice(Math.floor(i * size), Math.floor((i + 1) * size));
    if (!chunk.length) continue;
    out.push({ t: chunk[chunk.length - 1].t, v: chunk.reduce((s, p) => s + p.v, 0) / chunk.length });
  }
  return out;
}

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export default function LevelChart({ theme = 'light', height = 190 }) {
  const p = PALETTE[theme] || PALETTE.light;
  const [hours, setHours] = useState(24);
  const [points, setPoints] = useState(null); // null = loading
  const [error, setError] = useState(false);
  const [width, setWidth] = useState(0);

  const load = async () => {
    try {
      const since = new Date(Date.now() - hours * 3600 * 1000).toISOString();
      const { data, error: err } = await supabase
        .from('readings')
        .select('level_pct, created_at')
        .gte('created_at', since)
        .order('created_at', { ascending: true })
        .limit(5000);
      if (err) throw err;
      setPoints((data || []).map((r) => ({ t: new Date(r.created_at).getTime(), v: Number(r.level_pct) })).filter((x) => Number.isFinite(x.v)));
      setError(false);
    } catch (e) {
      setError(true);
      setPoints((prev) => prev || []);
    }
  };

  useEffect(() => {
    setPoints(null);
    load();
    const id = setInterval(load, 60 * 1000);
    return () => clearInterval(id);
  }, [hours]);

  const pad = { l: 34, r: 10, t: 10, b: 22 };
  const plotW = Math.max(0, width - pad.l - pad.r);
  const plotH = height - pad.t - pad.b;
  const now = Date.now();
  const t0 = now - hours * 3600 * 1000;
  const x = (t) => pad.l + ((t - t0) / (now - t0)) * plotW;
  const y = (v) => pad.t + (1 - Math.max(0, Math.min(100, v)) / 100) * plotH;

  const series = useMemo(() => downsample(points || [], 160), [points]);
  const stats = useMemo(() => {
    if (!series.length) return null;
    const vals = (points || []).map((q) => q.v);
    return { min: Math.min(...vals), max: Math.max(...vals), last: points[points.length - 1] };
  }, [points, series]);

  let linePath = '';
  let areaPath = '';
  if (series.length && plotW > 0) {
    linePath = series.map((q, i) => `${i ? 'L' : 'M'}${x(q.t).toFixed(1)} ${y(q.v).toFixed(1)}`).join(' ');
    areaPath = `${linePath} L${x(series[series.length - 1].t).toFixed(1)} ${y(0)} L${x(series[0].t).toFixed(1)} ${y(0)} Z`;
  }

  return (
    <View style={[styles.card, { backgroundColor: p.card, borderColor: p.border }]}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: p.title }]}>Water level history</Text>
          <Text style={[styles.sub, { color: p.sub }]}>
            {stats
              ? `Now ${stats.last.v.toFixed(1)}%  •  low ${stats.min.toFixed(0)}%  •  high ${stats.max.toFixed(0)}%`
              : `Last ${hours} hours`}
          </Text>
        </View>
        <View style={styles.chips}>
          {RANGES.map((h) => (
            <TouchableOpacity
              key={h}
              onPress={() => setHours(h)}
              style={[styles.chip, { backgroundColor: hours === h ? p.chipOn : p.chipBg }]}
            >
              <Text style={[styles.chipText, { color: hours === h ? '#FFFFFF' : p.sub }]}>{h} h</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={{ height }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id="lvlFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={p.fill} stopOpacity="0.35" />
                <Stop offset="1" stopColor={p.fill} stopOpacity="0.02" />
              </LinearGradient>
            </Defs>

            {/* grid: 0 / 50 / 100 % */}
            {[0, 50, 100].map((v) => (
              <G key={v}>
                <Line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke={p.grid} strokeWidth={1} />
                <SvgText x={pad.l - 6} y={y(v) + 4} fontSize="10" fill={p.sub} textAnchor="end">{`${v}%`}</SvgText>
              </G>
            ))}

            {/* stage lines */}
            {STAGES.map((s) => (
              <G key={s.pct}>
                <Line x1={pad.l} x2={width - pad.r} y1={y(s.pct)} y2={y(s.pct)} stroke={s.color} strokeWidth={1.2} strokeDasharray="5 4" />
              </G>
            ))}
            <Rect x={pad.l} y={y(100)} width={plotW} height={y(85) - y(100)} fill="#EF4444" opacity={0.06} />

            {areaPath ? <Path d={areaPath} fill="url(#lvlFill)" /> : null}
            {linePath ? <Path d={linePath} stroke={p.line} strokeWidth={2.2} fill="none" strokeLinejoin="round" /> : null}
            {series.length > 0 && (
              <Circle cx={x(series[series.length - 1].t)} cy={y(series[series.length - 1].v)} r={4} fill={p.line} stroke={p.card} strokeWidth={2} />
            )}

            {/* time axis */}
            {[0, 0.5, 1].map((f) => (
              <SvgText
                key={f}
                x={pad.l + f * plotW}
                y={height - 6}
                fontSize="10"
                fill={p.sub}
                textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}
              >
                {f === 1 ? 'now' : hhmm(t0 + f * (now - t0))}
              </SvgText>
            ))}
          </Svg>
        )}

        {points === null && (
          <View style={styles.overlay}><ActivityIndicator color={p.line} /></View>
        )}
        {points !== null && points.length === 0 && (
          <View style={styles.overlay}>
            <Text style={[styles.empty, { color: p.sub }]}>
              {error ? 'Could not load history (no internet?)' : `No readings in the last ${hours} hours`}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.legend}>
        {STAGES.map((s) => (
          <View key={s.pct} style={styles.legendItem}>
            <View style={[styles.legendDash, { backgroundColor: s.color }]} />
            <Text style={[styles.legendText, { color: p.sub }]}>{s.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 15, fontWeight: '800' },
  sub: { fontSize: 12, marginTop: 2 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  chipText: { fontSize: 12, fontWeight: '700' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  empty: { fontSize: 13, fontWeight: '600' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center' },
  legendDash: { width: 14, height: 3, borderRadius: 2, marginRight: 5 },
  legendText: { fontSize: 11 }
});
