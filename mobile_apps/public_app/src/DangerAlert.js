// Full-screen DANGER alert. Opens when LIVE data enters the DANGER stage (85%+), vibrates
// until the person taps "I am safe", and offers one-tap call to 117 and the Stay Safe screen.
// It opens again only after the dam has left DANGER and entered it again.
import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Modal, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { STAGE_STEPS } from './safetyInfo';
import { callNumber } from './EvacuationScreen';

const PATTERN = [0, 700, 500, 700, 500, 700, 1500];

export default function DangerAlert({ visible, waterLevel = 0, gatePercent = 0, onSafe, onOpenSafety }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!visible) return undefined;
    Vibration.vibrate(PATTERN, true);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true })
      ])
    );
    loop.start();
    return () => { loop.stop(); Vibration.cancel(); };
  }, [visible]);

  const close = (fn) => { Vibration.cancel(); if (fn) fn(); };

  return (
    <Modal visible={visible} animationType="fade" statusBarTranslucent onRequestClose={() => close(onSafe)}>
      <StatusBar barStyle="light-content" backgroundColor="#7F1D1D" />
      <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.flash, { opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] }) }]} />

        <ScrollView contentContainerStyle={styles.scroll} bounces={false}>
        <Animated.Text style={[styles.icon, { transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.15] }) }] }]}>
          🚨
        </Animated.Text>
        <Text style={styles.title}>DANGER</Text>
        <Text style={styles.subtitle}>Tabbowa Dam is at {Math.round(waterLevel)}%{gatePercent ? `  •  gate ${gatePercent}% open` : ''}</Text>

        <View style={styles.stepsCard}>
          {STAGE_STEPS.DANGER.map((s, i) => (
            <View key={s} style={styles.stepRow}>
              <Text style={styles.stepNum}>{i + 1}</Text>
              <Text style={styles.stepText}>{s}</Text>
            </View>
          ))}
        </View>

        <TouchableOpacity style={styles.callBtn} onPress={() => callNumber('117')} activeOpacity={0.85}>
          <Text style={styles.callText}>📞  Call 117 (DMC)</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.infoBtn} onPress={() => close(onOpenSafety)} activeOpacity={0.85}>
          <Text style={styles.infoText}>Where to go & what to take</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.safeBtn} onPress={() => close(onSafe)} activeOpacity={0.85}>
          <Text style={styles.safeText}>I am safe  •  stop alarm</Text>
        </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#B91C1C' },
  scroll: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingVertical: 20 },
  flash: { backgroundColor: '#FFFFFF' },
  icon: { fontSize: 64 },
  title: { color: '#FFFFFF', fontSize: 46, fontWeight: '900', letterSpacing: 4, marginTop: 6 },
  subtitle: { color: '#FEE2E2', fontSize: 16, fontWeight: '700', marginTop: 4, marginBottom: 18, textAlign: 'center' },
  stepsCard: { alignSelf: 'stretch', backgroundColor: 'rgba(127, 29, 29, 0.55)', borderRadius: 16, padding: 16, marginBottom: 18 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', marginVertical: 5 },
  stepNum: { color: '#7F1D1D', backgroundColor: '#FFFFFF', width: 24, height: 24, borderRadius: 12, textAlign: 'center', fontWeight: '900', lineHeight: 24, marginRight: 10, overflow: 'hidden' },
  stepText: { flex: 1, color: '#FFFFFF', fontSize: 16, fontWeight: '700', lineHeight: 22 },
  callBtn: { alignSelf: 'stretch', backgroundColor: '#FFFFFF', borderRadius: 14, paddingVertical: 16, alignItems: 'center' },
  callText: { color: '#B91C1C', fontSize: 18, fontWeight: '900' },
  infoBtn: { alignSelf: 'stretch', borderRadius: 14, borderWidth: 2, borderColor: '#FFFFFF', paddingVertical: 14, alignItems: 'center', marginTop: 10 },
  infoText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  safeBtn: { marginTop: 16, padding: 10 },
  safeText: { color: '#FECACA', fontSize: 14, fontWeight: '700', textDecorationLine: 'underline' }
});
