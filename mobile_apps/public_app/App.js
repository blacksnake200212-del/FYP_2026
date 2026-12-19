import React, { useEffect, useRef, useState } from 'react';
import { BackHandler, Modal, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, useColorScheme, View } from 'react-native';
import { SafeAreaView, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  WeatherCloudSunIcon,
  ReportFloodIcon,
  CommunityIcon,
  HomeIcon,
  BellAlertIcon,
  ChatBubbleIcon,
  MapPinIcon,
  HamburgerIcon,
  MoreHorizontalIcon,
  CheckIcon,
  AlertTriangleIcon,
  InfoCircleIcon
} from './src/Icons';

import { LANGUAGES, translations } from './src/i18n';
import useDamStatus, { FULL_HEIGHT_M } from './src/useDamStatus';
import CircularGauge from './src/CircularGauge';
import WelcomeScreen from './src/WelcomeScreen';
import WeatherScreen from './src/WeatherScreen';
import { fetchPuttalamWeather } from './src/weatherService';
import { registerForPushNotificationsAsync, showStageNotification } from './src/notificationService';
import NotificationsScreen from './src/NotificationsScreen';
import ChatScreen from './src/ChatScreen';
import LanguageScreen from './src/LanguageScreen';
import CommunityHubScreen from './src/CommunityHubScreen';
import ReportFloodScreen from './src/ReportFloodScreen';
import { supabase } from './src/supabaseClient';
import UpdateBanner from './src/UpdateBanner';
import { checkAppVersion, APP_VERSION } from './src/updateService';
import AnimatedSplash from './src/brand/AnimatedSplash';
import SdasMark from './src/brand/SdasMark';
import { FadeInView, PressableScale, PulseDot, TabItem } from './src/brand/motion';
import { ThemeContext, useThemed } from './src/theme';
import { useResponsive, MAX_CONTENT_WIDTH } from './src/brand/responsive';
import LevelChart from './src/LevelChart';
import EvacuationScreen from './src/EvacuationScreen';
import DangerAlert from './src/DangerAlert';

const THEME_KEY = 'sdas_theme_mode';        // 'light' | 'dark' | 'system'
const LANG_KEY = 'sdas_language';           // 'en' | 'si' | 'ta'; not saved yet = first start

// Theme wrapper: keeps the chosen mode (saved on the phone) and gives it to every screen.
export default function PublicApp() {
  const system = useColorScheme();
  const [mode, setModeState] = useState('light');
  useEffect(() => {
    AsyncStorage.getItem(THEME_KEY).then((m) => { if (m === 'light' || m === 'dark' || m === 'system') setModeState(m); }).catch(() => {});
  }, []);
  const setMode = (m) => { setModeState(m); AsyncStorage.setItem(THEME_KEY, m).catch(() => {}); };
  const dark = mode === 'dark' || (mode === 'system' && system === 'dark');
  return (
    <SafeAreaProvider>
      <ThemeContext.Provider value={{ dark, mode, setMode }}>
        {/* On tablets the app is a centred column; on phones it fills the screen */}
        <View style={{ flex: 1, backgroundColor: dark ? '#020617' : '#E2E8F0' }}>
          <View style={{ flex: 1, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}>
            <PublicAppMain />
          </View>
        </View>
      </ThemeContext.Provider>
    </SafeAreaProvider>
  );
}

const STAGE_LOOK = {
  NORMAL: { bg: '#DCFCE7', border: '#BBF7D0', text: '#15803D', Icon: CheckIcon },
  PRE_WARNING: { bg: '#FEF3C7', border: '#FDE68A', text: '#B45309', Icon: InfoCircleIcon },
  CLEAR_AREA: { bg: '#FFEDD5', border: '#FED7AA', text: '#C2410C', Icon: AlertTriangleIcon },
  DANGER: { bg: '#FEE2E2', border: '#FECACA', text: '#DC2626', Icon: AlertTriangleIcon },
  SENSOR_FAULT: { bg: '#EFF6FF', border: '#93C5FD', text: '#1D4ED8', Icon: AlertTriangleIcon },
  CONNECTING: { bg: '#F1F5F9', border: '#E2E8F0', text: '#475569', Icon: InfoCircleIcon },
  NOT_LIVE: { bg: '#FEF3C7', border: '#FDE68A', text: '#B45309', Icon: AlertTriangleIcon }
};

function agoText(ageMs, t) {
  const min = Math.max(0, Math.round(ageMs / 60000));
  if (min < 60) return t.minAgo(min);
  if (min < 48 * 60) return t.hoursAgo(Math.round(min / 60));
  return t.daysAgo(Math.round(min / 1440));
}

// What the status card says. A stage is shown as current only while the reading is live.
export function statusCard(dam, t) {
  if (dam.loading) return { look: 'CONNECTING', title: t.connecting, sub: t.connectingSub };
  if (!dam.isLive) {
    return {
      look: 'NOT_LIVE',
      title: dam.failed ? t.noInternet : t.damSilent,
      sub: dam.hasReading ? t.lastKnown(Math.round(dam.level), t.stage[dam.stage], agoText(dam.ageMs, t)) : t.noReading,
      retry: true
    };
  }
  return { look: dam.stage, title: t.stage[dam.stage], sub: t.stageSub[dam.stage] };
}

const TABS = [
  ['HOME', 'home', HomeIcon],
  ['COMMUNITY', 'community', CommunityIcon],
  ['WEATHER', 'weather', WeatherCloudSunIcon],
  ['NOTIFICATIONS', 'alerts', BellAlertIcon],
  ['MORE', 'more', MoreHorizontalIcon]
];

function PublicAppMain() {
  const { styles, c: tc, dark, mode, setMode } = useThemed(lightStyles);
  const insets = useSafeAreaInsets();
  const rs = useResponsive();
  const dam = useDamStatus();

  const [lang, setLangState] = useState(null); // null until the saved language has been read
  const t = translations[lang] || translations.en;
  const langRef = useRef('en');
  langRef.current = lang || 'en';

  // HOME, WELCOME, WEATHER, NOTIFICATIONS, CHAT, LANGUAGE, SAFETY, REPORT_FLOOD, COMMUNITY
  const [screen, setScreen] = useState('HOME');
  const [showMenu, setShowMenu] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  const [weather, setWeather] = useState(null); // null = not loaded / no internet
  const [updateInfo, setUpdateInfo] = useState(null);

  // Full-screen DANGER alert: opens once each time LIVE data enters DANGER
  const [dangerOpen, setDangerOpen] = useState(false);
  const dangerShown = useRef(false);

  const setLang = (code) => {
    setLangState(code);
    AsyncStorage.setItem(LANG_KEY, code).catch(() => {});
  };

  useEffect(() => {
    AsyncStorage.getItem(LANG_KEY)
      .catch(() => null)
      .then((saved) => {
        if (translations[saved]) {
          setLangState(saved);
        } else {
          setLangState('en');
          setScreen('WELCOME'); // first start: choose the language
        }
      });
    const checkUpdate = () => checkAppVersion('public_app', APP_VERSION).then(setUpdateInfo).catch(() => {});
    checkUpdate();
    const loadWeather = () => fetchPuttalamWeather().then((w) => { if (w) setWeather(w); });
    loadWeather();
    const weatherTimer = setInterval(loadWeather, 15 * 60 * 1000);

    // A phone notification for every new alert row (stage change, operator alert, all clear)
    const alertChannel = supabase
      .channel('public-app-stage-alerts')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, (payload) => {
        if (payload?.new) showStageNotification(payload.new, translations[langRef.current]);
      })
      .subscribe();
    return () => {
      clearInterval(weatherTimer);
      supabase.removeChannel(alertChannel);
    };
  }, []);

  const langReady = lang !== null;
  useEffect(() => {
    if (langReady) registerForPushNotificationsAsync(langRef.current).catch(() => {});
  }, [langReady]);

  useEffect(() => {
    if (!dam.isLive) return; // silence does not mean that the danger is over
    if (dam.stage === 'DANGER' && !dangerShown.current) {
      dangerShown.current = true;
      setDangerOpen(true);
    }
    if (dam.stage !== 'DANGER') dangerShown.current = false;
  }, [dam.stage, dam.isLive]);

  // The Android back button closes a screen instead of leaving the app
  useEffect(() => {
    if (screen === 'HOME') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setScreen('HOME'); return true; });
    return () => sub.remove();
  }, [screen]);

  if (showSplash || !langReady) {
    return <AnimatedSplash variant="public" onFinish={() => setShowSplash(false)} />;
  }

  const goHome = () => setScreen('HOME');
  const open = (name) => {
    setShowMenu(false);
    setScreen(name);
  };

  const dangerAlert = (
    <DangerAlert
      t={t}
      visible={dangerOpen}
      waterLevel={dam.level}
      gatePercent={dam.gate}
      onSafe={() => setDangerOpen(false)}
      onOpenSafety={() => { setDangerOpen(false); setScreen('SAFETY'); }}
    />
  );

  const otherScreen = {
    WELCOME: () => <WelcomeScreen t={t} currentLang={lang} onSelectLang={setLang} onGetStarted={() => { setLang(lang); goHome(); }} />,
    WEATHER: () => <WeatherScreen t={t} weather={weather} dam={dam} onBack={goHome} />,
    NOTIFICATIONS: () => <NotificationsScreen t={t} onBack={goHome} />,
    CHAT: () => <ChatScreen t={t} dam={dam} weather={weather} onBack={goHome} />,
    LANGUAGE: () => <LanguageScreen t={t} currentLang={lang} onSelectLanguage={setLang} onBack={goHome} />,
    SAFETY: () => <EvacuationScreen t={t} alertKey={dam.stage} waterLevel={dam.level} isLive={dam.isLive} onBack={goHome} />,
    REPORT_FLOOD: () => <ReportFloodScreen t={t} onReportSubmitted={goHome} onBack={goHome} />,
    COMMUNITY: () => <CommunityHubScreen t={t} onBack={goHome} />
  }[screen];

  if (otherScreen) {
    return (
      <>
        {otherScreen()}
        {dangerAlert}
      </>
    );
  }

  const status = statusCard(dam, t);
  const look = STAGE_LOOK[status.look] || STAGE_LOOK.SENSOR_FAULT;
  const readTime = dam.readAt ? dam.readAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
  const inDanger = dam.isLive && dam.stage === 'DANGER';
  const gaugeNote = !dam.hasReading ? null : !dam.isLive ? t.notLiveNote : dam.stage === 'SENSOR_FAULT' ? t.faultNote : null;

  const stats = [
    [t.currentLevel, dam.hasReading ? `${dam.levelM.toFixed(2)} m` : '--'],
    [t.spaceLeft, dam.hasReading ? `${Math.max(0, FULL_HEIGHT_M - dam.levelM).toFixed(2)} m` : '--'],
    [t.gate, !dam.hasReading ? '--' : dam.gate > 0 ? `${dam.gate}%` : t.gateClosed]
  ];

  const menu = [
    ['REPORT_FLOOD', t.menuReport, <ReportFloodIcon size={22} color={tc('#EF4444')} />],
    ['COMMUNITY', t.menuHub, <CommunityIcon size={22} color={tc('#0284C7')} />],
    ['CHAT', t.askAssistant, <ChatBubbleIcon size={22} color={tc('#0284C7')} />],
    ['SAFETY', t.menuSafe, <Text style={{ fontSize: 20 }}>🛟</Text>],
    ['LANGUAGE', `${t.language}: ${LANGUAGES.find((l) => l.code === lang).label}`, <Text style={{ fontSize: 20 }}>🌐</Text>],
    ['WELCOME', t.welcomeScreen, <Text style={{ fontSize: 20 }}>👋</Text>]
  ];

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={tc('#FFFFFF', 'bg')} />

      <UpdateBanner updateInfo={updateInfo} />

      <View style={styles.header}>
        <TouchableOpacity style={styles.headerIconButton} onPress={() => setShowMenu(true)} activeOpacity={0.7} accessibilityLabel={t.menu}>
          <HamburgerIcon size={24} color={tc('#0F172A')} />
        </TouchableOpacity>

        <View style={[styles.headerCenter, { flex: 1, paddingHorizontal: 8 }]}>
          <View style={styles.headerBrandRow}>
            <SdasMark size={34} level={dam.level} variant={dark ? 'public' : 'publicLight'} />
            <View style={{ marginLeft: 8, flexShrink: 1 }}>
              <Text style={styles.headerTitle}>SDAS</Text>
              <Text style={styles.headerSubtitle} numberOfLines={1} adjustsFontSizeToFit>{t.appName}</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity style={styles.headerIconButton} onPress={() => open('NOTIFICATIONS')} activeOpacity={0.7} accessibilityLabel={t.alerts}>
          <BellAlertIcon size={22} color={tc('#0F172A')} />
          {dam.isLive && dam.stage !== 'NORMAL' && <View style={styles.bellBadge} />}
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.topLocationRow}>
          <View style={styles.locationChip}>
            <MapPinIcon size={16} color={tc('#0284C7')} />
            <Text style={styles.locationText} numberOfLines={1}>{t.damName}</Text>
          </View>

          <View style={[styles.liveSyncBadge, !dam.isLive && { backgroundColor: tc('#FEF3C7', 'bg'), borderColor: tc('#FDE68A', 'border') }]}>
            <PulseDot color={dam.isLive ? tc('#16A34A') : tc('#B45309')} size={7} active={dam.isLive} style={{ marginRight: 6 }} />
            <Text style={[styles.liveSyncText, !dam.isLive && { color: tc('#B45309') }]}>
              {dam.loading ? t.connecting : dam.isLive ? `${t.live} ${readTime}` : t.notLive}
            </Text>
          </View>
        </View>

        {/* Not animated: the status must be readable at once */}
        <View style={[styles.statusCard, { backgroundColor: tc(look.bg, 'bg'), borderColor: tc(look.border, 'border') }]} accessibilityLiveRegion="polite">
          <View style={styles.statusLeft}>
            <look.Icon size={18} color={tc(look.text)} />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={[styles.statusTitle, { color: tc(look.text) }]}>{status.title}</Text>
              <Text style={styles.statusSub}>{status.sub}</Text>
              {status.retry && (
                <TouchableOpacity onPress={dam.refresh} style={styles.retryBtn} activeOpacity={0.8}>
                  <Text style={styles.retryText}>↻ {t.tryAgain}</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>

        {/* What to do now, emergency calls, safe places */}
        <FadeInView delay={60}>
          <PressableScale style={[styles.safetyCard, inDanger && styles.safetyCardDanger]} onPress={() => open('SAFETY')}>
            <Text style={styles.safetyIcon}>🛟</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.safetyTitle, inDanger && { color: '#FFFFFF' }]}>{t.staySafe}</Text>
              <Text style={[styles.safetySub, inDanger && { color: '#FEE2E2' }]}>{t.staySafeSub}</Text>
            </View>
            <Text style={[styles.weatherChevron, inDanger && { color: '#FFFFFF' }]}>›</Text>
          </PressableScale>
        </FadeInView>

        <FadeInView delay={120}>
          <View style={[styles.gaugeCard, !dam.isLive && { opacity: 0.6 }]}>
            <CircularGauge
              label={t.waterLevel}
              percentage={dam.level}
              status={dam.stage || 'NORMAL'}
              theme={dark ? 'dark' : 'light'}
              size={rs.fit(230, 0.62, 0.3)}
              strokeWidth={rs.isSmall ? 13 : 16}
            />
          </View>
          {gaugeNote && <Text style={styles.gaugeNote}>{gaugeNote}</Text>}
        </FadeInView>

        <FadeInView delay={180}>
          <View style={styles.statsRowCard}>
            {stats.map(([label, value], i) => (
              <React.Fragment key={label}>
                {i > 0 && <View style={styles.statDivider} />}
                <View style={styles.statColumn}>
                  <Text style={styles.statLabel}>{label}</Text>
                  <Text style={styles.statValue}>{value}</Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </FadeInView>

        <FadeInView delay={240}>
          <LevelChart theme={dark ? 'dark' : 'light'} labels={t.chart} />
        </FadeInView>

        <FadeInView delay={300}>
          <TouchableOpacity style={styles.weatherCard} onPress={() => open('WEATHER')} activeOpacity={0.85}>
            <View style={styles.weatherLeft}>
              <WeatherCloudSunIcon size={38} color={tc('#F59E0B')} />
              <View style={{ marginLeft: 14, flex: 1 }}>
                <Text style={styles.weatherTitle}>{t.damWeather}</Text>
                <Text style={styles.weatherSub}>
                  {weather && weather.condition ? t.condition[weather.condition] : t.noWeather}
                  {weather && weather.rainChancePct !== null ? `  •  ${t.rainChance}: ${weather.rainChancePct}%` : ''}
                </Text>
                <Text style={styles.weatherMetrics}>
                  {dam.damTemp !== null
                    ? `${t.temperature} ${dam.damTemp}°C  •  ${t.humidity} ${dam.damHumidity}%`
                    : t.sensorNone}
                </Text>
              </View>
            </View>
            <Text style={styles.weatherChevron}>›</Text>
          </TouchableOpacity>
        </FadeInView>

        <FadeInView delay={360}>
          <View style={styles.communityHubCard}>
            <View style={styles.commHubHeader}>
              <View style={styles.commHubTitleRow}>
                <CommunityIcon size={20} color={tc('#0284C7')} />
                <Text style={styles.commHubTitle}>{t.hubTitle}</Text>
              </View>
            </View>
            <Text style={styles.commHubDesc}>{t.hubDesc}</Text>
            <View style={styles.commHubButtons}>
              <PressableScale containerStyle={{ flex: 1 }} style={styles.commReportBtn} onPress={() => open('REPORT_FLOOD')}>
                <ReportFloodIcon size={18} color="#FFFFFF" />
                <Text style={styles.commReportBtnText}>{t.reportFlood}</Text>
              </PressableScale>
              <TouchableOpacity style={styles.commFeedBtn} onPress={() => open('COMMUNITY')} activeOpacity={0.8}>
                <CommunityIcon size={18} color={tc('#0284C7')} />
                <Text style={styles.commFeedBtnText}>{t.openHub}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </FadeInView>

        <FadeInView delay={420}>
          <View style={styles.quickActionRow}>
            <TouchableOpacity
              style={[styles.quickButton, { backgroundColor: tc('#E0F2FE', 'bg'), borderColor: tc('#BAE6FD', 'border') }]}
              onPress={() => open('CHAT')}
              activeOpacity={0.8}
            >
              <ChatBubbleIcon size={20} color={tc('#0369A1')} />
              <Text style={[styles.quickButtonText, { color: tc('#0369A1') }]}>{t.askAssistant}</Text>
            </TouchableOpacity>
          </View>
        </FadeInView>
      </ScrollView>

      <View style={styles.bottomNav}>
        {TABS.map(([key, label, Icon]) => (
          <TabItem
            key={key}
            active={key === 'HOME'}
            onPress={() => (key === 'MORE' ? setShowMenu(true) : open(key))}
            label={t[label]}
            activeColor={tc('#0284C7')}
            inactiveColor={tc('#64748B')}
            pillColor={tc('#E0F2FE', 'bg')}
            renderIcon={(col) => <Icon size={22} color={col} />}
          />
        ))}
      </View>

      <Modal visible={showMenu} transparent animationType="fade" onRequestClose={() => setShowMenu(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setShowMenu(false)}>
          <View style={[styles.modalSheet, { paddingBottom: 24 + insets.bottom }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{t.menu}</Text>
            {menu.map(([name, label, icon]) => (
              <TouchableOpacity key={name} style={styles.sheetItem} onPress={() => open(name)}>
                {icon}
                <Text style={[styles.sheetItemText, { flex: 1 }]}>{label}</Text>
              </TouchableOpacity>
            ))}
            <View style={styles.sheetItem}>
              <Text style={{ fontSize: 20 }}>{dark ? '🌙' : '☀️'}</Text>
              <Text style={[styles.sheetItemText, { flex: 1 }]}>{t.theme}</Text>
              {[['light', t.light], ['dark', t.dark], ['system', t.auto]].map(([m, label]) => (
                <TouchableOpacity key={m} onPress={() => setMode(m)} style={[styles.themeChip, mode === m && styles.themeChipOn]}>
                  <Text style={[styles.themeChipText, mode === m && styles.themeChipTextOn]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </TouchableOpacity>
      </Modal>
      {dangerAlert}
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
  gaugeNote: { textAlign: 'center', fontSize: 13, fontWeight: '700', color: '#B45309', marginTop: -6, marginBottom: 14 },
  safeArea: {
    flex: 1,
    backgroundColor: '#F8FAFC'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  headerIconButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    backgroundColor: '#F8FAFC'
  },
  bellBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#EF4444'
  },
  headerCenter: {
    alignItems: 'center'
  },
  retryBtn: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#FDE68A'
  },
  retryText: { fontSize: 12, fontWeight: '800', color: '#B45309' },
  safetyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
    marginBottom: 14
  },
  safetyCardDanger: { backgroundColor: '#DC2626', borderColor: '#B91C1C' },
  safetyIcon: { fontSize: 30, marginRight: 12 },
  safetyTitle: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  safetySub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  themeChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12, backgroundColor: '#F1F5F9', marginLeft: 6 },
  themeChipOn: { backgroundColor: '#0284C7' },
  themeChipText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  themeChipTextOn: { color: '#FFFFFF' },
  headerBrandRow: {
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center'
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
    letterSpacing: 2
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#0284C7',
    fontWeight: '600'
  },
  container: {
    flex: 1
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 24
  },
  topLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12
  },
  locationChip: {
    flexShrink: 1,
    marginRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#E2E8F0'
  },
  liveSyncBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    gap: 6
  },
  liveSyncText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#059669'
  },
  locationText: {
    flexShrink: 1,
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A',
    marginLeft: 6,
    marginRight: 6
  },
  statusCard: {
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 16,
    marginBottom: 16,
    borderWidth: 1
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  statusTitle: {
    fontSize: 15,
    fontWeight: '800'
  },
  statusSub: {
    fontSize: 12,
    color: '#475569',
    marginTop: 2
  },
  gaugeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    paddingVertical: 20,
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#F1F5F9'
  },
  statsRowCard: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F1F5F9'
  },
  statColumn: {
    flex: 1,
    alignItems: 'center'
  },
  statLabel: {
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 4
  },
  statValue: {
    textAlign: 'center',
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A'
  },
  statDivider: {
    width: 1,
    height: 28,
    backgroundColor: '#E2E8F0'
  },
  weatherCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#F1F5F9'
  },
  weatherLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1
  },
  weatherTitle: {
    flexShrink: 1,
    marginRight: 6,
    fontSize: 14,
    fontWeight: '700',
    color: '#0F172A'
  },
  weatherSub: {
    fontSize: 13,
    fontWeight: '600',
    color: '#475569',
    marginTop: 2
  },
  weatherMetrics: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 4
  },
  weatherChevron: {
    fontSize: 22,
    color: '#94A3B8',
    fontWeight: '300',
    paddingLeft: 8
  },
  communityHubCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 16,
    marginBottom: 16,
    shadowColor: '#0284C7',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#E0F2FE'
  },
  commHubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8
  },
  commHubTitleRow: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  commHubTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#0F172A',
    marginLeft: 6
  },
  commHubDesc: {
    fontSize: 12,
    color: '#64748B',
    lineHeight: 18,
    marginBottom: 14
  },
  commHubButtons: {
    flexDirection: 'row',
    gap: 10
  },
  commReportBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EF4444',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 2
  },
  commReportBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 6
  },
  commFeedBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F0F9FF',
    borderWidth: 1,
    borderColor: '#BAE6FD',
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12
  },
  commFeedBtnText: {
    color: '#0284C7',
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 6
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 10
  },
  quickButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1
  },
  quickButtonText: {
    fontSize: 13,
    fontWeight: '700',
    marginLeft: 8
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingVertical: 8,
    paddingBottom: 12,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 8
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end'
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 16,
    paddingBottom: 36
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    alignSelf: 'center',
    marginBottom: 16
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#0F172A',
    marginBottom: 16
  },
  sheetItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9'
  },
  sheetItemText: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
    marginLeft: 14
  }
});
