import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Image,
  Animated,
  Linking,
  ActivityIndicator,
  Modal,
  useColorScheme
} from 'react-native';
import { SafeAreaView, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  WaterDropIcon,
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

import { translations } from './src/i18n';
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
import CommunityUpdatesScreen from './src/CommunityUpdatesScreen';
import { SUPABASE_CONFIG, supabase } from './src/supabaseClient';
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
const LAST_READING_KEY = 'sdas_last_reading'; // last live reading, shown when offline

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

function PublicAppMain() {
  const { styles, c: tc, dark, mode, setMode } = useThemed(lightStyles);
  const insets = useSafeAreaInsets();
  const rs = useResponsive();
  const [lang, setLang] = useState('en'); // 'en', 'si', 'ta'
  const t = translations[lang] || translations.en;

  // Screen Navigation State
  // 'HOME', 'WELCOME', 'WEATHER', 'NOTIFICATIONS', 'CHAT', 'LANGUAGE', 'REPORT_FLOOD', 'COMMUNITY'
  const [currentScreen, setCurrentScreen] = useState('HOME');
  const [activeTab, setActiveTab] = useState('HOME'); // 'HOME', 'WEATHER', 'NOTIFICATIONS', 'MORE'

  // Offline handling: no internet vs. dam not sending; last known reading saved on the phone
  const [netOffline, setNetOffline] = useState(false);
  const [lastPacketAt, setLastPacketAt] = useState(null);

  // Full-screen DANGER alert (opens once each time LIVE data enters DANGER)
  const [dangerOpen, setDangerOpen] = useState(false);
  const dangerShownRef = useRef(false);

  // Animated SDAS launch screen (shown once per app start)
  const [showSplash, setShowSplash] = useState(true);

  // More Menu Modal State
  const [showMoreModal, setShowMoreModal] = useState(false);

  // Live Dam Telemetry from Supabase (Strictly REAL physical telemetry)
  const [waterLevel, setWaterLevel] = useState(0.0);
  const [gatePercent, setGatePercent] = useState(0);
  const [alertKey, setAlertKey] = useState('NORMAL');
  const [trend, setTrend] = useState('STEADY');
  const [lastSyncTime, setLastSyncTime] = useState('Connecting...');
  const [hasRealTelemetry, setHasRealTelemetry] = useState(false);
  const [openMeteo, setOpenMeteo] = useState(null); // real Puttalam weather (null = not loaded / offline)

  // FIX: push registration was never called, and nothing notified the phone on a stage change.
  // Register once, then show a notification for every new alert row (stage change, operator alert).
  useEffect(() => {
    registerForPushNotificationsAsync(lang).catch(() => {});
    const alertChannel = supabase
      .channel('public-app-stage-alerts')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, (payload) => {
        if (payload?.new) showStageNotification(payload.new);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(alertChannel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const loadWeather = () => fetchPuttalamWeather().then((w) => { if (w) setOpenMeteo(w); });
    loadWeather();
    const timer = setInterval(loadWeather, 15 * 60 * 1000);
    return () => clearInterval(timer);
  }, []);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [updateInfo, setUpdateInfo] = useState(null);

  // DHT22 On-Site Environmental Sensor Telemetry
  const [dhtData, setDhtData] = useState({
    temperature: null,
    humidity: null,
    speedOfSound: null,
    isLiveSensor: false,
    condition: 'Awaiting Hardware'
  });

  // Weather Telemetry Derived from Live DHT22 Sensor
  // FIX: sunrise/sunset were fixed text and "feels like" was just temperature + 2 °C.
  // Dam-site DHT22 values are used first; the rest comes from Open-Meteo (or '--' if offline).
  const weatherData = {
    condition: openMeteo?.condition || dhtData.condition,
    tempC: dhtData.temperature ?? openMeteo?.tempC ?? null,
    feelsLikeC: openMeteo?.feelsLikeC ?? null,
    windSpeedKmh: openMeteo?.windSpeedKmh ?? null,
    humidityPct: dhtData.humidity ?? openMeteo?.humidityPct ?? null,
    rainChancePct: openMeteo?.rainChancePct ?? null,
    rainNext3hMm: openMeteo?.rainNext3hMm ?? null,
    sunrise: openMeteo?.sunrise ?? '--',
    sunset: openMeteo?.sunset ?? '--',
    daily: openMeteo?.daily || [],
    source: openMeteo ? 'Open-Meteo' : null
  };

  // Fetch Live Status & DHT Telemetry from Supabase
  const fetchLiveDamStatus = async () => {
    try {
      // 1. Fetch live sensor telemetry including DHT22 on-site readings
      const endpoint = `${SUPABASE_CONFIG.URL}/rest/v1/readings?select=*&order=created_at.desc&limit=1`;
      const response = await fetch(endpoint, {
        headers: {
          apikey: SUPABASE_CONFIG.PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_CONFIG.PUBLISHABLE_KEY}`
        }
      });

      if (!response.ok) return;
      setNetOffline(false);

      const data = await response.json();
      if (Array.isArray(data) && data.length > 0) {
        const live = data[0];
        const pct = live.level_pct !== undefined && live.level_pct !== null ? parseFloat(live.level_pct) : 0.0;
        setWaterLevel(pct);
        setGatePercent(parseInt(live.gate_percent, 10) || 0);

        const stateLabels = ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'SENSOR_FAULT'];
        if (live.alert_state !== undefined) {
          setAlertKey(stateLabels[live.alert_state] || (live.alert_state === 4 ? 'SENSOR_FAULT' : 'NORMAL'));
        }

        // Extract live DHT22 temperature and humidity (null if sensor fault)
        // The database stores 0 / 0 when the DHT22 has no reading -> treat as missing
        const dhtMissing = !(parseFloat(live.temperature) || parseFloat(live.humidity));
        const temp = dhtMissing ? null : parseFloat(live.temperature);
        const hum = dhtMissing ? null : parseFloat(live.humidity);
        const speed = temp !== null ? parseFloat((331.4 + 0.606 * temp).toFixed(1)) : null;

        setDhtData({
          temperature: temp,
          humidity: hum,
          speedOfSound: speed,
          isLiveSensor: temp !== null,
          condition: temp !== null ? (temp > 30 ? 'Hot & Clear' : temp > 25 ? 'Partly Cloudy' : temp > 0 ? 'Overcast' : 'Live Sync') : 'Awaiting Sensor'
        });

        // Strict Hardware Presence Check: only marked LIVE if packet created within last 30s
        const packetTime = live.created_at ? new Date(live.created_at) : null;
        const packetAgeMs = packetTime ? (Date.now() - packetTime.getTime()) : Infinity;
        const isOnline = packetAgeMs <= 30000;

        setHasRealTelemetry(isOnline);
        setLastSyncTime(packetTime ? packetTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');
        setLastPacketAt(packetTime);
        AsyncStorage.setItem(LAST_READING_KEY, JSON.stringify({
          level_pct: live.level_pct, gate_percent: live.gate_percent, alert_state: live.alert_state, created_at: live.created_at
        })).catch(() => {});
      }
    } catch (err) {
      // fetch throws when the phone has no internet
      setNetOffline(true);
      setHasRealTelemetry(false);
      setLastSyncTime((prev) => (prev === 'Connecting...' ? '' : prev));
      console.warn('Telemetry sync error:', err.message);
    }
  };

  // Show the last saved reading straight away (useful when the app opens without internet)
  useEffect(() => {
    AsyncStorage.getItem(LAST_READING_KEY).then((raw) => {
      if (!raw) return;
      const r = JSON.parse(raw);
      setLastSyncTime((prev) => {
        if (prev !== 'Connecting...') return prev; // live data already arrived
        const t = r.created_at ? new Date(r.created_at) : null;
        setWaterLevel(parseFloat(r.level_pct) || 0);
        setGatePercent(parseInt(r.gate_percent, 10) || 0);
        setAlertKey(['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'SENSOR_FAULT'][r.alert_state] || 'NORMAL');
        setLastPacketAt(t);
        return t ? t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
      });
    }).catch(() => {});
  }, []);

  // Open the DANGER alert when live data enters DANGER; re-arm when it leaves DANGER
  useEffect(() => {
    if (hasRealTelemetry && alertKey === 'DANGER' && !dangerShownRef.current) {
      dangerShownRef.current = true;
      setDangerOpen(true);
    }
    if (alertKey !== 'DANGER') dangerShownRef.current = false;
  }, [alertKey, hasRealTelemetry]);

  useEffect(() => {
    checkAppVersion('public_app', APP_VERSION).then(setUpdateInfo);
    fetchLiveDamStatus();

    // Supabase Realtime Subscription for Live Hardware Telemetry
    const channel = supabase
      .channel('sdas_public_telemetry_feed')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'readings' }, (payload) => {
        if (payload?.new) {
          const r = payload.new;
          const pct = r.level_pct !== undefined && r.level_pct !== null ? parseFloat(r.level_pct) : 0.0;
          setWaterLevel(pct);
          setGatePercent(parseInt(r.gate_percent, 10) || 0);

          const stateLabels = ['NORMAL', 'PRE_WARNING', 'CLEAR_AREA', 'DANGER', 'SENSOR_FAULT'];
          if (r.alert_state !== undefined) {
            setAlertKey(stateLabels[r.alert_state] || (r.alert_state === 4 ? 'SENSOR_FAULT' : 'NORMAL'));
          }

          const dhtMissing = !(parseFloat(r.temperature) || parseFloat(r.humidity));
          const temp = dhtMissing ? null : parseFloat(r.temperature);
          const hum = dhtMissing ? null : parseFloat(r.humidity);
          setDhtData({
            temperature: temp,
            humidity: hum,
            speedOfSound: temp !== null ? parseFloat((331.4 + 0.606 * temp).toFixed(1)) : null,
            isLiveSensor: temp !== null,
            condition: temp !== null ? (temp > 30 ? 'Hot & Clear' : temp > 25 ? 'Partly Cloudy' : 'Overcast') : 'Awaiting Sensor'
          });

          const packetTime = r.created_at ? new Date(r.created_at) : new Date();
          setHasRealTelemetry(true);
          setNetOffline(false);
          setLastPacketAt(packetTime);
          AsyncStorage.setItem(LAST_READING_KEY, JSON.stringify({
            level_pct: r.level_pct, gate_percent: r.gate_percent, alert_state: r.alert_state, created_at: r.created_at
          })).catch(() => {});
          setLastSyncTime(packetTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
        }
      })
      .subscribe();

    const interval = setInterval(fetchLiveDamStatus, 10000);
    return () => {
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, []);

  // Bottom Navigation Tab Handler
  const handleTabPress = (tab) => {
    setActiveTab(tab);
    if (tab === 'HOME') {
      setCurrentScreen('HOME');
    } else if (tab === 'COMMUNITY') {
      setCurrentScreen('COMMUNITY');
    } else if (tab === 'WEATHER') {
      setCurrentScreen('WEATHER');
    } else if (tab === 'NOTIFICATIONS') {
      setCurrentScreen('NOTIFICATIONS');
    } else if (tab === 'MORE') {
      setShowMoreModal(true);
    }
  };

  // Scaled height calculations for Tabbowa Reservoir (Puttalam) (3.00 m full supply level)
  const totalHeightM = 3.00;
  const currentLevelM = ((waterLevel / 100.0) * totalHeightM).toFixed(2);
  const remainingM = Math.max(0, totalHeightM - parseFloat(currentLevelM)).toFixed(2);

  // Status Badge Configuration
  // FIX (public safety): the old badge had only Danger / Pre-Warning / Normal.
  //  - CLEAR AREA (80-85%, "evacuate riverbanks") was shown as "Pre-Warning".
  //  - A sensor fault (MAINTENANCE) or stale/offline data showed green "No danger at the moment".
  const getStatusBadge = () => {
    if (lastSyncTime === 'Connecting...') {
      return {
        label: 'Connecting...',
        sub: 'Loading the latest dam status.',
        bg: tc('#F1F5F9', 'bg'),
        border: tc('#E2E8F0', 'border'),
        text: tc('#475569'),
        icon: <InfoCircleIcon size={18} color={tc('#475569')} />
      };
    }
    if (!hasRealTelemetry) {
      const mins = lastPacketAt ? Math.max(0, Math.round((Date.now() - lastPacketAt.getTime()) / 60000)) : null;
      const ago = mins === null ? '' : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
      const stageName = { NORMAL: 'Normal', PRE_WARNING: 'Pre-Warning', CLEAR_AREA: 'Clear Area', DANGER: 'DANGER', SENSOR_FAULT: 'Sensor fault' }[alertKey] || alertKey;
      return {
        label: netOffline ? 'No internet: showing last known status' : 'Dam not sending data',
        sub: lastPacketAt
          ? `Last known: ${Math.round(waterLevel)}% (${stageName}) at ${lastSyncTime}, ${ago}. Conditions may have changed - follow local authorities (DMC 117).`
          : 'No reading received yet. Follow local authorities (DMC 117).',
        retry: true,
        bg: tc('#FEF3C7', 'bg'),
        border: tc('#FDE68A', 'border'),
        text: tc('#B45309'),
        icon: <AlertTriangleIcon size={18} color={tc('#B45309')} />
      };
    }
    if (alertKey === 'MAINTENANCE' || alertKey === 'SENSOR_FAULT') {
      return {
        label: 'Sensor Fault (Degraded Mode)',
        sub: 'Dual ultrasonic acoustic sensors out of agreement or echo lost. Maintenance alerted.',
        bg: tc('#EFF6FF', 'bg'),
        border: tc('#93C5FD', 'border'),
        text: tc('#1D4ED8'), // Blue badge for sensor fault as specified in PDF
        icon: <AlertTriangleIcon size={18} color={tc('#1D4ED8')} />
      };
    }
    if (waterLevel >= 85 || alertKey === 'DANGER') {
      return {
        label: 'CRITICAL DANGER',
        sub: 'Evacuate downstream riverbanks immediately',
        bg: tc('#FEE2E2', 'bg'),
        border: tc('#FECACA', 'border'),
        text: tc('#DC2626'),
        icon: <AlertTriangleIcon size={18} color={tc('#DC2626')} />
      };
    }
    if (waterLevel >= 80 || alertKey === 'CLEAR_AREA') {
      return {
        label: 'Clear Area',
        sub: 'Gate opening 20%. Move away from riverbanks and spillway areas now.',
        bg: tc('#FFEDD5', 'bg'),
        border: tc('#FED7AA', 'border'),
        text: tc('#C2410C'),
        icon: <AlertTriangleIcon size={18} color={tc('#C2410C')} />
      };
    }
    if (waterLevel >= 60 || alertKey === 'PRE_WARNING') {
      return {
        label: 'Pre-Warning Level',
        sub: 'Water level rising. Gates on standby.',
        bg: tc('#FEF3C7', 'bg'),
        border: tc('#FDE68A', 'border'),
        text: tc('#D97706'),
        icon: <InfoCircleIcon size={18} color={tc('#D97706')} />
      };
    }
    return {
      label: 'Normal Level',
      sub: 'No danger at the moment',
      bg: tc('#DCFCE7', 'bg'),
      border: tc('#BBF7D0', 'border'),
      text: tc('#15803D'),
      icon: <CheckIcon size={18} color={tc('#15803D')} />
    };
  };

  const statusBadge = getStatusBadge();

  if (showSplash) {
    return <AnimatedSplash variant="public" onFinish={() => setShowSplash(false)} />;
  }

  const dangerAlert = (
    <DangerAlert
      visible={dangerOpen}
      waterLevel={waterLevel}
      gatePercent={gatePercent}
      onSafe={() => setDangerOpen(false)}
      onOpenSafety={() => { setDangerOpen(false); setCurrentScreen('SAFETY'); }}
    />
  );
  const withAlert = (screen) => (
    <>
      {screen}
      {dangerAlert}
    </>
  );

  // If on Welcome Screen, render Welcome Screen
  if (currentScreen === 'WELCOME') {
    return withAlert(
      <WelcomeScreen
        onGetStarted={() => {
          setCurrentScreen('HOME');
          setActiveTab('HOME');
        }}
        currentLang={lang}
        onSelectLang={setLang}
      />
    );
  }

  // If on Sub-Screens with Back Navigation
  if (currentScreen === 'WEATHER') {
    return withAlert(
      <WeatherScreen
        weatherData={weatherData}
        dhtData={dhtData}
        onBack={() => {
          setCurrentScreen('HOME');
          setActiveTab('HOME');
        }}
      />
    );
  }

  if (currentScreen === 'NOTIFICATIONS') {
    return withAlert(
      <NotificationsScreen
        onBack={() => {
          setCurrentScreen('HOME');
          setActiveTab('HOME');
        }}
      />
    );
  }

  if (currentScreen === 'CHAT') {
    return withAlert(
      <ChatScreen
        waterLevel={waterLevel}
        alertKey={alertKey}
        gatePercent={gatePercent}
        isLive={hasRealTelemetry}
        weather={weatherData}
        onBack={() => setCurrentScreen('HOME')}
      />
    );
  }

  if (currentScreen === 'LANGUAGE') {
    return withAlert(
      <LanguageScreen
        currentLang={lang}
        onSelectLanguage={setLang}
        onBack={() => setCurrentScreen('HOME')}
      />
    );
  }

  if (currentScreen === 'SAFETY') {
    return withAlert(
      <EvacuationScreen
        alertKey={alertKey}
        waterLevel={waterLevel}
        isLive={hasRealTelemetry}
        onBack={() => setCurrentScreen('HOME')}
      />
    );
  }

  if (currentScreen === 'REPORT_FLOOD') {
    return withAlert(
      <ReportFloodScreen
        t={t}
        onReportSubmitted={() => setCurrentScreen('HOME')}
        onBack={() => setCurrentScreen('HOME')}
      />
    );
  }

  if (currentScreen === 'COMMUNITY') {
    return withAlert(
      <CommunityHubScreen
        t={t}
        onBack={() => {
          setCurrentScreen('HOME');
          setActiveTab('HOME');
        }}
      />
    );
  }

  // Default: Public Dashboard Home Screen (Screen 2 from Design Mockup)
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={tc('#FFFFFF', 'bg')} />

      {/* Global Version Update Banner */}
      <UpdateBanner
        updateInfo={updateInfo}
        onCheckUpdate={() => checkAppVersion('public_app', APP_VERSION).then(setUpdateInfo)}
      />

      {/* Top Header Bar */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.headerIconButton}
          onPress={() => setShowMoreModal(true)}
          activeOpacity={0.7}
        >
          <HamburgerIcon size={24} color={tc('#0F172A')} />
        </TouchableOpacity>

        <View style={styles.headerCenter}>
          <View style={styles.headerBrandRow}>
            <SdasMark size={34} level={waterLevel} variant="public" />
            <View style={{ marginLeft: 8 }}>
              <Text style={styles.headerTitle}>SDAS</Text>
              <Text style={styles.headerSubtitle}>Smart Dam Alert System</Text>
            </View>
          </View>
        </View>

        <TouchableOpacity
          style={styles.headerIconButton}
          onPress={() => {
            setCurrentScreen('NOTIFICATIONS');
            setActiveTab('NOTIFICATIONS');
          }}
          activeOpacity={0.7}
        >
          <BellAlertIcon size={22} color={tc('#0F172A')} />
          <View style={styles.bellBadge} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Location & Live Hardware Sync Row */}
        <View style={styles.topLocationRow}>
          <TouchableOpacity
            style={styles.locationChip}
            onPress={() => setShowMoreModal(true)}
            activeOpacity={0.8}
          >
            <MapPinIcon size={16} color={tc('#0284C7')} />
            <Text style={styles.locationText} numberOfLines={1}>Tabbowa Dam (Puttalam)</Text>
            <Text style={styles.dropdownArrow}>▾</Text>
          </TouchableOpacity>

          <View style={[styles.liveSyncBadge, !hasRealTelemetry && { backgroundColor: tc('#FEE2E2', 'bg'), borderColor: tc('#FECACA', 'border') }]}>
            <PulseDot color={hasRealTelemetry ? tc('#16A34A') : tc('#EF4444')} size={7} active={hasRealTelemetry} style={{ marginRight: 6 }} />
            <Text style={[styles.liveSyncText, !hasRealTelemetry && { color: tc('#DC2626') }]}>
              {hasRealTelemetry
                ? `LIVE ${lastSyncTime.replace(/:\d{2}(?=\s|$)/, '')}`
                : (lastSyncTime ? `OFFLINE (${lastSyncTime})` : 'DISCONNECTED')}
            </Text>
          </View>
        </View>

        {/* Sensor Fault Critical Alert Banner */}
        {(alertKey === 'SENSOR_FAULT' || alertKey === 'MAINTENANCE') && (
          <View style={styles.sensorFaultCard}>
            <Text style={{ fontSize: 22 }}>⚠️</Text>
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.sensorFaultTitle}>CRITICAL SENSOR FAULT DETECTED</Text>
              <Text style={styles.sensorFaultSub}>
                Acoustic distance sensors mismatch or echo timeout. System in safety degraded mode. Maintenance staff notified.
              </Text>
            </View>
          </View>
        )}

        <FadeInView delay={0}>
          {/* Status Alert Banner Card */}
          <View style={[styles.statusCard, { backgroundColor: statusBadge.bg, borderColor: statusBadge.border }]}>
            <View style={styles.statusLeft}>
              {statusBadge.icon}
              <View style={{ marginLeft: 10, flex: 1 }}>
                <Text style={[styles.statusTitle, { color: statusBadge.text }]}>
                  {statusBadge.label}
                </Text>
                <Text style={styles.statusSub}>
                  {statusBadge.sub}
                </Text>
                {statusBadge.retry && (
                  <TouchableOpacity onPress={fetchLiveDamStatus} style={styles.retryBtn} activeOpacity={0.8}>
                    <Text style={styles.retryText}>↻ Try again</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>
        </FadeInView>

        <FadeInView delay={90}>
          {/* Circular Water Level Gauge Card */}
          <View style={styles.gaugeCard}>
            <CircularGauge
              percentage={waterLevel}
              status={alertKey}
              theme={dark ? 'dark' : 'light'}
              size={rs.fit(230, 0.62, 0.3)}
              strokeWidth={rs.isSmall ? 13 : 16}
            />
          </View>
        </FadeInView>

        <FadeInView delay={180}>
          {/* 3-Column Stats Row */}
          <View style={styles.statsRowCard}>
            <View style={styles.statColumn}>
              <Text style={styles.statLabel}>Total Height</Text>
              <Text style={styles.statValue}>{totalHeightM.toFixed(2)} m</Text>
            </View>

            <View style={styles.statDivider} />

            <View style={styles.statColumn}>
              <Text style={styles.statLabel}>Current Level</Text>
              <Text style={[styles.statValue, { color: tc('#0284C7') }]}>{currentLevelM} m</Text>
            </View>

            <View style={styles.statDivider} />

            <View style={styles.statColumn}>
              <Text style={styles.statLabel}>Remaining</Text>
              <Text style={styles.statValue}>{remainingM} m</Text>
            </View>
          </View>
        </FadeInView>

        <FadeInView delay={225}>
          {/* Stay Safe: what to do now, emergency calls, safe places */}
          <PressableScale style={[styles.safetyCard, alertKey === 'DANGER' && styles.safetyCardDanger]} onPress={() => setCurrentScreen('SAFETY')}>
            <Text style={styles.safetyIcon}>🛟</Text>
            <View style={{ flex: 1 }}>
              <Text style={[styles.safetyTitle, alertKey === 'DANGER' && { color: tc('#FFFFFF') }]}>Stay Safe</Text>
              <Text style={[styles.safetySub, alertKey === 'DANGER' && { color: tc('#FEE2E2') }]}>What to do now  •  Call 117  •  Safe places</Text>
            </View>
            <Text style={[styles.weatherChevron, alertKey === 'DANGER' && { color: tc('#FFFFFF') }]}>›</Text>
          </PressableScale>
        </FadeInView>

        <FadeInView delay={250}>
          <LevelChart theme={dark ? 'dark' : 'light'} />
        </FadeInView>

        <FadeInView delay={270}>
          {/* Today's Weather & DHT22 Environmental Card (Clickable to full Weather screen) */}
          <TouchableOpacity
            style={styles.weatherCard}
            onPress={() => {
              setCurrentScreen('WEATHER');
              setActiveTab('WEATHER');
            }}
            activeOpacity={0.85}
          >
            <View style={styles.weatherLeft}>
              <WeatherCloudSunIcon size={38} color={tc('#F59E0B')} />
              <View style={{ marginLeft: 14, flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Text style={styles.weatherTitle}>Dam Microclimate & Weather</Text>
                  <View style={styles.dhtPillBadge}>
                    <View style={[styles.dhtPillDot, dhtData.temperature === null && { backgroundColor: tc('#94A3B8', 'bg') }]} />
                    <Text style={[styles.dhtPillText, dhtData.temperature === null && { color: tc('#94A3B8') }]}>
                      {dhtData.temperature !== null ? 'DHT22 SENSOR' : 'NO SENSOR'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.weatherSub}>
                  Dam Site Ambient: <Text style={styles.weatherTemp}>{dhtData.temperature !== null ? `${dhtData.temperature}°C` : '--'}</Text>
                </Text>
                <Text style={styles.weatherMetrics}>
                  Humidity: {dhtData.humidity !== null ? `${dhtData.humidity}%` : '--'}  •  Sound Speed: {dhtData.speedOfSound !== null ? `${dhtData.speedOfSound} m/s` : '--'}
                </Text>
              </View>
            </View>
            <Text style={styles.weatherChevron}>›</Text>
          </TouchableOpacity>
        </FadeInView>

        <FadeInView delay={360}>
          {/* Community Flood Hub Card */}
          <View style={styles.communityHubCard}>
            <View style={styles.commHubHeader}>
              <View style={styles.commHubTitleRow}>
                <CommunityIcon size={20} color={tc('#0284C7')} />
                <Text style={styles.commHubTitle}>Community Flood Hub</Text>
              </View>
              <View style={styles.commLiveBadge}>
                <View style={styles.commLiveDot} />
                <Text style={styles.commLiveText}>Live Alerts</Text>
              </View>
            </View>

            <Text style={styles.commHubDesc}>
              Crowdsourced field reports, operator-verified flood warnings & neighborhood chat.
            </Text>

            <View style={styles.commHubButtons}>
              <PressableScale
                containerStyle={{ flex: 1 }}
                style={styles.commReportBtn}
                onPress={() => setCurrentScreen('REPORT_FLOOD')}
              >
                <ReportFloodIcon size={18} color={tc('#FFFFFF')} />
                <Text style={styles.commReportBtnText}>🚨 Report Flood</Text>
              </PressableScale>

              <TouchableOpacity
                style={styles.commFeedBtn}
                onPress={() => {
                  setCurrentScreen('COMMUNITY');
                  setActiveTab('COMMUNITY');
                }}
                activeOpacity={0.8}
              >
                <CommunityIcon size={18} color={tc('#0284C7')} />
                <Text style={styles.commFeedBtnText}>👥 Community Hub</Text>
              </TouchableOpacity>
            </View>
          </View>
        </FadeInView>

        <FadeInView delay={450}>
          {/* Quick Action Button for the Safety Assistant (rule-based answers from live data) */}
          <View style={styles.quickActionRow}>
            <TouchableOpacity
              style={[styles.quickButton, { backgroundColor: tc('#F0FDF4', 'bg'), borderColor: tc('#DCFCE7', 'border') }]}
              onPress={() => setCurrentScreen('CHAT')}
              activeOpacity={0.8}
            >
              <ChatBubbleIcon size={20} color={tc('#0284C7')} />
              <Text style={[styles.quickButtonText, { color: tc('#15803D') }]}>Ask the SDAS Safety Assistant</Text>
            </TouchableOpacity>
          </View>
        </FadeInView>
      </ScrollView>

      {/* Bottom Navigation Bar (animated: icon springs up, pill fades in) */}
      <View style={styles.bottomNav}>
        <TabItem
          active={activeTab === 'HOME'}
          onPress={() => handleTabPress('HOME')}
          label="Home"
          activeColor={tc('#0284C7')}
          inactiveColor={tc('#94A3B8')}
          pillColor={tc('#E0F2FE', 'bg')}
          renderIcon={(col) => <HomeIcon size={22} color={col} />}
        />
        <TabItem
          active={activeTab === 'COMMUNITY'}
          onPress={() => handleTabPress('COMMUNITY')}
          label="Community"
          activeColor={tc('#0284C7')}
          inactiveColor={tc('#94A3B8')}
          pillColor={tc('#E0F2FE', 'bg')}
          renderIcon={(col) => <CommunityIcon size={22} color={col} />}
        />
        <TabItem
          active={activeTab === 'WEATHER'}
          onPress={() => handleTabPress('WEATHER')}
          label="Weather"
          activeColor={tc('#0284C7')}
          inactiveColor={tc('#94A3B8')}
          pillColor={tc('#E0F2FE', 'bg')}
          renderIcon={(col) => <WeatherCloudSunIcon size={22} color={col} />}
        />
        <TabItem
          active={activeTab === 'NOTIFICATIONS'}
          onPress={() => handleTabPress('NOTIFICATIONS')}
          label="Alerts"
          activeColor={tc('#0284C7')}
          inactiveColor={tc('#94A3B8')}
          pillColor={tc('#E0F2FE', 'bg')}
          renderIcon={(col) => <BellAlertIcon size={22} color={col} />}
        />
        <TabItem
          active={activeTab === 'MORE'}
          onPress={() => handleTabPress('MORE')}
          label="More"
          activeColor={tc('#0284C7')}
          inactiveColor={tc('#94A3B8')}
          pillColor={tc('#E0F2FE', 'bg')}
          renderIcon={(col) => <MoreHorizontalIcon size={22} color={col} />}
        />
      </View>

      {/* "More" Menu Modal */}
      <Modal
        visible={showMoreModal}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setShowMoreModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowMoreModal(false)}
        >
          <View style={[styles.modalSheet, { paddingBottom: 24 + insets.bottom }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Menu & Community</Text>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setShowMoreModal(false);
                setCurrentScreen('REPORT_FLOOD');
              }}
            >
              <ReportFloodIcon size={22} color={tc('#EF4444')} />
              <Text style={styles.sheetItemText}>Report Local Flooding (location + photo)</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setShowMoreModal(false);
                setCurrentScreen('COMMUNITY');
              }}
            >
              <CommunityIcon size={22} color={tc('#0284C7')} />
              <Text style={styles.sheetItemText}>Community Flood Alerts Feed</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setShowMoreModal(false);
                setCurrentScreen('CHAT');
              }}
            >
              <ChatBubbleIcon size={22} color={tc('#0284C7')} />
              <Text style={styles.sheetItemText}>Ask the SDAS Safety Assistant</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setShowMoreModal(false);
                setCurrentScreen('SAFETY');
              }}
            >
              <Text style={{ fontSize: 20 }}>🛟</Text>
              <Text style={styles.sheetItemText}>Stay Safe (what to do, emergency calls)</Text>
            </TouchableOpacity>

            <View style={styles.sheetItem}>
              <Text style={{ fontSize: 20 }}>{dark ? '🌙' : '☀️'}</Text>
              <Text style={[styles.sheetItemText, { flex: 1 }]}>Theme</Text>
              {[['light', 'Light'], ['dark', 'Dark'], ['system', 'Auto']].map(([m, label]) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setMode(m)}
                  style={[styles.themeChip, mode === m && styles.themeChipOn]}
                >
                  <Text style={[styles.themeChipText, mode === m && styles.themeChipTextOn]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setShowMoreModal(false);
                setCurrentScreen('LANGUAGE');
              }}
            >
              <Text style={{ fontSize: 20 }}>🌐</Text>
              <Text style={styles.sheetItemText}>Change Language ({lang === 'en' ? 'English' : lang === 'si' ? 'සිංහල' : 'தமிழ்'})</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setShowMoreModal(false);
                setCurrentScreen('WELCOME');
              }}
            >
              <Text style={{ fontSize: 20 }}>👋</Text>
              <Text style={styles.sheetItemText}>Welcome Screen</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
      {dangerAlert}
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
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
  liveSyncDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#10B981'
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
  dropdownArrow: {
    fontSize: 12,
    color: '#64748B'
  },
  sensorFaultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1.5,
    borderColor: '#3B82F6'
  },
  sensorFaultTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#1D4ED8',
    marginBottom: 2
  },
  sensorFaultSub: {
    fontSize: 11,
    color: '#1E40AF',
    lineHeight: 15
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
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 4
  },
  statValue: {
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
  weatherTemp: {
    fontWeight: '800',
    color: '#0284C7'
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
  dhtPillBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    gap: 4
  },
  dhtPillDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981'
  },
  dhtPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#059669'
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
  commLiveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12
  },
  commLiveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#16A34A',
    marginRight: 5
  },
  commLiveText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#15803D'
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
  navTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4
  },
  navTabActive: {},
  navLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#94A3B8',
    marginTop: 4
  },
  navLabelActive: {
    color: '#0284C7',
    fontWeight: '700'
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
