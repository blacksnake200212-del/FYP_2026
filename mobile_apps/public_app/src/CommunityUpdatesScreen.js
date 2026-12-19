import React, { useEffect, useState } from 'react';
import { Image, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useThemed } from './theme';
import { supabase } from './supabaseClient';
import { alertText } from './notificationService';
import { shortTime } from './NotificationsScreen';
import { CheckShieldIcon, ClipboardReportIcon } from './Icons';

const STAGE_COLOR = { NORMAL: '#15803D', PRE_WARNING: '#B45309', CLEAR_AREA: '#C2410C', DANGER: '#DC2626', SENSOR_FAULT: '#1D4ED8' };

// Flood reports that an operator has checked, and dam alerts, newest first.
export default function CommunityUpdatesScreen({ t }) {
  const { styles, c: tc } = useThemed(lightStyles);
  const [filter, setFilter] = useState('ALL');
  const [reports, setReports] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [isRefreshing, setIsRefreshing] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setIsRefreshing(true);
    try {
      const [f, a] = await Promise.all([
        supabase.from('flood_reports').select('*').eq('status', 'VERIFIED').order('created_at', { ascending: false }).limit(20),
        supabase.from('alerts').select('*').order('created_at', { ascending: false }).limit(10)
      ]);
      if (f.error) throw f.error;
      if (a.error) throw a.error;
      setReports(f.data || []);
      setAlerts(a.data || []);
      setFailed(false);
    } catch (e) {
      console.warn('Community updates:', e.message);
      setFailed(true);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => { load(); }, []);

  const items = [
    ...reports.map((f) => ({ id: `flood-${f.id}`, type: 'REPORTS', at: f.created_at, tag: t.floodReport, color: '#DC2626', title: f.location_name || t.floodReport, body: f.description, photo: f.photo_url })),
    ...alerts.map((a) => ({ id: `alert-${a.id}`, type: 'ALERTS', at: a.created_at, tag: t.damAlert, color: STAGE_COLOR[a.stage] || '#475569', title: t.alertTitle[a.stage] || t.damAlert, body: alertText(a, t) }))
  ]
    .filter((item) => filter === 'ALL' || item.type === filter)
    .sort((x, y) => new Date(y.at) - new Date(x.at));

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={load} tintColor={tc('#2563EB')} />}
    >
      <View style={styles.headerRow}>
        <Text style={styles.headerTitle}>{t.communityUpdates}</Text>
      </View>

      {failed && (
        <View style={styles.noticeBanner}>
          <Text style={styles.noticeText}>⚠️ {t.loadFailed}</Text>
        </View>
      )}

      <View style={styles.tabBar}>
        {[['ALL', t.all], ['REPORTS', t.reports], ['ALERTS', t.alerts]].map(([key, label]) => (
          <TouchableOpacity key={key} style={[styles.tabBtn, filter === key && styles.tabBtnActive]} onPress={() => setFilter(key)}>
            <Text style={[styles.tabBtnText, filter === key && styles.tabBtnTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.feed}>
        {!failed && !isRefreshing && items.length === 0 && (
          <View style={styles.emptyContainer}>
            <ClipboardReportIcon size={44} color={tc('#CBD5E1')} />
            <Text style={styles.emptyTitle}>{t.noUpdates}</Text>
            <Text style={styles.emptySubtitle}>{t.noUpdatesSub}</Text>
          </View>
        )}
        {items.map((item) => (
          <View key={item.id} style={styles.card}>
            <View style={styles.cardTopRow}>
              <View style={[styles.tagBadge, { backgroundColor: item.color }]}>
                <Text style={styles.tagBadgeText}>{item.tag}</Text>
              </View>
              <Text style={styles.timeText}>{shortTime(item.at)}</Text>
            </View>
            <Text style={styles.cardTitle}>{item.title}</Text>
            <Text style={styles.cardBody}>{item.body}</Text>
            {item.photo ? <Image source={{ uri: item.photo }} style={styles.cardImage} resizeMode="cover" /> : null}
            {item.type === 'REPORTS' && (
              <View style={styles.cardFooter}>
                <View style={styles.verifiedBadge}>
                  <CheckShieldIcon size={14} color={tc('#15803D')} />
                  <Text style={styles.verifiedBadgeText}>{t.verified}</Text>
                </View>
              </View>
            )}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const lightStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 18, paddingBottom: 40 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  backBtn: { marginRight: 12, padding: 6 },
  backArrow: { fontSize: 24, color: '#1E293B', fontWeight: '700' },
  headerTitle: { fontSize: 20, fontWeight: '800', color: '#0F172A' },

  noticeBanner: {
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#F59E0B',
    borderRadius: 8,
    padding: 10,
    marginBottom: 12
  },
  noticeText: { color: '#92400E', fontSize: 11, lineHeight: 16 },

  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 10,
    padding: 3,
    marginBottom: 16
  },
  tabBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  tabBtnActive: { backgroundColor: '#2563EB' },
  tabBtnText: { fontSize: 12, fontWeight: '700', color: '#64748B' },
  tabBtnTextActive: { color: '#FFFFFF' },

  feed: { gap: 12 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2
  },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  tagBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  tagBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  timeText: { fontSize: 11, color: '#94A3B8', fontWeight: '600' },

  cardTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', marginBottom: 4 },
  cardBody: { fontSize: 13, color: '#475569', lineHeight: 18, marginBottom: 10 },
  cardImage: { width: '100%', height: 140, borderRadius: 10, marginBottom: 10 },

  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  relativeTimeText: { fontSize: 11, color: '#94A3B8' },
  verifiedBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#86EFAC',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  verifiedBadgeText: { color: '#15803D', fontSize: 11, fontWeight: '800' },

  emptyContainer: { alignItems: 'center', paddingVertical: 50, paddingHorizontal: 20 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#64748B', marginTop: 12 },
  emptySubtitle: { fontSize: 12, color: '#94A3B8', textAlign: 'center', marginTop: 6, lineHeight: 18 }
});
