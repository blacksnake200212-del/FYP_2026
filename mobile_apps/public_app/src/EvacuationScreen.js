// "Stay Safe": what to do now, one-tap emergency calls, safe places with directions,
// emergency bag checklist. Works offline (everything except the map links is in the app).
import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useThemed } from './theme';
import { FadeInView, PressableScale } from './brand/motion';
import { EMERGENCY_NUMBERS, SAFE_PLACES, STAGE_STEPS, GO_BAG, BEFORE_LEAVING } from './safetyInfo';
import { calculateDistanceKm } from './locationService';

const STAGE_UI = {
  NORMAL: { title: 'Normal', color: '#16A34A', bg: '#DCFCE7' },
  PRE_WARNING: { title: 'Pre-Warning', color: '#CA8A04', bg: '#FEF3C7' },
  CLEAR_AREA: { title: 'Clear Area', color: '#EA580C', bg: '#FFEDD5' },
  DANGER: { title: 'DANGER', color: '#DC2626', bg: '#FEE2E2' },
  SENSOR_FAULT: { title: 'Sensor fault', color: '#2563EB', bg: '#EFF6FF' }
};

export function callNumber(number) {
  Linking.openURL(`tel:${number}`).catch(() => {});
}

function openDirections(lat, lon) {
  Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}&travelmode=walking`).catch(() => {});
}

export default function EvacuationScreen({ alertKey = 'NORMAL', waterLevel = 0, isLive = false, onBack }) {
  const { styles, c, dark } = useThemed(lightStyles);
  const [places, setPlaces] = useState(SAFE_PLACES.map((p) => ({ ...p, km: null })));
  const [checked, setChecked] = useState({});
  const stage = STAGE_UI[alertKey] ? alertKey : 'NORMAL';
  const ui = STAGE_UI[stage];

  // Sort safe places by distance when location permission is already given (never asks here).
  useEffect(() => {
    if (!SAFE_PLACES.length) return;
    (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted) return;
        const pos = await Location.getLastKnownPositionAsync();
        if (!pos) return;
        const { latitude, longitude } = pos.coords;
        setPlaces(
          SAFE_PLACES.map((p) => ({ ...p, km: calculateDistanceKm(latitude, longitude, p.latitude, p.longitude) }))
            .sort((a, b) => a.km - b.km)
        );
      } catch (e) {
        // distances are optional
      }
    })();
  }, []);

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={c('#F8FAFC', 'bg')} />
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Text style={styles.backArrow}>←</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Stay Safe</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* What to do now */}
        <FadeInView>
          <View style={[styles.stageCard, { backgroundColor: c(ui.bg, 'bg'), borderColor: ui.color }]}>
            <Text style={[styles.stageLabel, { color: ui.color }]}>
              {isLive ? `NOW: ${ui.title}  •  ${Math.round(waterLevel)}%` : `LAST KNOWN: ${ui.title}  •  not live`}
            </Text>
            {STAGE_STEPS[stage].map((s) => (
              <View key={s} style={styles.stepRow}>
                <Text style={[styles.stepDot, { color: ui.color }]}>●</Text>
                <Text style={styles.stepText}>{s}</Text>
              </View>
            ))}
          </View>
        </FadeInView>

        {/* Emergency calls */}
        <FadeInView delay={80}>
          <Text style={styles.section}>Emergency calls</Text>
          <View style={styles.callGrid}>
            {EMERGENCY_NUMBERS.map((e) => (
              <PressableScale key={e.number} containerStyle={styles.callCell} style={styles.callBtn} onPress={() => callNumber(e.number)}>
                <Text style={styles.callIcon}>{e.icon}</Text>
                <Text style={styles.callNumber}>{e.number}</Text>
                <Text style={styles.callName} numberOfLines={2}>{e.name}</Text>
              </PressableScale>
            ))}
          </View>
        </FadeInView>

        {/* Safe places */}
        <FadeInView delay={160}>
          <Text style={styles.section}>Safe places</Text>
          {places.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardText}>
                Safe places have not been added to the app yet. Listen to your Grama Niladhari and the DMC for the
                evacuation centre. Go to higher ground away from the river.
              </Text>
              <TouchableOpacity
                style={styles.mapBtn}
                onPress={() => Linking.openURL('https://www.google.com/maps/search/school+OR+temple+near+me').catch(() => {})}
              >
                <Text style={styles.mapBtnText}>Find nearby schools & temples on the map ↗</Text>
              </TouchableOpacity>
            </View>
          ) : (
            places.map((p) => (
              <View key={p.name} style={styles.placeRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.placeName}>{p.name}</Text>
                  <Text style={styles.placeNote}>{[p.note, p.km != null ? `${p.km} km away` : null].filter(Boolean).join('  •  ')}</Text>
                </View>
                <TouchableOpacity style={styles.goBtn} onPress={() => openDirections(p.latitude, p.longitude)}>
                  <Text style={styles.goBtnText}>Go ↗</Text>
                </TouchableOpacity>
              </View>
            ))
          )}
        </FadeInView>

        {/* Emergency bag */}
        <FadeInView delay={240}>
          <Text style={styles.section}>Emergency bag (tap to tick)</Text>
          <View style={styles.card}>
            {GO_BAG.map((item) => (
              <TouchableOpacity key={item} style={styles.checkRow} onPress={() => setChecked((p) => ({ ...p, [item]: !p[item] }))}>
                <View style={[styles.checkBox, checked[item] && styles.checkBoxOn]}>
                  {checked[item] && <Text style={styles.checkMark}>✓</Text>}
                </View>
                <Text style={[styles.cardText, checked[item] && styles.checkedText]}>{item}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.section}>Before you leave home</Text>
          <View style={styles.card}>
            {BEFORE_LEAVING.map((s) => (
              <View key={s} style={styles.stepRow}>
                <Text style={[styles.stepDot, { color: c('#0284C7') }]}>●</Text>
                <Text style={styles.cardText}>{s}</Text>
              </View>
            ))}
          </View>
        </FadeInView>
      </ScrollView>
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  backBtn: { padding: 6, marginRight: 8 },
  backArrow: { fontSize: 22, fontWeight: '700', color: '#0F172A' },
  headerTitle: { fontSize: 19, fontWeight: '800', color: '#0F172A' },
  content: { padding: 16, paddingBottom: 40 },

  stageCard: { borderRadius: 16, borderWidth: 2, padding: 16, marginBottom: 6 },
  stageLabel: { fontSize: 13, fontWeight: '900', letterSpacing: 0.6, marginBottom: 8 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6 },
  stepDot: { fontSize: 10, marginRight: 8, marginTop: 4 },
  stepText: { flex: 1, fontSize: 15, fontWeight: '600', color: '#0F172A', lineHeight: 21 },

  section: { fontSize: 13, fontWeight: '800', color: '#475569', letterSpacing: 0.4, marginTop: 18, marginBottom: 8, textTransform: 'uppercase' },
  callGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  callCell: { width: '50%', padding: 5 },
  callBtn: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14, alignItems: 'center' },
  callIcon: { fontSize: 24 },
  callNumber: { fontSize: 24, fontWeight: '900', color: '#DC2626', marginTop: 2 },
  callName: { fontSize: 12, color: '#475569', textAlign: 'center', marginTop: 2 },

  card: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14 },
  cardText: { flex: 1, fontSize: 14, color: '#334155', lineHeight: 20 },
  mapBtn: { marginTop: 12, backgroundColor: '#EFF6FF', borderRadius: 10, paddingVertical: 10, alignItems: 'center' },
  mapBtnText: { color: '#2563EB', fontWeight: '700', fontSize: 13 },
  placeRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: '#E2E8F0', padding: 14, marginBottom: 8 },
  placeName: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  placeNote: { fontSize: 12, color: '#64748B', marginTop: 2 },
  goBtn: { backgroundColor: '#0284C7', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  goBtnText: { color: '#FFFFFF', fontWeight: '800' },

  checkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7 },
  checkBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: '#CBD5E1', marginRight: 10, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: '#16A34A', borderColor: '#16A34A' },
  checkMark: { color: '#FFFFFF', fontWeight: '900', fontSize: 13 },
  checkedText: { textDecorationLine: 'line-through', color: '#94A3B8' }
});
