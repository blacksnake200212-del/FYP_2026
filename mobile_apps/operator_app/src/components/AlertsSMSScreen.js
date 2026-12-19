import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator
} from 'react-native';
import HoldButton from './HoldButton';
import { supabase } from '../supabaseClient';
import { logAudit, sendGateCommand } from '../commandService';
import useLiveReading from '../useLiveReading';

export default function AlertsSMSScreen({ operatorUser, onBack }) {
  const { row, isLive } = useLiveReading('alerts-sms-readings');
  const [selectedStage, setSelectedStage] = useState('PRE_WARNING');
  const [customNotes, setCustomNotes] = useState('');
  const [isSending, setIsSending] = useState(false);

  const [smsQueue, setSmsQueue] = useState([]);

  // These texts make no claim about the gate: sending an alert does not move it.
  const getTemplateText = () => {
    switch (selectedStage) {
      case 'DANGER':
        return 'Tabbowa Dam: DANGER. Move to higher ground now. Do not cross moving water. Call 117 for help.';
      case 'CLEAR_AREA':
        return 'Tabbowa Dam: leave the river banks and the spillway area now. Move animals to a safe place.';
      case 'NORMAL':
        return 'Tabbowa Dam: all clear. The water level is back to normal. Keep away from damaged roads and banks.';
      default:
        return 'Tabbowa Dam: the water level is rising. Stay alert and keep away from the river.';
    }
  };
  const liveStage = isLive && row ? ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER'][row.alert_state] : null;
  const sendsSms = selectedStage === 'PRE_WARNING';

  const finalMessage = customNotes.trim()
    ? `${getTemplateText()} ${customNotes.trim()}`
    : getTemplateText();

  // Load latest SMS jobs from Supabase
  const fetchSmsJobs = async () => {
    try {
      const { data } = await supabase
        .from('sms_jobs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(5);

      if (data && data.length > 0) {
        setSmsQueue(
          data.map((job) => ({
            id: job.id,
            group: job.recipient_group,
            stage: 'MANUAL',
            message: job.message,
            status: job.status,
            deliveredCount: job.delivered_count,
            createdAt: new Date(job.created_at).toLocaleTimeString()
          }))
        );
      }
    } catch (err) {
      console.warn('[Fetch SMS jobs error]:', err.message);
    }
  };

  useEffect(() => {
    fetchSmsJobs();
  }, []);

  // Publishes the alert in the public app. For a pre-warning it also asks the node to text its contact
  // list; the node's only SMS text is the pre-warning, so it is not used for other stages.
  const handleSend = async () => {
    setIsSending(true);
    try {
      const { error } = await supabase.from('alerts').insert([
        {
          stage: selectedStage,
          source: 'MANUAL',
          message: finalMessage,
          water_level_pct: liveStage ? row.level_pct : null,
          gate_percent: liveStage ? row.gate_percent : null
        }
      ]);
      if (error) throw new Error(error.message);
      logAudit('PUBLIC_ALERT_SENT', operatorUser, { stage: selectedStage, message: finalMessage });

      if (!sendsSms) {
        Alert.alert('Alert Sent', 'It is now in the public app.');
        return;
      }
      const cmd = await sendGateCommand('PREWARN_SMS', operatorUser, 0, { test_only: false });
      if (cmd.ok) {
        // sms_jobs is only the log shown below; the node does not read it
        await supabase.from('sms_jobs').insert([
          { message: finalMessage, recipient_group: 'ALL_RECIPIENTS', status: 'QUEUED', delivered_count: 0 }
        ]);
        fetchSmsJobs();
      }
      Alert.alert(
        'Alert Sent',
        cmd.ok
          ? 'It is now in the public app. The dam node was asked to text its contacts; confirm with one contact, because there is no delivery report.'
          : `It is now in the public app, but the SMS request failed: ${cmd.message}`
      );
    } catch (err) {
      Alert.alert('Alert NOT Sent', err.message || 'network error');
    } finally {
      setIsSending(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {onBack && (
        <TouchableOpacity onPress={onBack} style={styles.backRow} activeOpacity={0.7}>
          <Text style={styles.backText}>‹ Settings</Text>
        </TouchableOpacity>
      )}
      <Text style={styles.headerTitle}>ALERTS & SMS</Text>
      <Text style={styles.headerSubtitle}>
        Sends a message to every resident using the public app
      </Text>

      {/* What really happens (the node has one built-in SMS text) */}
      <View style={styles.noteCard}>
        <Text style={styles.noteText}>
          {liveStage
            ? `The dam is at ${Number(row.level_pct).toFixed(1)}% (${liveStage.replace('_', ' ').toLowerCase()}).`
            : 'The dam is not sending live readings.'}
          {liveStage && liveStage !== selectedStage ? ' This does NOT match the stage you chose.' : ''}
          {sendsSms ? ' The dam node will also text its contacts the pre-warning SMS.' : ' No SMS is sent for this stage from here.'}
        </Text>
      </View>

      {/* Select Stage */}
      <Text style={styles.sectionTitle}>1. STAGE</Text>
      <View style={styles.tabsRow}>
        {[
          ['PRE_WARNING', '🟡', 'Pre-warning', styles.tabBtnActiveWarn],
          ['CLEAR_AREA', '🟠', 'Clear area', styles.tabBtnActiveClear],
          ['DANGER', '🔴', 'Danger', styles.tabBtnActiveDanger],
          ['NORMAL', '🟢', 'All clear', { borderColor: '#34D399', backgroundColor: '#064E3B' }]
        ].map(([stage, icon, label, active]) => (
          <TouchableOpacity key={stage} style={[styles.tabBtn, selectedStage === stage && active]} onPress={() => setSelectedStage(stage)}>
            <Text style={{ fontSize: 14 }}>{icon}</Text>
            <Text style={[styles.tabText, { textAlign: 'center' }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* Message Preview Box */}
      <Text style={styles.sectionTitle}>2. MESSAGE</Text>
      <View style={styles.previewCard}>
        <Text style={styles.previewContent}>{finalMessage}</Text>
        <View style={styles.charCountRow}>
          <Text style={styles.charCountText}>
            {finalMessage.length} characters
          </Text>
          <Text style={styles.carrierNote}>Public app</Text>
        </View>
      </View>

      {/* Optional Field Notes */}
      <Text style={styles.fieldLabel}>Add a note (optional):</Text>
      <TextInput
        style={styles.notesInput}
        placeholder="e.g. The low bridge is closed"
        placeholderTextColor="#64748B"
        value={customNotes}
        onChangeText={setCustomNotes}
      />

      {/* Safety Hold-to-Confirm Broadcast Button */}
      <HoldButton
        title={`SEND ${selectedStage === 'NORMAL' ? 'ALL CLEAR' : selectedStage.replace('_', ' ')}`}
        subtitle={sendsSms ? 'Hold. Public app and SMS to contacts' : 'Hold. Public app only'}
        confirmColor={selectedStage === 'DANGER' ? '#EF4444' : '#F59E0B'}
        onConfirm={handleSend}
        disabled={isSending}
      />

      {/* Live SIM800L Queue Log */}
      <Text style={[styles.sectionTitle, { marginTop: 20 }]}>RECENT SMS REQUESTS</Text>
      <View style={styles.queueCard}>
        {smsQueue.length === 0 && (
          <Text style={[styles.queueSnippet, { padding: 12 }]}>No SMS requests yet.</Text>
        )}
        {smsQueue.map((job) => (
          <View key={job.id} style={styles.queueRow}>
            <View style={styles.queueMain}>
              <View style={styles.queueHeader}>
                <Text style={styles.queueGroup}>Pre-warning SMS</Text>
                <Text style={styles.queueTime}>{job.createdAt}</Text>
              </View>
              <Text style={styles.queueSnippet} numberOfLines={2}>
                {job.message}
              </Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                job.status === 'COMPLETED'
                  ? styles.badgeSuccess
                  : job.status === 'SENDING'
                  ? styles.badgeSending
                  : styles.badgeQueued
              ]}
            >
              <Text style={styles.statusBadgeText}>
                {job.status === 'COMPLETED'
                  ? `SENT (${job.deliveredCount})`
                  : job.status === 'QUEUED' ? 'REQUESTED' : job.status}
              </Text>
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  backRow: { paddingVertical: 6, marginBottom: 6 },
  backText: { color: '#00F0FF', fontSize: 15, fontWeight: '700' },
  noteCard: {
    backgroundColor: '#0F2A3A',
    borderColor: '#155E75',
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 14
  },
  noteText: { color: '#A5F3FC', fontSize: 12, lineHeight: 17 },
  container: {
    flex: 1,
    backgroundColor: '#0B1120'
  },
  content: {
    padding: 16,
    paddingBottom: 40
  },
  headerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#F8FAFC',
    letterSpacing: 0.5
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 2,
    marginBottom: 16
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#94A3B8',
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 6
  },
  tabsRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14
  },
  tabBtn: {
    flex: 1,
    backgroundColor: '#1E293B',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155'
  },
  tabBtnActiveWarn: {
    borderColor: '#EAB308',
    backgroundColor: '#422006'
  },
  tabBtnActiveClear: {
    borderColor: '#F97316',
    backgroundColor: '#431407'
  },
  tabBtnActiveDanger: {
    borderColor: '#EF4444',
    backgroundColor: '#450A0A'
  },
  tabText: {
    color: '#F8FAFC',
    fontSize: 11,
    fontWeight: '800'
  },
  groupGrid: {
    gap: 6,
    marginBottom: 14
  },
  groupTile: {
    backgroundColor: '#1E293B',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155'
  },
  groupTileActive: {
    borderColor: '#38BDF8',
    backgroundColor: '#0C4A6E'
  },
  groupTileText: {
    color: '#CBD5E1',
    fontSize: 12,
    fontWeight: '600'
  },
  groupTileTextActive: {
    color: '#FFFFFF',
    fontWeight: '800'
  },
  previewCard: {
    backgroundColor: '#0F172A',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#38BDF8',
    marginBottom: 12
  },
  previewContent: {
    color: '#F8FAFC',
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'monospace'
  },
  charCountRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#1E293B'
  },
  charCountText: {
    color: '#94A3B8',
    fontSize: 10
  },
  carrierNote: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '700'
  },
  fieldLabel: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 4
  },
  notesInput: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: '#F8FAFC',
    fontSize: 12,
    marginBottom: 14
  },
  queueCard: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden'
  },
  queueRow: {
    flexDirection: 'row',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
    alignItems: 'center',
    justifyContent: 'space-between'
  },
  queueMain: {
    flex: 1,
    marginRight: 10
  },
  queueHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4
  },
  queueGroup: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '800'
  },
  queueTime: {
    color: '#64748B',
    fontSize: 10
  },
  queueSnippet: {
    color: '#CBD5E1',
    fontSize: 11,
    lineHeight: 15
  },
  statusBadge: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6
  },
  badgeSuccess: {
    backgroundColor: '#064E3B'
  },
  badgeSending: {
    backgroundColor: '#78350F'
  },
  badgeQueued: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#475569'
  },
  statusBadgeText: {
    color: '#34D399',
    fontSize: 10,
    fontWeight: '800'
  }
});
