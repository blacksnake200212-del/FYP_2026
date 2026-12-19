import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Alert
} from 'react-native';
import SdasMark from '../brand/SdasMark';
import { FadeInView, PulseDot } from '../brand/motion';
import LevelChart from '../LevelChart';
import { useResponsive } from '../brand/responsive';
import {
  SluiceGateIcon,
  GearSettingsIcon,
  MapPinIcon,
  HamburgerIcon,
  CheckIcon,
  UserIcon,
  ThermometerIcon,
  SensorIcon
} from '../Icons';
import CircularGauge from '../CircularGauge';
import { supabase } from '../supabaseClient';
import useLiveReading from '../useLiveReading';
import CommandStatus, { useCommand } from './CommandStatus';
import { trend as ruleTrend, sensorCheck as ruleSensorCheck, advice as ruleAdvice } from '../ruleAdvisor';

const STATE_LABELS = ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'SENSOR_FAULT'];
const MODE_LABELS = ['AUTO', 'MANUAL', 'EMERGENCY'];
const MODE_LOOK = {
  AUTO: { label: 'Automatic', color: '#34D399', bg: '#064E3B' },
  MANUAL: { label: 'Manual', color: '#FBBF24', bg: '#451A03' },
  EMERGENCY: { label: 'Emergency stop', color: '#F87171', bg: '#450A0A' }
};

// Turns one row of public.readings into the dashboard telemetry fields.
function readingToTelemetry(r) {
  const dist1 = r.distance_1 !== undefined && r.distance_1 !== null ? parseFloat(r.distance_1) : -1.0;
  const dist2 = r.distance_2 !== undefined && r.distance_2 !== null ? parseFloat(r.distance_2) : -1.0;
  const agreed = r.sensors_agreed !== undefined ? r.sensors_agreed : Math.abs(dist1 - dist2) <= 5.0;
  const pct = r.level_pct !== undefined && r.level_pct !== null ? parseFloat(r.level_pct) : 0.0;

  const currentM = (pct / 100.0) * 3.00;
  const currentCm = Math.round(currentM * 100);

  // The database stores 0 / 0 when the DHT22 has no reading (firmware sends null) -> show '--'
  const dhtMissing = (r.temperature === undefined || r.temperature === null || parseFloat(r.temperature) === 0) &&
    (r.humidity === undefined || r.humidity === null || parseFloat(r.humidity) === 0);

  return {
    levelPct: pct,
    depthCm: currentCm,
    depthM: parseFloat(currentM.toFixed(2)),
    gatePercent: parseInt(r.gate_percent, 10) || 0,
    alertState: STATE_LABELS[r.alert_state] || (r.alert_state === 4 ? 'SENSOR_FAULT' : 'NORMAL'),
    controlMode: MODE_LABELS[r.control_mode] || 'AUTO',
    distance1: dist1,
    distance2: dist2,
    sensorAgreed: agreed,
    temperature: dhtMissing ? null : parseFloat(r.temperature),
    humidity: dhtMissing ? null : parseFloat(r.humidity),
    updatedAt: r.created_at || new Date().toISOString(),
    hasRealData: true
  };
}

const NO_READING = {
  levelPct: 0,
  depthM: 0,
  gatePercent: 0,
  alertState: 'NORMAL',
  controlMode: 'AUTO',
  distance1: -1,
  distance2: -1,
  sensorAgreed: true,
  temperature: null,
  humidity: null,
  updatedAt: null,
  hasRealData: false
};

export default function DashboardScreen({ operatorUser }) {
  const rs = useResponsive();
  const { row, isLive: isHardwareLive, refresh } = useLiveReading('operator-dashboard-readings');
  const telemetry = { totalHeightM: 3.0, ...(row ? readingToTelemetry(row) : NO_READING) };
  const { watch, busy, send } = useCommand(operatorUser, () => refresh());

  const [refreshing, setRefreshing] = useState(false);
  // Rule-based advice (advisory only; the ESP32 controls the gate)
  const [ruleInfo, setRuleInfo] = useState(null);

  const loadRuleAdvice = async () => {
    try {
      const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      // Newest first: the server returns at most 1000 rows, and oldest-first would drop the latest ones
      const { data: newest, error } = await supabase
        .from('readings')
        .select('created_at, level_pct, distance_1, distance_2')
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(1000);
      if (error || !newest || newest.length === 0) {
        setRuleInfo({ empty: true });
        return;
      }
      const data = newest.slice().reverse();
      const last = data[data.length - 1];
      const level = parseFloat(last.level_pct) || 0;
      const tr = ruleTrend(data.map((r) => ({ t: new Date(r.created_at).getTime(), level: parseFloat(r.level_pct) })), level);
      setRuleInfo({
        empty: false,
        tr,
        sc: ruleSensorCheck(parseFloat(last.distance_1), parseFloat(last.distance_2)),
        adv: ruleAdvice(level, tr)
      });
    } catch (e) {
      setRuleInfo({ empty: true });
    }
  };

  useEffect(() => {
    loadRuleAdvice();
    const adviceTimer = setInterval(loadRuleAdvice, 60000);
    return () => clearInterval(adviceTimer);
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await refresh();
    await loadRuleAdvice();
    setRefreshing(false);
  };

  const confirmCommand = (type, title, effect) => {
    const now = telemetry.hasRealData
      ? `${isHardwareLive ? 'The' : 'OLD READING: the'} water level is ${telemetry.levelPct.toFixed(1)}% and the gate is ${telemetry.gatePercent}% open.`
      : 'The dam has not sent a reading.';
    const offline = isHardwareLive ? '' : '\n\nThe dam node is offline. It will run this command if it reconnects within 5 minutes.';
    Alert.alert(`${title}?`, `${now} ${effect}${offline}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: title, onPress: () => send(type, type === 'OPEN_20' ? 20 : 0) }
    ]);
  };

  const remainingM = Math.max(0, telemetry.totalHeightM - telemetry.depthM).toFixed(2);

  const timeStr = telemetry.updatedAt
    ? new Date(telemetry.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'Waiting';

  const isSensorFault = telemetry.hasRealData && (telemetry.alertState === 'SENSOR_FAULT' || telemetry.sensorAgreed === false);
  const mode = MODE_LOOK[telemetry.controlMode];

  const getBadgeConfig = () => {
    if (!isHardwareLive) {
      return { label: 'Node Offline', icon: '🔌', color: '#94A3B8', bg: 'rgba(148, 163, 184, 0.15)', border: '#64748B' };
    }
    switch (telemetry.alertState) {
      case 'PRE_WARNING':
        return { label: 'Pre-Warning', icon: '⚠️', color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.15)', border: '#F59E0B' };
      case 'CLEAR_AREA':
        return { label: 'Clear Area', icon: '⚠️', color: '#F97316', bg: 'rgba(249, 115, 22, 0.15)', border: '#F97316' };
      case 'DANGER':
        return { label: 'Danger', icon: '🚨', color: '#EF4444', bg: 'rgba(239, 68, 68, 0.2)', border: '#EF4444' };
      case 'SENSOR_FAULT':
        return { label: 'Sensor Fault', icon: '🔧', color: '#3B82F6', bg: 'rgba(59, 130, 246, 0.2)', border: '#3B82F6' };
      default:
        return { label: 'Normal', icon: '✓', color: '#10B981', bg: 'rgba(16, 185, 129, 0.15)', border: '#10B981' };
    }
  };
  const badge = getBadgeConfig();

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#38BDF8" />}
      showsVerticalScrollIndicator={false}
    >
      {/* Top Header Bar */}
      <View style={styles.topHeader}>
        <View style={styles.topHeaderLeft}>
          <SdasMark size={38} level={telemetry.levelPct} variant="operator" />
          <View style={{ marginLeft: 10 }}>
            <Text style={styles.dashboardTitle}>Operator Dashboard</Text>
            <Text style={{ color: '#64748B', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 }}>SDAS OPS</Text>
          </View>
        </View>

        <View style={styles.operatorAvatarWrapper}>
          <View style={styles.operatorAvatar}>
            <UserIcon size={18} color="#E2E8F0" />
          </View>
          <View style={styles.avatarOnlineDot} />
        </View>
      </View>

      {/* Sensor Fault / Both Sensors Failed Warning Banner */}
      {isSensorFault && (
        <View style={styles.faultBannerCard}>
          <Text style={styles.faultBannerIcon}>⚠️</Text>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.faultBannerTitle}>
              {telemetry.alertState === 'SENSOR_FAULT' ? 'Sensor fault' : 'The two sensors disagree'}
            </Text>
            <Text style={styles.faultBannerBody}>
              {telemetry.alertState === 'SENSOR_FAULT'
                ? 'The node cannot measure the water level. Check the dam in person, then check the sensor cables and 5 V power.'
                : 'The node uses the higher water level until they agree. Check the sensor cables.'}
            </Text>
          </View>
        </View>
      )}

      <FadeInView delay={0}>
        {/* Location Card */}
        <View style={styles.damSelectorCard}>
          <View style={styles.damSelectorLeft}>
            <MapPinIcon size={20} color="#00F0FF" />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.damName}>Tabbowa Dam (Puttalam)</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2 }}>
                <PulseDot color={isHardwareLive ? '#10B981' : '#EF4444'} size={7} active={isHardwareLive} style={{ marginRight: 6 }} />
                <Text style={[styles.damStatusSub, !isHardwareLive && { color: '#F87171' }]}>
                  {isHardwareLive
                    ? `Live Sync: ${timeStr}`
                    : (telemetry.hasRealData ? `Offline (Last: ${timeStr})` : 'Hardware Disconnected')}
                </Text>
              </View>
            </View>
          </View>
          <View style={[styles.damStatusBadge, { backgroundColor: badge.bg, borderColor: badge.border }]}>
            <Text style={[styles.damStatusBadgeText, { color: badge.color }]}>{badge.icon} {badge.label}</Text>
          </View>
        </View>
      </FadeInView>

      <FadeInView delay={80}>
        {/* Main Circular Gauge Card */}
        <View style={styles.gaugeCard}>
          <CircularGauge
            percentage={telemetry.levelPct}
            status={telemetry.alertState}
            theme="dark"
            size={rs.fit(210, 0.58, 0.28)}
            strokeWidth={rs.isSmall ? 12 : 15}
          />

          {/* 3-Metrics Row */}
          <View style={styles.metricsRow}>
            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>Total Height</Text>
              <Text style={styles.metricVal}>{telemetry.totalHeightM.toFixed(2)} m</Text>
            </View>

            <View style={styles.metricDivider} />

            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>Current Level</Text>
              <Text style={[styles.metricVal, { color: '#00F0FF' }]}>
                {telemetry.depthM.toFixed(2)} m
              </Text>
            </View>

            <View style={styles.metricDivider} />

            <View style={styles.metricItem}>
              <Text style={styles.metricLabel}>Remaining</Text>
              <Text style={styles.metricVal}>{remainingM} m</Text>
            </View>
          </View>
        </View>
      </FadeInView>

      <FadeInView delay={120}>
        {/* 6 / 24 hour level history with the stage lines */}
        <LevelChart theme="dark" />
      </FadeInView>

      <FadeInView delay={160}>
        {/* Gate Status & System Mode Side-by-Side Cards */}
        <View style={styles.statusCardsRow}>
          {/* Gate Status */}
          <View
            style={[
              styles.statusCard,
              { backgroundColor: telemetry.gatePercent > 0 ? '#451A03' : '#1E293B', borderColor: telemetry.gatePercent > 0 ? '#F59E0B' : '#334155' }
            ]}
          >
            <View style={[styles.statusIconCircle, { backgroundColor: telemetry.gatePercent > 0 ? 'rgba(245, 158, 11, 0.2)' : 'rgba(239, 68, 68, 0.15)' }]}>
              <SluiceGateIcon size={22} color={telemetry.gatePercent > 0 ? '#F59E0B' : '#EF4444'} />
            </View>
            <View style={{ marginLeft: 10 }}>
              <Text style={styles.statusCardLabel}>Gate Status</Text>
              <Text style={[styles.statusCardValue, { color: telemetry.gatePercent > 0 ? '#F59E0B' : '#EF4444' }]}>
                {telemetry.gatePercent > 0 ? `${telemetry.gatePercent}% Open` : 'Closed'}
              </Text>
            </View>
          </View>

          {/* System Mode */}
          <View
            style={[
              styles.statusCard,
              { backgroundColor: mode.bg, borderColor: mode.color }
            ]}
          >
            <View style={[styles.statusIconCircle, { backgroundColor: 'rgba(15, 23, 42, 0.5)' }]}>
              <GearSettingsIcon size={22} color={mode.color} />
            </View>
            <View style={{ marginLeft: 10 }}>
              <Text style={styles.statusCardLabel}>System Mode</Text>
              <Text style={[styles.statusCardValue, { color: mode.color }]}>
                {mode.label}
              </Text>
            </View>
          </View>
        </View>
      </FadeInView>

      <FadeInView delay={200}>
        {/* The two ultrasonic sensors: distance from the sensor down to the water */}
        <View style={styles.statusCardsRow}>
          {[telemetry.distance1, telemetry.distance2].map((cm, i) => {
            const ok = cm >= 2 && cm <= 55; // same valid range as ruleAdvisor.js
            return (
              <View key={i} style={[styles.statusCard, { backgroundColor: '#1E293B', borderColor: ok ? '#334155' : '#F87171' }]}>
                <View style={[styles.statusIconCircle, { backgroundColor: 'rgba(15, 23, 42, 0.5)' }]}>
                  <SensorIcon size={22} color={ok ? '#38BDF8' : '#F87171'} />
                </View>
                <View style={{ marginLeft: 10, flexShrink: 1 }}>
                  <Text style={styles.statusCardLabel}>Sensor {i + 1}</Text>
                  <Text style={[styles.statusCardValue, { color: ok ? '#E2E8F0' : '#F87171' }]}>{ok ? `${cm.toFixed(1)} cm` : 'No echo'}</Text>
                </View>
              </View>
            );
          })}
        </View>
      </FadeInView>

      <FadeInView delay={240}>
        {/* DHT22 Microclimate & Acoustic Compensation Telemetry Card (Zero fake values) */}
        <View style={styles.dhtCard}>
          <View style={styles.dhtHeaderRow}>
            <View style={styles.dhtTitleGroup}>
              <ThermometerIcon size={20} color="#F59E0B" />
              <Text style={styles.dhtCardTitle}>Air at the dam</Text>
            </View>
            <View style={styles.dhtLiveBadge}>
              <View style={[styles.dhtLiveDot, telemetry.temperature === null && { backgroundColor: '#94A3B8' }]} />
              <Text style={[styles.dhtLiveText, telemetry.temperature === null && { color: '#94A3B8' }]}>
                {telemetry.temperature !== null ? (isHardwareLive ? 'Live' : 'Last known') : 'No reading'}
              </Text>
            </View>
          </View>

          <View style={styles.dhtMetricsRow}>
            {/* Temperature */}
            <View style={styles.dhtMetricCol}>
              <Text style={styles.dhtMetricLabel}>Temperature</Text>
              <Text style={[styles.dhtMetricVal, { color: '#F59E0B' }]}>
                {telemetry.temperature !== null ? `${telemetry.temperature.toFixed(1)}°C` : '--'}
              </Text>
              <Text style={styles.dhtMetricSub}>Dam sensor</Text>
            </View>

            <View style={styles.dhtDivider} />

            {/* Humidity */}
            <View style={styles.dhtMetricCol}>
              <Text style={styles.dhtMetricLabel}>Humidity</Text>
              <Text style={[styles.dhtMetricVal, { color: '#00F0FF' }]}>
                {telemetry.humidity !== null ? `${telemetry.humidity.toFixed(1)}%` : '--'}
              </Text>
              <Text style={styles.dhtMetricSub}>Relative</Text>
            </View>

            <View style={styles.dhtDivider} />

            {/* Acoustic Speed of Sound */}
            <View style={styles.dhtMetricCol}>
              <Text style={styles.dhtMetricLabel}>Sound speed</Text>
              <Text style={[styles.dhtMetricVal, { color: '#10B981' }]}>
                {telemetry.temperature !== null ? `${(331.4 + 0.606 * telemetry.temperature).toFixed(1)} m/s` : '--'}
              </Text>
              <Text style={styles.dhtMetricSub}>For the sensors</Text>
            </View>
          </View>
        </View>
      </FadeInView>

      <FadeInView delay={320}>
        {/* Rule-Based Advice Card (advisory only) */}
        <View style={styles.adviceCard}>
          <Text style={styles.adviceTitle}>Advice</Text>
          <Text style={styles.adviceHint}>Advisory only · the ESP32 controls the gate</Text>
          {!ruleInfo || ruleInfo.empty ? (
            <Text style={styles.adviceSub}>No readings in the last 60 minutes.</Text>
          ) : (
            <>
              <View style={styles.adviceRow}>
                <Text style={styles.adviceLabel}>1-hour trend</Text>
                <Text style={styles.adviceValue}>
                  {ruleInfo.tr.ok ? `${ruleInfo.tr.projected.toFixed(1)}% · ${ruleInfo.tr.label}` : '--'}
                </Text>
              </View>
              <Text style={styles.adviceSub}>
                {ruleInfo.tr.ok
                  ? `${(ruleInfo.tr.rate * 60).toFixed(1)}% per hour${ruleInfo.tr.minutesToNext !== null ? ` · ${ruleInfo.tr.nextThreshold}% in ~${Math.round(ruleInfo.tr.minutesToNext)} min` : ''}`
                  : ruleInfo.tr.reason}
              </Text>
              <View style={styles.adviceRow}>
                <Text style={styles.adviceLabel}>Sensors</Text>
                <Text style={[styles.adviceValue, { color: ruleInfo.sc.level === 'ok' ? '#34D399' : ruleInfo.sc.level === 'bad' ? '#F87171' : '#FBBF24' }]}>
                  {ruleInfo.sc.verdict}
                </Text>
              </View>
              <View style={styles.adviceRow}>
                <Text style={styles.adviceLabel}>Action</Text>
                <Text style={styles.adviceValue}>{ruleInfo.adv.adviceStage.replace('_', ' ')}</Text>
              </View>
              <Text style={styles.adviceSub}>{ruleInfo.adv.text}</Text>
            </>
          )}
        </View>
      </FadeInView>

      <FadeInView delay={400}>
        {/* Quick Actions 2x2 Grid */}
        <View style={styles.quickActionsSection}>
          <Text style={styles.sectionHeader}>Quick Actions</Text>
          <CommandStatus watch={watch} busy={busy} />

          <View style={styles.actionGrid}>
            {/* Row 1 */}
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#10B981' }]}
              onPress={() => confirmCommand('OPEN_20', 'Open gate to 20%', 'Water will rise downstream. This position holds for 10 minutes.')}
              disabled={busy}
              activeOpacity={0.8}
            >
              <Text style={styles.actionBtnText}>↑ Open 20%</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#EF4444' }]}
              onPress={() => confirmCommand('CLOSE', 'Close gate', 'The gate will stop releasing water and stay closed for 10 minutes.')}
              disabled={busy}
              activeOpacity={0.8}
            >
              <Text style={styles.actionBtnText}>↓ Close Gate</Text>
            </TouchableOpacity>

            {/* Row 2 */}
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#F59E0B' }]}
              onPress={() => confirmCommand('MANUAL', 'Manual mode', 'For 10 minutes the gate will NOT open by itself if the water rises.')}
              disabled={busy}
              activeOpacity={0.8}
            >
              <Text style={styles.actionBtnText}>⚙ Manual Mode</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: '#0284C7' }]}
              onPress={() => confirmCommand('AUTO', 'Return to automatic', 'The node will move the gate by water level.')}
              disabled={busy}
              activeOpacity={0.8}
            >
              <Text style={styles.actionBtnText}>✓ Auto Mode</Text>
            </TouchableOpacity>
          </View>
        </View>
      </FadeInView>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  adviceCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.25)',
    padding: 16,
    marginBottom: 16
  },
  adviceTitle: { fontSize: 15, fontWeight: '800', color: '#E2E8F0' },
  adviceHint: { fontSize: 11, color: '#64748B', marginTop: 2, marginBottom: 10 },
  adviceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 },
  adviceLabel: { fontSize: 12, color: '#94A3B8' },
  adviceValue: { fontSize: 14, fontWeight: '700', color: '#E2E8F0', flexShrink: 1, textAlign: 'right' },
  adviceSub: { fontSize: 11.5, color: '#94A3B8', marginTop: 4, lineHeight: 16 },
  container: {
    flex: 1,
    backgroundColor: '#0B132B'
  },
  content: {
    padding: 18,
    paddingBottom: 40
  },
  topHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16
  },
  topHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  hamburgerBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12
  },
  dashboardTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.3
  },
  operatorAvatarWrapper: {
    position: 'relative'
  },
  operatorAvatar: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#1E293B',
    borderWidth: 1.5,
    borderColor: '#334155',
    alignItems: 'center',
    justifyContent: 'center'
  },
  avatarOnlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#10B981',
    borderWidth: 2,
    borderColor: '#0B132B'
  },
  faultBannerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#3B82F6',
    padding: 12,
    marginBottom: 16
  },
  faultBannerIcon: {
    fontSize: 22
  },
  faultBannerTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#60A5FA',
    marginBottom: 2
  },
  faultBannerBody: {
    fontSize: 11,
    color: '#BFDBFE',
    lineHeight: 15
  },
  damSelectorCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16
  },
  damSelectorLeft: {
    flex: 1,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'center'
  },
  damName: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  damStatusSub: {
    fontSize: 11,
    color: '#94A3B8',
    marginTop: 1
  },
  damStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#10B981',
    gap: 4
  },
  damStatusBadgeText: {
    color: '#10B981',
    fontSize: 12,
    fontWeight: '800'
  },
  gaugeCard: {
    backgroundColor: '#1E293B',
    borderRadius: 22,
    paddingVertical: 20,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 18,
    paddingTop: 16,
    paddingHorizontal: 14,
    borderTopWidth: 1,
    borderTopColor: '#334155'
  },
  metricItem: {
    flex: 1,
    alignItems: 'center'
  },
  metricLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
    marginBottom: 4
  },
  metricVal: {
    fontSize: 15,
    fontWeight: '800',
    color: '#FFFFFF'
  },
  metricDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#334155'
  },
  statusCardsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 18
  },
  statusCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1
  },
  statusIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  statusCardLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600'
  },
  statusCardValue: {
    fontSize: 14,
    fontWeight: '800',
    marginTop: 1
  },
  quickActionsSection: {
    marginBottom: 10
  },
  sectionHeader: {
    fontSize: 15,
    fontWeight: '700',
    color: '#E2E8F0',
    marginBottom: 12
  },
  actionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12
  },
  actionBtn: {
    width: '48%',
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3
  },
  actionBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800'
  },
  dhtCard: {
    backgroundColor: '#1E293B',
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 20
  },
  dhtHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  dhtTitleGroup: {
    flex: 1,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'center'
  },
  dhtCardTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '800',
    color: '#F8FAFC',
    marginLeft: 8,
    letterSpacing: -0.2
  },
  dhtLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#10B981',
    gap: 4
  },
  dhtLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981'
  },
  dhtLiveText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#10B981'
  },
  dhtMetricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#0F172A',
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: '#1E293B'
  },
  dhtMetricCol: {
    flex: 1,
    alignItems: 'center'
  },
  dhtMetricLabel: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
    marginBottom: 2
  },
  dhtMetricVal: {
    fontSize: 16,
    fontWeight: '900',
    marginBottom: 2
  },
  dhtMetricSub: {
    fontSize: 10,
    color: '#64748B',
    fontWeight: '600'
  },
  dhtDivider: {
    width: 1,
    height: 32,
    backgroundColor: '#334155'
  }
});
