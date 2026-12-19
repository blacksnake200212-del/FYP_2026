// Water level history for 24 hours, 7 days or 30 days, with the exact highest and lowest reading.
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowLeftIcon } from '../Icons';
import LevelChart from '../LevelChart';

const DAM_HEIGHT_M = 3.0;
const metres = (pct) => ((pct / 100) * DAM_HEIGHT_M).toFixed(2);
const when = (t) => new Date(t).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function StatCard({ label, point, color }) {
  return (
    <View style={styles.summaryCard}>
      <View style={{ flexShrink: 1 }}>
        <Text style={styles.summaryLabel}>{label}</Text>
        <Text style={styles.summarySub}>{point ? when(point.t) : 'No readings in this period'}</Text>
      </View>
      <Text style={[styles.summaryValue, { color }]}>
        {point ? `${metres(point.v)} m ` : '--'}
        {point ? <Text style={styles.summaryPct}>({point.v.toFixed(1)}%)</Text> : null}
      </Text>
    </View>
  );
}

export default function HistoryInsightsScreen({ onBack }) {
  const [history, setHistory] = useState(null);

  return (
    <View style={styles.safeArea}>
      <View style={styles.header}>
        {onBack ? (
          <TouchableOpacity style={styles.backButton} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
            <ArrowLeftIcon size={22} color="#FFFFFF" />
          </TouchableOpacity>
        ) : <View style={{ width: 40 }} />}
        <Text style={styles.headerTitle}>Water Level History</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <LevelChart theme="dark" height={250} ranges={[24, 168, 720]} onData={setHistory} labels={{ title: 'Level' }} />
        <View style={styles.statsContainer}>
          <StatCard label="Latest" point={history && history.last} color="#38BDF8" />
          <StatCard label="Highest" point={history && history.high} color="#F87171" />
          <StatCard label="Lowest" point={history && history.low} color="#34D399" />
        </View>
        <Text style={styles.note}>
          Touch the chart to read a value. Gaps mean the dam sent no good reading. The highest and lowest use every reading in the period.
        </Text>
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
  scrollContent: { padding: 18, paddingBottom: 40 },
  statsContainer: { gap: 12 },
  summaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1E293B',
    borderRadius: 16,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderWidth: 1,
    borderColor: '#334155'
  },
  summaryLabel: { fontSize: 14, fontWeight: '700', color: '#FFFFFF' },
  summarySub: { fontSize: 12, color: '#94A3B8', marginTop: 2 },
  summaryValue: { fontSize: 17, fontWeight: '800' },
  summaryPct: { fontSize: 13, fontWeight: '600', color: '#94A3B8' },
  note: { fontSize: 12, color: '#94A3B8', marginTop: 16, lineHeight: 18 }
});
