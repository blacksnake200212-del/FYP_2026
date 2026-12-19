import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  View,
  Text,
  ScrollView,
  TouchableOpacity
} from 'react-native';
import {
  ArrowLeftIcon,
  CloudRainIcon,
  AlertTriangleIcon,
  WeatherCloudSunIcon,
  ThermometerIcon
} from '../Icons';
import { supabase } from '../supabaseClient';
import { fetchPuttalamWeather } from '../weatherService';

export default function WeatherForecastScreen({ onBack }) {
  // FIX: this screen showed a fixed 28.4 °C / 74 %, an invented 5-day outlook, "ESP32 connected"
  // even when it was offline, and a made-up "Upper Mahaweli inflow +14.2 m³/s". All real now.
  const [dht, setDht] = useState({ temp: null, humidity: null });
  const [lastReadingAt, setLastReadingAt] = useState(null);
  const [wx, setWx] = useState(null);

  useEffect(() => {
    supabase
      .from('readings')
      .select('temperature,humidity,created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (data && data[0]) {
          const t = parseFloat(data[0].temperature);
          const h = parseFloat(data[0].humidity);
          const missing = !(t || h); // the database stores 0 / 0 when the DHT22 has no reading
          setDht({ temp: missing ? null : t, humidity: missing ? null : h });
          setLastReadingAt(new Date(data[0].created_at));
        }
      });
    fetchPuttalamWeather().then(setWx);
  }, []);

  const nodeOnline = lastReadingAt && Date.now() - lastReadingAt.getTime() <= 30000;
  const fiveDay = wx?.daily || [];

  return (
    <View style={styles.safeArea}>
      {/* Top Header */}
      <View style={styles.header}>
        {onBack ? (
          <TouchableOpacity style={styles.backButton} onPress={onBack} activeOpacity={0.7}>
            <ArrowLeftIcon size={22} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <View style={{ width: 40 }} />
        )}
        <Text style={styles.headerTitle}>Weather & Forecast</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Hero Card */}
        <View style={styles.heroCard}>
          <View style={styles.heroIconBox}>
            <CloudRainIcon size={64} color="#00F0FF" />
          </View>
          <Text style={styles.heroTitle}>Tabbowa Dam Site {dht.temp !== null ? `${dht.temp}°C` : '--'}</Text>
          <Text style={styles.heroSub}>
            DHT22: {dht.temp !== null ? `${dht.temp}°C` : '--'}  |  Humidity: {dht.humidity !== null ? `${dht.humidity}%` : '--'}
            {wx ? `  |  Puttalam: ${wx.condition}, rain chance ${wx.rainChancePct ?? '--'}%` : ''}
          </Text>
        </View>

        {/* 5-Day Forecast Row */}
        <View style={styles.forecastCard}>
          <Text style={styles.forecastHeaderTitle}>5-Day Reservoir Catchment Outlook</Text>
          <View style={styles.forecastRow}>
            {fiveDay.length === 0 ? (
              <Text style={styles.dayText}>Forecast unavailable (no internet).</Text>
            ) : (
              fiveDay.map((item, index) => (
                <View key={index} style={styles.dayCol}>
                  <Text style={styles.dayText}>{item.day}</Text>
                  <Text style={styles.dayIcon}>{item.icon}</Text>
                  <Text style={styles.dayTemp}>{item.tMax !== null ? `${Math.round(item.tMax)}°` : '--'}</Text>
                  <Text style={styles.dayText}>{item.rainMm !== null ? `${item.rainMm} mm` : '--'}</Text>
                </View>
              ))
            )}
          </View>
        </View>

        {/* Alerts & Messages Card */}
        <View style={[styles.alertsCard, nodeOnline && { backgroundColor: '#1E293B', borderColor: '#334155' }]}>
          <View style={styles.alertHeaderRow}>
            <View style={[styles.alertIconWrapper, nodeOnline && { backgroundColor: 'rgba(16, 185, 129, 0.2)' }]}>
              <AlertTriangleIcon size={20} color={nodeOnline ? '#10B981' : '#F87171'} />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[styles.alertTitle, nodeOnline && { color: '#F8FAFC' }]}>Dam node</Text>
              <Text style={[styles.alertTime, nodeOnline && { color: '#94A3B8' }]}>
                {lastReadingAt ? `Last reading ${lastReadingAt.toLocaleTimeString()}` : 'No readings yet'}
              </Text>
            </View>
          </View>

          <Text style={[styles.alertWarningText, { color: nodeOnline ? '#34D399' : '#F87171', fontSize: 13, fontWeight: '700' }]}>
            {nodeOnline ? 'ESP32 node SDAS-NODE-01 online' : 'ESP32 node offline (no data in the last 30 s)'}
          </Text>
          <Text style={styles.alertDescText}>
            Dual ultrasonic water level and DHT22 readings arrive about every 5 seconds when the node is online.
          </Text>
        </View>

        {/* Doppler Catchment Stream */}
        <View style={styles.catchmentCard}>
          <Text style={styles.catchmentTitle}>Rain Outlook · Puttalam Catchment</Text>
          <Text style={styles.catchmentDesc}>
            {wx
              ? `Rain now: ${wx.rainNowMm ?? '--'} mm · next 3 h: ${wx.rainNext3hMm ?? '--'} mm · wind ${wx.windSpeedKmh ?? '--'} km/h. Source: Open-Meteo.`
              : 'Weather service unavailable (no internet).'}
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#0B132B'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#0B132B',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B'
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E293B'
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  container: {
    flex: 1
  },
  scrollContent: {
    padding: 18,
    paddingBottom: 40
  },
  heroCard: {
    backgroundColor: '#1E293B',
    borderRadius: 22,
    paddingVertical: 26,
    paddingHorizontal: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 18
  },
  heroIconBox: {
    marginBottom: 8
  },
  heroTitle: {
    textAlign: 'center',
    fontSize: 24,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.5
  },
  heroSub: {
    textAlign: 'center',
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '500',
    marginTop: 4
  },
  forecastCard: {
    backgroundColor: '#1E293B',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 18
  },
  forecastHeaderTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#94A3B8',
    marginBottom: 14,
    letterSpacing: 0.3
  },
  forecastRow: {
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  dayCol: {
    alignItems: 'center',
    flex: 1
  },
  dayText: {
    fontSize: 12,
    color: '#94A3B8',
    fontWeight: '600',
    marginBottom: 8
  },
  dayIcon: {
    fontSize: 24,
    marginBottom: 8
  },
  dayTemp: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF'
  },
  alertsCard: {
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderRadius: 20,
    padding: 18,
    borderWidth: 1.5,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    marginBottom: 18
  },
  alertHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10
  },
  alertIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    alignItems: 'center',
    justifyContent: 'center'
  },
  alertTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: '#F87171'
  },
  alertTime: {
    fontSize: 11,
    color: '#FCA5A5'
  },
  alertWarningText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
    marginBottom: 4
  },
  alertDescText: {
    fontSize: 13,
    color: '#E2E8F0',
    lineHeight: 18
  },
  catchmentCard: {
    backgroundColor: '#1E293B',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#334155'
  },
  catchmentTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#38BDF8',
    marginBottom: 4
  },
  catchmentDesc: {
    fontSize: 12,
    color: '#94A3B8',
    lineHeight: 17
  }
});
