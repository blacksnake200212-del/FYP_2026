// SDAS water level chart (same file in both apps).
// Draws the level with the 60 / 80 / 85 % stage lines and refreshes every minute.
// Touch the chart to read a value. Data comes from levelHistory.js.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Text as SvgText } from 'react-native-svg';
import { loadLevelHistory, splitAtGaps } from './levelHistory';

const PALETTE = {
  light: { card: '#FFFFFF', border: '#E2E8F0', title: '#0F172A', sub: '#475569', grid: '#E2E8F0', line: '#0284C7', chipBg: '#F1F5F9', chipOn: '#0369A1', stages: ['#CA8A04', '#EA580C', '#DC2626'] },
  dark: { card: '#1E293B', border: '#334155', title: '#F1F5F9', sub: '#A3B1C6', grid: '#334155', line: '#38BDF8', chipBg: '#0F172A', chipOn: '#0369A1', stages: ['#FACC15', '#FB923C', '#F87171'] }
};

const ENGLISH = {
  title: 'Water level history',
  now: 'Now',
  low: 'low',
  high: 'high',
  stages: ['Pre-warning 60%', 'Clear area 80%', 'Danger 85%'],
  empty: 'No readings in this period',
  error: 'Could not load the history. Check your internet.',
  hours: (h) => (h < 48 ? `${h} h` : `${h / 24} days`)
};

const hhmm = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dayMonth = (ms) => new Date(ms).toLocaleDateString([], { day: 'numeric', month: 'short' });

export default function LevelChart({ theme = 'light', height = 190, ranges = [6, 24], labels, onData }) {
  const p = PALETTE[theme] || PALETTE.light;
  const L = { ...ENGLISH, ...labels };
  const [hours, setHours] = useState(ranges.includes(24) ? 24 : ranges[0]);
  const [history, setHistory] = useState(null); // null = loading
  const [error, setError] = useState(false);
  const [width, setWidth] = useState(0);
  const [touched, setTouched] = useState(null);
  const onDataRef = useRef(onData);
  onDataRef.current = onData;

  useEffect(() => {
    let current = true; // false once the range changes, so a slow old answer cannot overwrite it
    const load = async () => {
      try {
        const next = await loadLevelHistory(hours);
        if (!current) return;
        setHistory(next);
        setError(false);
        if (onDataRef.current) onDataRef.current(next);
      } catch (e) {
        if (current) setError(true);
      }
    };
    setHistory(null);
    setTouched(null);
    setError(false);
    load();
    const id = setInterval(load, 60 * 1000);
    return () => {
      current = false;
      clearInterval(id);
    };
  }, [hours]);

  const pad = { l: 38, r: 10, t: 10, b: 22 };
  const plotW = Math.max(0, width - pad.l - pad.r);
  const plotH = height - pad.t - pad.b;
  const points = history ? history.points : [];
  const from = history ? history.from : 0;
  const to = history ? history.to : 1;
  const x = (t) => pad.l + ((t - from) / (to - from)) * plotW;
  const y = (v) => pad.t + (1 - Math.max(0, Math.min(100, v)) / 100) * plotH;
  const axis = hours > 36 ? dayMonth : hhmm;

  const parts = splitAtGaps(points, from, to);
  const linePath = parts
    .filter((part) => part.length > 1)
    .map((part) => part.map((q, i) => `${i ? 'L' : 'M'}${x(q.t).toFixed(1)} ${y(q.v).toFixed(1)}`).join(' '))
    .join(' ');
  const lonely = parts.filter((part) => part.length === 1).map((part) => part[0]);

  const onTouch = (e) => {
    if (!points.length || !plotW) return;
    const t = from + ((e.nativeEvent.locationX - pad.l) / plotW) * (to - from);
    setTouched(points.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a)));
  };

  let summary = ' ';
  if (touched) summary = `${axis(touched.t)}${hours > 36 ? ` ${hhmm(touched.t)}` : ''}  •  ${touched.v.toFixed(1)}%`;
  else if (history && history.last) {
    summary = `${L.now} ${history.last.v.toFixed(1)}%`;
    if (history.low && history.high) summary += `  •  ${L.low} ${history.low.v.toFixed(1)}%  •  ${L.high} ${history.high.v.toFixed(1)}%`;
  }

  return (
    <View style={[styles.card, { backgroundColor: p.card, borderColor: p.border }]}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: p.title }]}>{L.title}</Text>
        <View style={styles.chips}>
          {ranges.map((h) => (
            <TouchableOpacity
              key={h}
              onPress={() => setHours(h)}
              accessibilityRole="button"
              accessibilityState={{ selected: hours === h }}
              hitSlop={{ top: 8, bottom: 8 }}
              style={[styles.chip, { backgroundColor: hours === h ? p.chipOn : p.chipBg }]}
            >
              <Text style={[styles.chipText, { color: hours === h ? '#FFFFFF' : p.sub }]}>{L.hours(h)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <Text style={[styles.sub, { color: p.sub }]}>{summary}</Text>

      <View
        style={{ height }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onResponderGrant={onTouch}
        onResponderMove={onTouch}
      >
        {width > 0 && (
          <Svg width={width} height={height} pointerEvents="none">
            {[0, 50, 100].map((v) => (
              <G key={v}>
                <Line x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke={p.grid} strokeWidth={1} />
                <SvgText x={pad.l - 6} y={y(v) + 4} fontSize="11" fill={p.sub} textAnchor="end">{`${v}%`}</SvgText>
              </G>
            ))}
            {[60, 80, 85].map((v, i) => (
              <Line key={v} x1={pad.l} x2={width - pad.r} y1={y(v)} y2={y(v)} stroke={p.stages[i]} strokeWidth={1.3} strokeDasharray="5 4" />
            ))}
            {linePath ? <Path d={linePath} stroke={p.line} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
            {lonely.map((q) => <Circle key={q.t} cx={x(q.t)} cy={y(q.v)} r={3} fill={p.line} />)}
            {touched ? (
              <G>
                <Line x1={x(touched.t)} x2={x(touched.t)} y1={pad.t} y2={height - pad.b} stroke={p.sub} strokeWidth={1} />
                <Circle cx={x(touched.t)} cy={y(touched.v)} r={5} fill={p.line} stroke={p.card} strokeWidth={2} />
              </G>
            ) : null}
            {history ? [0, 0.5, 1].map((f) => (
              <SvgText key={f} x={pad.l + f * plotW} y={height - 5} fontSize="11" fill={p.sub} textAnchor={f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}>
                {axis(from + f * (to - from))}
              </SvgText>
            )) : null}
          </Svg>
        )}
        {!history && !error ? <View style={styles.overlay}><ActivityIndicator color={p.line} /></View> : null}
        {!points.length && (history || error) ? (
          <View style={styles.overlay}><Text style={[styles.empty, { color: p.sub }]}>{error ? L.error : L.empty}</Text></View>
        ) : null}
      </View>

      <View style={styles.legend}>
        {L.stages.map((name, i) => (
          <View key={name} style={styles.legendItem}>
            <View style={[styles.legendDash, { backgroundColor: p.stages[i] }]} />
            <Text style={[styles.legendText, { color: p.sub }]}>{name}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, padding: 14, marginBottom: 14 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { fontSize: 15, fontWeight: '800', flexShrink: 1 },
  sub: { fontSize: 12.5, marginTop: 4, marginBottom: 8 },
  chips: { flexDirection: 'row', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14 },
  chipText: { fontSize: 12.5, fontWeight: '700' },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  empty: { fontSize: 13, fontWeight: '600', textAlign: 'center', paddingHorizontal: 20 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 6, gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center' },
  legendDash: { width: 14, height: 3, borderRadius: 2, marginRight: 5 },
  legendText: { fontSize: 12 }
});
