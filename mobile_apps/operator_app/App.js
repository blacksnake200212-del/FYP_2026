import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  StatusBar
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';

import {
  DashboardGaugeIcon,
  SluiceGateIcon,
  ClipboardReportIcon,
  GearSettingsIcon
} from './src/Icons';
import { supabase } from './src/supabaseClient';
import UpdateBanner from './src/UpdateBanner';
import { checkAppVersion, APP_VERSION } from './src/updateService';
import AnimatedSplash from './src/brand/AnimatedSplash';
import { FadeInView, TabItem } from './src/brand/motion';
import { MAX_CONTENT_WIDTH } from './src/brand/responsive';

// Screens
import LoginScreen from './src/components/LoginScreen';
import DashboardScreen from './src/components/DashboardScreen';
import GateControlScreen from './src/components/GateControlScreen';
import FloodReportsScreen from './src/components/FloodReportsScreen';
import HistoryInsightsScreen from './src/components/HistoryInsightsScreen';
import WeatherForecastScreen from './src/components/WeatherForecastScreen';
import ContactsScreen from './src/components/ContactsScreen';
import SettingsScreen from './src/components/SettingsScreen';
import AlertsSMSScreen from './src/components/AlertsSMSScreen';
import ActivityScreen from './src/components/ActivityScreen';

export default function OperatorApp() {
  return (
    <SafeAreaProvider>
      {/* On tablets the console is a centred column; on phones it fills the screen */}
      <View style={{ flex: 1, backgroundColor: '#020617' }}>
        <View style={{ flex: 1, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}>
          <OperatorAppMain />
        </View>
      </View>
    </SafeAreaProvider>
  );
}

function OperatorAppMain() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [activeTab, setActiveTab] = useState('DASHBOARD'); // 'DASHBOARD', 'GATE_CONTROL', 'FLOOD_REPORTS', 'HISTORY', 'WEATHER', 'CONTACTS', 'SETTINGS'
  const [updateInfo, setUpdateInfo] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);
  const [splashDone, setSplashDone] = useState(false);

  // Check version and active Supabase session on launch
  useEffect(() => {
    const initializeAuthAndVersion = async () => {
      try {
        checkAppVersion('operator_app', APP_VERSION).then(setUpdateInfo);

        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          // Only OPERATOR / ADMIN get the console; no profile or a failed lookup means no access.
          const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('role, full_name, email')
            .eq('user_id', session.user.id)
            .maybeSingle();

          const role = profileError ? null : profile?.role;
          const fullName = profile?.full_name || session.user.email.split('@')[0];

          if (role === 'OPERATOR' || role === 'ADMIN') {
            setCurrentUser({
              id: session.user.id,
              email: session.user.email,
              role,
              fullName
            });
            setIsAuthenticated(true);
          }
        }
      } catch (err) {
        console.warn('[Operator Init Error]:', err.message);
      } finally {
        setIsInitializing(false);
      }
    };

    initializeAuthAndVersion();

    // The session can also end by itself (expired, or signed out on the web): lock the console then,
    // instead of leaving controls on screen that the server will refuse.
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') handleLogout();
    });
    return () => data?.subscription?.unsubscribe();
  }, []);

  const handleLoginSuccess = (userData) => {
    setCurrentUser(userData);
    setIsAuthenticated(true);
    setActiveTab('DASHBOARD');
  };

  const handleLogout = () => {
    setCurrentUser(null);
    setIsAuthenticated(false);
    setActiveTab('DASHBOARD');
  };

  // Animated SDAS launch screen: plays its intro, then waits until the session check is done.
  if (!splashDone) {
    return <AnimatedSplash variant="operator" ready={!isInitializing} onFinish={() => setSplashDone(true)} />;
  }

  // If not logged in, render the secure Login Screen
  if (!isAuthenticated) {
    return (
      <SafeAreaView style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor="#0B132B" />
        <UpdateBanner
          updateInfo={updateInfo}
          onCheckUpdate={() => checkAppVersion('operator_app', APP_VERSION).then(setUpdateInfo)}
        />
        <FadeInView style={{ flex: 1 }} from={24}>
          <LoginScreen onLoginSuccess={handleLoginSuccess} />
        </FadeInView>
      </SafeAreaView>
    );
  }

  // Active Bottom Tab Mapping
  const getBottomNavActive = () => {
    if (activeTab === 'DASHBOARD') return 'DASHBOARD';
    if (activeTab === 'GATE_CONTROL') return 'GATE_CONTROL';
    if (activeTab === 'FLOOD_REPORTS') return 'FLOOD_REPORTS';
    return 'SETTINGS';
  };

  const bottomActive = getBottomNavActive();

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#0B132B" />

      {/* Global Version Update Banner */}
      <UpdateBanner
        updateInfo={updateInfo}
        onCheckUpdate={() => checkAppVersion('operator_app', APP_VERSION).then(setUpdateInfo)}
      />

      {/* Tab Screen Content */}
      {/* key={activeTab}: each tab switch remounts this view, so the new screen fades and slides in */}
      <FadeInView key={activeTab} style={styles.mainContent} from={14} duration={320}>
        {activeTab === 'DASHBOARD' && (
          <DashboardScreen operatorUser={currentUser} />
        )}
        {activeTab === 'GATE_CONTROL' && (
          <GateControlScreen
            operatorUser={currentUser}
            onBack={() => setActiveTab('DASHBOARD')}
          />
        )}
        {activeTab === 'FLOOD_REPORTS' && (
          <FloodReportsScreen operatorUser={currentUser} />
        )}
        {activeTab === 'HISTORY' && (
          <HistoryInsightsScreen
            onBack={() => setActiveTab('SETTINGS')}
          />
        )}
        {activeTab === 'WEATHER' && (
          <WeatherForecastScreen
            onBack={() => setActiveTab('SETTINGS')}
          />
        )}
        {activeTab === 'CONTACTS' && (
          <ContactsScreen
            operatorUser={currentUser}
            onBack={() => setActiveTab('SETTINGS')}
          />
        )}
        {activeTab === 'ALERTS_SMS' && (
          <AlertsSMSScreen
            operatorUser={currentUser}
            onBack={() => setActiveTab('SETTINGS')}
          />
        )}
        {activeTab === 'ACTIVITY' && (
          <ActivityScreen operatorUser={currentUser} onBack={() => setActiveTab('SETTINGS')} />
        )}
        {activeTab === 'SETTINGS' && (
          <SettingsScreen
            operatorUser={currentUser}
            onLogout={handleLogout}
            onTriggerUpdateCheck={(res) => setUpdateInfo(res)}
            onNavigateToHistory={() => setActiveTab('HISTORY')}
            onNavigateToWeather={() => setActiveTab('WEATHER')}
            onNavigateToContacts={() => setActiveTab('CONTACTS')}
            onNavigateToAlertsSms={() => setActiveTab('ALERTS_SMS')}
            onNavigateToActivity={() => setActiveTab('ACTIVITY')}
          />
        )}
      </FadeInView>

      {/* Bottom Navigation Bar (animated: icon springs up, pill fades in) */}
      <View style={styles.bottomNav}>
        <TabItem
          active={bottomActive === 'DASHBOARD'}
          onPress={() => setActiveTab('DASHBOARD')}
          label="Dashboard"
          activeColor="#00F0FF"
          inactiveColor="#64748B"
          pillColor="rgba(0, 240, 255, 0.12)"
          renderIcon={(c) => <DashboardGaugeIcon size={22} color={c} />}
        />
        <TabItem
          active={bottomActive === 'GATE_CONTROL'}
          onPress={() => setActiveTab('GATE_CONTROL')}
          label="Control"
          activeColor="#00F0FF"
          inactiveColor="#64748B"
          pillColor="rgba(0, 240, 255, 0.12)"
          renderIcon={(c) => <SluiceGateIcon size={22} color={c} />}
        />
        <TabItem
          active={bottomActive === 'FLOOD_REPORTS'}
          onPress={() => setActiveTab('FLOOD_REPORTS')}
          label="Reports"
          activeColor="#00F0FF"
          inactiveColor="#64748B"
          pillColor="rgba(0, 240, 255, 0.12)"
          renderIcon={(c) => <ClipboardReportIcon size={22} color={c} />}
        />
        <TabItem
          active={bottomActive === 'SETTINGS'}
          onPress={() => setActiveTab('SETTINGS')}
          label="Settings"
          activeColor="#00F0FF"
          inactiveColor="#64748B"
          pillColor="rgba(0, 240, 255, 0.12)"
          renderIcon={(c) => <GearSettingsIcon size={22} color={c} />}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0B132B'
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0B132B',
    alignItems: 'center',
    justifyContent: 'center'
  },
  loadingText: {
    marginTop: 14,
    color: '#94A3B8',
    fontSize: 14,
    fontWeight: '600'
  },
  mainContent: {
    flex: 1
  },
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    paddingVertical: 10,
    paddingBottom: 14,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 10
  },
  navTab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 3
  },
  navTabActive: {},
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
    marginTop: 4
  },
  tabLabelActive: {
    color: '#00F0FF',
    fontWeight: '700'
  }
});
