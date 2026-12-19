// Sends a command and shows its progress: Sent -> Received -> Done.
// Used by the Dashboard and Gate Control screens so both report results the same way.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { COMMAND_NAMES, logAudit, sendGateCommand, watchCommandStatus } from '../commandService';

export function useCommand(operatorUser, onDone) {
  const [watch, setWatch] = useState(null); // { type, status, message }
  const [busy, setBusy] = useState(false);
  const stopRef = useRef(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (stopRef.current) stopRef.current();
    };
  }, []);

  const send = async (type, targetPercent = 0) => {
    if (stopRef.current) stopRef.current();
    stopRef.current = null;
    setBusy(true);
    setWatch({ type, status: 'PENDING', message: 'Sending...' });
    let result;
    try {
      result = await sendGateCommand(type, operatorUser, targetPercent);
    } catch (e) {
      result = { ok: false, message: e.message || 'network error' };
    }
    if (result.ok) logAudit('COMMAND_SENT', operatorUser, { type, command_id: result.id });
    if (!mounted.current) return;
    if (!result.ok) {
      setWatch({ type, status: 'NOT_SENT', message: `Not sent: ${result.message}` });
      setBusy(false);
      return;
    }
    stopRef.current = watchCommandStatus(
      result.id,
      ({ status, message, done }) => {
        setWatch({ type, status, message });
        if (done) {
          setBusy(false);
          if (onDoneRef.current) onDoneRef.current(status);
        }
      },
      { expiresAt: result.expiresAt }
    );
  };

  return { watch, busy, send };
}

const LOOK = {
  EXECUTED: { color: '#34D399', step: 3, last: 'Done' },
  REJECTED: { color: '#F87171', step: 3, last: 'Rejected' },
  EXPIRED: { color: '#F87171', step: 1, last: 'Expired' },
  NOT_SENT: { color: '#F87171', step: 0, last: 'Done' },
  TIMEOUT: { color: '#FBBF24', step: 1, last: 'Done' },
  ACKNOWLEDGED: { color: '#38BDF8', step: 2, last: 'Done' },
  PENDING: { color: '#38BDF8', step: 1, last: 'Done' }
};

export default function CommandStatus({ watch, busy }) {
  if (!watch) return null;
  const look = LOOK[watch.status] || LOOK.PENDING;
  return (
    <View style={[styles.card, { borderColor: look.color }]} accessibilityLiveRegion="polite">
      <View style={styles.row}>
        <Text style={styles.title}>{COMMAND_NAMES[watch.type] || watch.type}</Text>
        {busy ? <ActivityIndicator size="small" color={look.color} /> : null}
      </View>
      <View style={styles.steps}>
        {['Sent', 'Received', look.last].map((name, i) => (
          <View key={name} style={[styles.step, { borderTopColor: i < look.step ? look.color : '#475569' }]}>
            <Text style={[styles.stepText, i < look.step && { color: '#F1F5F9' }]}>{name}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.message}>{watch.message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#0F172A', borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 16 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: '#F1F5F9', fontSize: 15, fontWeight: '800' },
  steps: { flexDirection: 'row', gap: 6, marginVertical: 10 },
  step: { flex: 1, borderTopWidth: 4, paddingTop: 5 },
  stepText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  message: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 }
});
