// Community messages (with official replies), alert history, and the audit log for administrators.
import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { ArrowLeftIcon } from '../Icons';
import { supabase } from '../supabaseClient';
import { logAudit } from '../commandService';

const STAGES = {
  NORMAL: ['All clear', '#34D399'],
  PRE_WARNING: ['Pre-warning', '#FACC15'],
  CLEAR_AREA: ['Clear area', '#FB923C'],
  DANGER: ['Danger', '#F87171'],
  SENSOR_FAULT: ['Sensor fault', '#60A5FA']
};
const when = (iso) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const sentence = (s) => String(s).replace(/_/g, ' ').toLowerCase().replace(/^./, (c) => c.toUpperCase());

const TABLES = { MESSAGES: 'community_messages', ALERTS: 'alerts', AUDIT: 'audit_log' };

export default function ActivityScreen({ operatorUser, onBack }) {
  const [tab, setTab] = useState('MESSAGES');
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [posting, setPosting] = useState(false);

  const load = async (isCurrent = () => true) => {
    setLoading(true);
    const { data, error: err } = await supabase.from(TABLES[tab]).select('*').order('created_at', { ascending: false }).limit(50);
    if (!isCurrent()) return;
    setError(err ? err.message : null);
    if (!err) setRows(data || []);
    setLoading(false);
  };

  useEffect(() => {
    let current = true;
    setRows([]);
    load(() => current);
    const timer = setInterval(() => load(() => current), 30000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [tab]);

  const post = () => {
    const message = text.trim();
    if (!message) return;
    Alert.alert('Post as an official message?', message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Post',
        onPress: async () => {
          setPosting(true);
          const { error: err } = await supabase.from('community_messages').insert([
            { dam_id: 'TABBOWA-01', sender_name: operatorUser?.fullName || 'Dam operator', sender_role: 'OPERATOR', message, is_system: false }
          ]);
          setPosting(false);
          if (err) {
            Alert.alert('Not Posted', err.message);
            return;
          }
          setText('');
          logAudit('COMMUNITY_MESSAGE_POSTED', operatorUser, { message });
          load();
        }
      }
    ]);
  };

  const tabs = [['MESSAGES', 'Messages'], ['ALERTS', 'Alerts']];
  if (operatorUser?.role === 'ADMIN') tabs.push(['AUDIT', 'Audit log']);

  const describe = (r) => {
    if (tab === 'ALERTS') {
      const [label, color] = STAGES[r.stage] || [r.stage, '#94A3B8'];
      const level = r.water_level_pct != null ? ` • ${Number(r.water_level_pct).toFixed(1)}%` : '';
      return { title: label, color, body: r.message, meta: `${when(r.created_at)} • ${r.source === 'MANUAL' ? 'Operator' : 'Automatic'}${level}` };
    }
    if (tab === 'AUDIT') return { title: sentence(r.action), color: '#64748B', body: null, meta: `${when(r.created_at)} • ${r.payload?.operator || 'unknown'}` };
    const official = r.sender_role === 'OPERATOR' || r.is_system;
    return { title: `${r.sender_name || 'Resident'}${official ? ' (official)' : ''}`, color: official ? '#38BDF8' : '#64748B', body: r.message, meta: when(r.created_at) };
  };

  return (
    <KeyboardAvoidingView style={styles.safeArea} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
          <ArrowLeftIcon size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Messages & activity</Text>
        <View style={{ width: 40 }} />
      </View>

      <View style={styles.tabs}>
        {tabs.map(([key, label]) => (
          <TouchableOpacity
            key={key}
            style={[styles.tab, tab === key && styles.tabOn]}
            onPress={() => setTab(key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }}
          >
            <Text style={[styles.tabText, tab === key && { color: '#FFFFFF' }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading && rows.length > 0} onRefresh={() => load()} tintColor="#38BDF8" />}
      >
        {error ? <Text style={styles.empty}>Could not load: {error}</Text> : null}
        {!error && rows.length === 0 ? <Text style={styles.empty}>{loading ? 'Loading...' : 'Nothing here yet.'}</Text> : null}
        {rows.map((r) => {
          const d = describe(r);
          return (
            <View key={r.id} style={[styles.item, { borderLeftColor: d.color }]}>
              <Text style={styles.itemTitle}>{d.title}</Text>
              {d.body ? <Text style={styles.itemBody}>{d.body}</Text> : null}
              <Text style={styles.itemMeta}>{d.meta}</Text>
            </View>
          );
        })}
      </ScrollView>

      {tab === 'MESSAGES' ? (
        <View style={styles.form}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder="Official message to residents"
            placeholderTextColor="#94A3B8"
            maxLength={400}
            multiline
          />
          <TouchableOpacity
            style={[styles.post, (!text.trim() || posting) && { opacity: 0.5 }]}
            onPress={post}
            disabled={!text.trim() || posting}
            accessibilityRole="button"
          >
            <Text style={styles.postText}>Post</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#0B132B' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14 },
  backButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1E293B' },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  tabs: { flexDirection: 'row', backgroundColor: '#1E293B', borderRadius: 14, padding: 4, marginHorizontal: 18 },
  tab: { flex: 1, paddingVertical: 11, alignItems: 'center', borderRadius: 11 },
  tabOn: { backgroundColor: '#0369A1' },
  tabText: { color: '#A3B1C6', fontSize: 13, fontWeight: '700' },
  content: { padding: 18, gap: 10 },
  empty: { color: '#A3B1C6', textAlign: 'center', marginTop: 30, fontSize: 14 },
  item: { backgroundColor: '#1E293B', borderRadius: 12, borderLeftWidth: 4, padding: 14 },
  itemTitle: { color: '#F1F5F9', fontSize: 14, fontWeight: '800' },
  itemBody: { color: '#CBD5E1', fontSize: 14, lineHeight: 20, marginTop: 4 },
  itemMeta: { color: '#A3B1C6', fontSize: 12, marginTop: 6 },
  form: { flexDirection: 'row', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: '#1E293B', alignItems: 'flex-end' },
  input: { flex: 1, backgroundColor: '#1E293B', color: '#FFFFFF', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 14, maxHeight: 110 },
  post: { backgroundColor: '#0369A1', borderRadius: 12, paddingHorizontal: 18, paddingVertical: 13 },
  postText: { color: '#FFFFFF', fontWeight: '800', fontSize: 14 }
});
