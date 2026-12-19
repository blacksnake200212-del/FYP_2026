import React from 'react';
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useThemed } from './theme';
import { LANGUAGES } from './i18n';
import SdasMark from './brand/SdasMark';
import { FadeInView, PressableScale } from './brand/motion';

// Shown on the first start (to choose the language) and from the menu.
export default function WelcomeScreen({ t, onGetStarted, currentLang, onSelectLang }) {
  const { styles, c: tc, dark } = useThemed(lightStyles);
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={tc('#FFFFFF', 'bg')} />

      <ScrollView contentContainerStyle={styles.container} bounces={false} showsVerticalScrollIndicator={false}>
        <View style={styles.brandSection}>
          <SdasMark size={120} level={62} variant={dark ? 'public' : 'publicLight'} ripple />
          <Text style={[styles.appTitle, { marginTop: 14, letterSpacing: 4 }]}>SDAS</Text>
          <Text style={styles.appSubtitle}>{t.appName}</Text>
          <Text style={styles.mottoText}>{t.welcomeLine}</Text>
        </View>

        <FadeInView delay={150} style={styles.points}>
          {t.welcomePoints.map((point, i) => (
            <View key={point} style={styles.pointRow}>
              <Text style={styles.pointIcon}>{['💧', '🔔', '🛟'][i]}</Text>
              <Text style={styles.pointText}>{point}</Text>
            </View>
          ))}
        </FadeInView>

        <View style={styles.actionSection}>
          <Text style={styles.chooseText}>{t.chooseLanguage}</Text>
          <View style={styles.langSelectorRow}>
            {LANGUAGES.map((l) => (
              <TouchableOpacity
                key={l.code}
                accessibilityRole="button"
                accessibilityState={{ selected: currentLang === l.code }}
                style={[styles.langChip, currentLang === l.code && styles.langChipActive]}
                onPress={() => onSelectLang(l.code)}
              >
                <Text style={[styles.langText, currentLang === l.code && styles.langTextActive]}>{l.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <PressableScale style={styles.getStartedButton} onPress={onGetStarted}>
            <Text style={styles.getStartedText}>{t.start}</Text>
          </PressableScale>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF'
  },
  container: {
    flexGrow: 1,
    paddingHorizontal: 24,
    justifyContent: 'space-between',
    paddingVertical: 20
  },
  brandSection: {
    alignItems: 'center',
    marginTop: 10
  },
  appTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.5
  },
  appSubtitle: {
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '600',
    color: '#0284C7',
    marginTop: 2
  },
  mottoText: {
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '500',
    color: '#64748B',
    marginTop: 6
  },
  points: {
    marginVertical: 20,
    padding: 16,
    borderRadius: 20,
    backgroundColor: '#F0F9FF',
    gap: 14
  },
  pointRow: { flexDirection: 'row', alignItems: 'center' },
  pointIcon: { fontSize: 22, marginRight: 12 },
  pointText: { flex: 1, fontSize: 15, lineHeight: 21, fontWeight: '600', color: '#0F172A' },
  chooseText: { fontSize: 13, fontWeight: '700', color: '#475569', textAlign: 'center', marginBottom: 10 },
  actionSection: {
    width: '100%',
    paddingBottom: 10
  },
  getStartedButton: {
    backgroundColor: '#0284C7',
    borderRadius: 24,
    paddingVertical: 16,
    alignItems: 'center',
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
    marginBottom: 20
  },
  getStartedText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700'
  },
  langSelectorRow: {
    marginBottom: 20,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10
  },
  langChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 16,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  langChipActive: {
    backgroundColor: '#E0F2FE',
    borderColor: '#0284C7'
  },
  langText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#64748B'
  },
  langTextActive: {
    color: '#0284C7',
    fontWeight: '700'
  }
});
