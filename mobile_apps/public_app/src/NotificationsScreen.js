import React, { useEffect, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemed } from './theme';
import { supabase } from './supabaseClient';
import { alertText } from './notificationService';
import { AlertTriangleIcon, ArrowLeftIcon, CheckIcon, InfoCircleIcon } from './Icons';

const LOOK = {
  NORMAL: { Icon: CheckIcon, color: '#15803D', bg: '#DCFCE7' },
  PRE_WARNING: { Icon: InfoCircleIcon, color: '#B45309', bg: '#FEF3C7' },
  CLEAR_AREA: { Icon: AlertTriangleIcon, color: '#C2410C', bg: '#FFEDD5' },
  DANGER: { Icon: AlertTriangleIcon, color: '#DC2626', bg: '#FEE2E2' },
  SENSOR_FAULT: { Icon: InfoCircleIcon, color: '#1D4ED8', bg: '#EFF6FF' },
  FLOOD: { Icon: AlertTriangleIcon, color: '#DC2626', bg: '#FEE2E2' }
};

// "Today 14:05" needs no translation when written as a date and a time.
export const shortTime = (iso) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
};

export default function NotificationsScreen({ t, onBack }) {
  const { styles, c: tc } = useThemed(lightStyles);
  const [alerts, setAlerts] = useState([]);
  const [floods, setFloods] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = async () => {
    setIsLoading(true);
    try {
      const [a, f] = await Promise.all([
        supabase.from('alerts').select('*').order('created_at', { ascending: false }).limit(20),
        supabase.from('flood_reports').select('*').eq('status', 'VERIFIED').order('created_at', { ascending: false }).limit(10)
      ]);
      if (a.error) throw a.error;
      if (f.error) throw f.error;
      setAlerts(a.data || []);
      setFloods(f.data || []);
      setFailed(false);
    } catch (err) {
      console.warn('Notifications:', err.message);
      setFailed(true);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    load();
    const channel = supabase
      .channel('public-notifications-list')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, load)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, []);

  const items = [
    ...alerts.map((a) => ({ id: `alert-${a.id}`, at: a.created_at, look: LOOK[a.stage] || LOOK.SENSOR_FAULT, title: t.alertTitle[a.stage] || t.damAlert, body: alertText(a, t) })),
    ...floods.map((f) => ({ id: `flood-${f.id}`, at: f.created_at, look: LOOK.FLOOD, title: t.floodAt(f.location_name), body: f.description }))
  ].sort((x, y) => new Date(y.at) - new Date(x.at));

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={onBack} activeOpacity={0.7}>
          <ArrowLeftIcon size={22} color={tc('#0F172A')} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{t.alerts}</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={load} colors={['#0284C7']} />}
        showsVerticalScrollIndicator={false}
      >
        {failed && <Text style={styles.failed}>{t.loadFailed}</Text>}
        {!failed && !isLoading && items.length === 0 && (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>{t.noAlerts}</Text>
            <Text style={styles.emptySub}>{t.noAlertsSub}</Text>
          </View>
        )}
        {items.map((item) => (
          <View key={item.id} style={styles.notificationCard}>
            <View style={styles.cardHeader}>
              <View style={styles.headerLeft}>
                <View style={[styles.iconCircle, { backgroundColor: tc(item.look.bg, 'bg') }]}>
                  <item.look.Icon size={18} color={tc(item.look.color)} />
                </View>
                <Text style={[styles.cardTitle, { color: tc(item.look.color) }]}>{item.title}</Text>
              </View>
              <Text style={styles.timeText}>{shortTime(item.at)}</Text>
            </View>
            <Text style={styles.cardBody}>{item.body}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
  failed: { backgroundColor: '#FEF3C7', color: '#B45309', borderRadius: 12, padding: 12, marginBottom: 14, fontSize: 13, fontWeight: '600', overflow: 'hidden' },
  empty: { alignItems: 'center', paddingVertical: 60 },
  emptyTitle: { fontSize: 16, fontWeight: '800', color: '#475569' },
  emptySub: { fontSize: 13, color: '#64748B', textAlign: 'center', marginTop: 6, lineHeight: 19 },
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC'
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A'
  },
  container: {
    flex: 1
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 30
  },
  notificationCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 14,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F1F5F9'
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10
  },
  headerLeft: {
    flex: 1,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'center'
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10
  },
  cardTitle: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '700'
  },
  timeText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '500'
  },
  cardBody: {
    fontSize: 13,
    color: '#334155',
    lineHeight: 19,
    paddingLeft: 42
  }
});
