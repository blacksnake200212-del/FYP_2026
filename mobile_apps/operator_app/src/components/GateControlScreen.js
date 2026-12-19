// Gate control: the real gate position and mode, commands with confirmation, and recent commands.
// Nothing here is guessed: position and mode always come from the node's latest reading.
import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Line, Path, Rect } from 'react-native-svg';
import { ArrowLeftIcon } from '../Icons';
import { supabase } from '../supabaseClient';
import { COMMAND_NAMES, commandState } from '../commandService';
import useLiveReading from '../useLiveReading';
import CommandStatus, { useCommand } from './CommandStatus';

const MODES = {
  AUTO: { label: 'Automatic', color: '#34D399', text: 'The node opens and closes the gate by water level.' },
  MANUAL: { label: 'Manual', color: '#FBBF24', text: 'Holds your position for 10 minutes, then returns to automatic.' },
  EMERGENCY: { label: 'Emergency stop', color: '#F87171', text: 'The gate is stopped and will not move by itself. Return to automatic when it is safe.' }
};
const modeOf = (row) => ['AUTO', 'MANUAL', 'EMERGENCY'][row.control_mode] || 'AUTO';

const HISTORY_LOOK = {
  PENDING: ['Waiting', '#FBBF24'],
  ACKNOWLEDGED: ['Received', '#38BDF8'],
  EXECUTED: ['Done', '#34D399'],
  REJECTED: ['Rejected', '#F87171'],
  EXPIRED: ['Expired, not run', '#94A3B8']
};

// Simple side view: water on the left, the gate lifting, water flowing out when it is open.
function GateDrawing({ percent, levelPct }) {
  const waterTop = 110 - Math.max(0, Math.min(100, levelPct)) * 0.9;
  const lift = percent * 0.5;
  return (
    <Svg width="100%" height={130} viewBox="0 0 320 130">
      <Rect x={0} y={waterTop} width={150} height={110 - waterTop} fill="#0EA5E9" opacity={0.75} />
      {percent > 0 ? <Path d={`M168 ${110 - lift * 0.6} Q230 ${108 - lift * 0.3} 320 104 V110 H168 Z`} fill="#0EA5E9" opacity={0.75} /> : null}
      <Rect x={150} y={10} width={18} height={52} fill="#64748B" />
      <Rect x={154} y={62 - lift} width={10} height={48} rx={2} fill={percent > 0 ? '#FBBF24' : '#CBD5E1'} />
      <Line x1={0} x2={320} y1={111} y2={111} stroke="#64748B" strokeWidth={3} />
    </Svg>
  );
}

export default function GateControlScreen({ operatorUser, onBack }) {
  const { row, isLive, refresh } = useLiveReading('gate-control-readings');
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState(null);

  const loadHistory = async () => {
    const { data, error } = await supabase
      .from('commands')
      .select('id, type, status, params, created_at, expires_at')
      .order('created_at', { ascending: false })
      .limit(8);
    if (error) setHistoryError(error.message);
    else {
      setHistory(data || []);
      setHistoryError(null);
    }
  };
  useEffect(() => { loadHistory(); }, []);

  const { watch, busy, send } = useCommand(operatorUser, () => {
    loadHistory();
    refresh();
  });

  const gate = row ? parseInt(row.gate_percent, 10) || 0 : null;
  const level = row ? Number(row.level_pct) || 0 : 0;
  const mode = row ? modeOf(row) : null;

  const now = row
    ? `${isLive ? 'The' : 'OLD READING: the'} water level is ${level.toFixed(1)}% and the gate is ${gate}% open.`
    : 'The dam has not sent a reading.';
  const offline = isLive ? '' : '\n\nThe dam node is offline. It will run this command if it reconnects within 5 minutes.';

  const confirm = (type, percent, title, effect) => {
    Alert.alert(title, `${now} ${effect}${offline}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: title.replace('?', ''), style: type === 'AUTO' ? 'default' : 'destructive', onPress: () => send(type, percent) }
    ]);
  };
  const HOLDS = 'This position holds for 10 minutes, then the gate returns to automatic.';

  // A plain function, not a component: a component defined here would be rebuilt on every refresh
  // and could lose a tap.
  const button = ({ type, percent = 0, label, sub, color, effect }) => (
    <TouchableOpacity
      key={type}
      style={[styles.button, { borderColor: color }, busy && styles.dim]}
      onPress={() => confirm(type, percent, `${COMMAND_NAMES[type]}?`, effect)}
      disabled={busy}
      accessibilityRole="button"
      activeOpacity={0.8}
    >
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
      <Text style={styles.buttonSub}>{sub}</Text>
    </TouchableOpacity>
  );

  return (
    <View style={styles.safeArea}>
      <View style={styles.header}>
        {onBack ? (
          <TouchableOpacity style={styles.backButton} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
            <ArrowLeftIcon size={22} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={{ width: 40 }} />}
        <Text style={styles.headerTitle}>Gate Control</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.gateText}>{gate === null ? '--' : gate > 0 ? `Open ${gate}%` : 'Closed'}</Text>
            <View style={[styles.liveTag, { borderColor: isLive ? '#34D399' : '#F87171' }]}>
              <Text style={{ color: isLive ? '#34D399' : '#F87171', fontSize: 12, fontWeight: '700' }}>
                {isLive ? 'Live' : row ? `Offline, last ${new Date(row.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'No reading'}
              </Text>
            </View>
          </View>
          <GateDrawing percent={gate || 0} levelPct={level} />
          <Text style={styles.levelText}>{row ? `Water level ${level.toFixed(1)}%` : 'Waiting for the dam node'}</Text>
          {mode ? (
            <View style={[styles.modeBox, { borderLeftColor: MODES[mode].color }]}>
              <Text style={[styles.modeLabel, { color: MODES[mode].color }]}>{MODES[mode].label}</Text>
              <Text style={styles.modeText}>{MODES[mode].text}</Text>
            </View>
          ) : null}
        </View>

        {/* SAFETY: emergency stop is never disabled and needs no confirmation, even while another command waits */}
        <TouchableOpacity style={styles.stopButton} onPress={() => send('ESTOP')} accessibilityRole="button" activeOpacity={0.8}>
          <Text style={styles.stopText}>EMERGENCY STOP</Text>
          <Text style={styles.stopSub}>Stops the gate now</Text>
        </TouchableOpacity>

        <CommandStatus watch={watch} busy={busy} />

        <Text style={styles.sectionTitle}>Move the gate (50% is the most it can open)</Text>
        <View style={styles.buttonRow}>
          {button({ type: 'CLOSE', label: 'Close', sub: '0%', color: '#93C5FD', effect: `The gate will close and stop releasing water. ${HOLDS}` })}
          {button({ type: 'OPEN_20', percent: 20, label: 'Open 20%', sub: 'Clear area', color: '#FBBF24', effect: `Water will rise downstream. ${HOLDS}` })}
          {button({ type: 'OPEN_50', percent: 50, label: 'Open 50%', sub: 'Maximum', color: '#F87171', effect: `Water will rise fast downstream. ${HOLDS}` })}
        </View>

        <Text style={styles.sectionTitle}>Mode</Text>
        <View style={styles.buttonRow}>
          {button({ type: 'AUTO', label: 'Automatic', sub: mode === 'AUTO' ? 'Active now' : 'Node controls the gate', color: '#34D399', effect: 'The node will move the gate by water level.' })}
          {button({ type: 'MANUAL', label: 'Manual', sub: mode === 'MANUAL' ? 'Active now' : 'Hold for 10 minutes', color: '#FBBF24', effect: 'The gate stays where it is for 10 minutes and will NOT open by itself if the water rises.' })}
        </View>

        <View style={[styles.rowBetween, { marginTop: 8 }]}>
          <Text style={styles.sectionTitle}>Recent commands</Text>
          <TouchableOpacity onPress={loadHistory} hitSlop={12} accessibilityRole="button">
            <Text style={styles.link}>Refresh</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.card}>
          {historyError ? <Text style={styles.modeText}>Could not load commands: {historyError}</Text> : null}
          {!historyError && history.length === 0 ? <Text style={styles.modeText}>No commands yet.</Text> : null}
          {history.map((c, i) => {
            const [label, color] = HISTORY_LOOK[commandState(c)] || [c.status, '#94A3B8'];
            return (
              <View key={c.id} style={[styles.historyRow, i > 0 && styles.historyLine]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.historyName}>{COMMAND_NAMES[c.type] || c.type}</Text>
                  <Text style={styles.modeText}>
                    {new Date(c.created_at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
                <Text style={{ color, fontSize: 13, fontWeight: '700' }}>{label}</Text>
              </View>
            );
          })}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0B132B' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B'
  },
  backButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1E293B' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  content: { padding: 18, paddingBottom: 40 },
  card: { backgroundColor: '#1E293B', borderRadius: 18, padding: 16, borderWidth: 1, borderColor: '#334155', marginBottom: 16 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  gateText: { fontSize: 24, fontWeight: '800', color: '#FFFFFF' },
  liveTag: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  levelText: { color: '#CBD5E1', fontSize: 13, marginTop: 8 },
  modeBox: { borderLeftWidth: 4, paddingLeft: 12, marginTop: 12 },
  modeLabel: { fontSize: 15, fontWeight: '800' },
  modeText: { color: '#A3B1C6', fontSize: 12.5, lineHeight: 18 },
  stopButton: { backgroundColor: '#B91C1C', borderRadius: 18, paddingVertical: 16, alignItems: 'center', marginBottom: 16 },
  stopText: { color: '#FFFFFF', fontSize: 17, fontWeight: '900', letterSpacing: 0.5 },
  stopSub: { color: '#FEE2E2', fontSize: 12.5, marginTop: 2 },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: '#E2E8F0', marginBottom: 10 },
  buttonRow: { flexDirection: 'row', gap: 10, marginBottom: 18 },
  button: { flex: 1, minHeight: 66, borderRadius: 14, borderWidth: 1.5, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center', padding: 8 },
  dim: { opacity: 0.5 },
  buttonText: { fontSize: 14.5, fontWeight: '800', textAlign: 'center' },
  buttonSub: { color: '#A3B1C6', fontSize: 11.5, marginTop: 3, textAlign: 'center' },
  link: { color: '#38BDF8', fontSize: 13, fontWeight: '700', marginBottom: 10 },
  historyRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  historyLine: { borderTopWidth: 1, borderTopColor: '#334155' },
  historyName: { color: '#F1F5F9', fontSize: 14, fontWeight: '700' }
});
