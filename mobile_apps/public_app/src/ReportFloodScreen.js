import React, { useEffect, useState } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Image,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView
} from 'react-native';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from './supabaseClient';
import { DAM_COORDINATES, calculateDistanceKm } from './locationService';
import { useThemed } from './theme';
import { PressableScale } from './brand/motion';

const PHOTO_BUCKET = 'flood-photos'; // Supabase Storage bucket (database/storage_flood_photos.sql)

export default function ReportFloodScreen({ t, onReportSubmitted, onBack }) {
  const { styles, c } = useThemed(lightStyles);
  const [description, setDescription] = useState('');
  const [locationName, setLocationName] = useState('');
  const [gps, setGps] = useState(null); // { latitude, longitude, accuracy, distanceKm }
  const [gpsState, setGpsState] = useState('idle'); // idle | finding | ok | denied | failed
  const [photo, setPhoto] = useState(null); // { uri, mimeType }
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Real GPS (expo-location). Asked once when the screen opens; the citizen can retry.
  const findMyLocation = async () => {
    setGpsState('finding');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setGpsState('denied');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const { latitude, longitude, accuracy } = pos.coords;
      const distanceKm = calculateDistanceKm(latitude, longitude, DAM_COORDINATES.latitude, DAM_COORDINATES.longitude);
      setGps({ latitude, longitude, accuracy, distanceKm });
      setGpsState('ok');
      // Pre-fill a readable place name (works offline on most phones); the citizen can edit it.
      try {
        const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
        const name = [place?.street || place?.name, place?.city || place?.subregion || place?.district].filter(Boolean).join(', ');
        if (name) setLocationName((prev) => prev || name);
      } catch (e) {
        // place name is optional
      }
    } catch (err) {
      setGpsState('failed');
    }
  };

  useEffect(() => { findMyLocation(); }, []);

  // Real photo (expo-image-picker): camera or gallery
  const pickPhoto = async (fromCamera) => {
    try {
      const perm = fromCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', fromCamera ? 'Allow camera access to take a photo.' : 'Allow photo access to choose a photo.');
        return;
      }
      const options = { mediaTypes: ['images'], quality: 0.5, allowsEditing: false };
      const res = fromCamera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (!res.canceled && res.assets?.[0]) {
        setPhoto({ uri: res.assets[0].uri, mimeType: res.assets[0].mimeType || 'image/jpeg' });
      }
    } catch (err) {
      Alert.alert('Photo error', 'Could not open the camera or gallery.');
    }
  };

  // Upload to Supabase Storage; returns the public URL, or null if it failed.
  const uploadPhoto = async () => {
    if (!photo) return null;
    try {
      const file = await fetch(photo.uri);
      const bytes = await file.arrayBuffer();
      const ext = photo.mimeType.includes('png') ? 'png' : 'jpg';
      const path = `reports/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
      const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, bytes, { contentType: photo.mimeType, upsert: false });
      if (error) throw error;
      return supabase.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
    } catch (err) {
      console.warn('Photo upload failed:', err.message);
      return null;
    }
  };

  const handleSubmit = async () => {
    if (!description.trim()) {
      Alert.alert(t.reportFlood, 'Please enter a brief description of the flood situation.');
      return;
    }
    if (!locationName.trim()) {
      Alert.alert(t.location, 'Please type the village, road or landmark where you see the flooding.');
      return;
    }

    setIsSubmitting(true);
    try {
      const photoUrl = await uploadPhoto();
      if (photo && !photoUrl) {
        // keep going without the photo, but tell the citizen
        Alert.alert('Photo not uploaded', 'Your report will be sent without the photo.');
      }
      const hasGps = Boolean(gps);
      const { error } = await supabase
        .from('flood_reports')
        .insert([
          {
            dam_id: 'TABBOWA-01',
            reporter_name: 'Citizen (Public App)',
            location_name: hasGps ? locationName.trim() : `${locationName.trim()} (typed by citizen, no GPS)`,
            // The table needs coordinates; without GPS the dam location is stored and the name says so.
            latitude: hasGps ? gps.latitude : DAM_COORDINATES.latitude,
            longitude: hasGps ? gps.longitude : DAM_COORDINATES.longitude,
            distance_km: hasGps ? gps.distanceKm : null,
            description: description.trim(),
            photo_url: photoUrl,
            water_depth_est: null,
            status: 'PENDING'
          }
        ]);

      if (error) {
        console.warn('Supabase Insert Report Error:', error.message);
        Alert.alert('Report NOT Sent', 'Your report could not be sent. Check your internet connection and try again. In an emergency call 117.');
        return;
      }

      Alert.alert(
        '✓ ' + t.reportSuccess,
        'Your report has been sent to the dam operators. Nearby residents will be alerted once it is verified.',
        [{ text: 'OK', onPress: () => {
          setDescription('');
          setPhoto(null);
          if (onReportSubmitted) onReportSubmitted();
        }}]
      );
    } catch (err) {
      console.warn('Submit error:', err.message);
      Alert.alert('Report NOT Sent', 'Your report could not be sent. Check your internet connection and try again. In an emergency call 117.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const gpsText = {
    idle: 'Location not found yet',
    finding: 'Finding your location...',
    ok: gps ? `GPS ±${Math.round(gps.accuracy || 0)} m  •  ${gps.distanceKm} km from Tabbowa Dam` : '',
    denied: 'Location permission denied. Type the place below.',
    failed: 'Could not get GPS. Type the place below.'
  }[gpsState];

  return (
    <SafeAreaView style={styles.container}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.headerRow}>
        {onBack && (
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <Text style={styles.backArrow}>←</Text>
          </TouchableOpacity>
        )}
        <Text style={styles.headerTitle}>{t.reportFlood}</Text>
      </View>

      {/* GPS card (real location) */}
      <View style={[styles.gpsCard, gpsState === 'ok' && styles.gpsCardOk]}>
        <Text style={styles.gpsIcon}>{gpsState === 'ok' ? '📍' : gpsState === 'finding' ? '🛰️' : '⚠️'}</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.gpsTitle}>{gpsState === 'ok' ? 'Your location is attached' : 'Your location'}</Text>
          <Text style={styles.gpsSub}>{gpsText}</Text>
          {gps && (
            <Text style={styles.gpsCoords}>{gps.latitude.toFixed(5)}° N, {gps.longitude.toFixed(5)}° E</Text>
          )}
        </View>
        {gpsState === 'finding' ? (
          <ActivityIndicator color={c('#2563EB')} />
        ) : (
          <TouchableOpacity style={styles.changeBtn} onPress={findMyLocation}>
            <Text style={styles.changeBtnText}>{gpsState === 'ok' ? 'Refresh' : 'Try GPS'}</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Place name (always editable) */}
      <Text style={styles.sectionLabel}>{t.location}</Text>
      <TextInput
        style={styles.singleInput}
        value={locationName}
        onChangeText={setLocationName}
        placeholder="Village, road or landmark"
        placeholderTextColor={c('#94A3B8')}
        maxLength={120}
        returnKeyType="done"
      />

      {/* Photo (optional): camera or gallery */}
      <Text style={styles.sectionLabel}>{t.addPhoto}</Text>
      {photo ? (
        <View style={styles.photoPreviewWrapper}>
          <Image source={{ uri: photo.uri }} style={styles.photoPreview} />
          <TouchableOpacity style={styles.photoRemove} onPress={() => setPhoto(null)}>
            <Text style={styles.photoRemoveText}>✕ Remove photo</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.photoButtons}>
          <PressableScale containerStyle={{ flex: 1 }} style={styles.photoBtn} onPress={() => pickPhoto(true)}>
            <Text style={styles.photoBtnIcon}>📷</Text>
            <Text style={styles.photoBtnText}>Take photo</Text>
          </PressableScale>
          <PressableScale containerStyle={{ flex: 1 }} style={styles.photoBtn} onPress={() => pickPhoto(false)}>
            <Text style={styles.photoBtnIcon}>🖼️</Text>
            <Text style={styles.photoBtnText}>From gallery</Text>
          </PressableScale>
        </View>
      )}

      <Text style={styles.sectionLabel}>{t.description}</Text>
      <TextInput
        style={styles.textInput}
        multiline
        numberOfLines={4}
        placeholder={t.descPlaceholder}
        placeholderTextColor={c('#94A3B8')}
        value={description}
        onChangeText={setDescription}
      />

      <PressableScale style={[styles.submitBtn, isSubmitting && styles.submitBtnDisabled]} onPress={handleSubmit} disabled={isSubmitting}>
        {isSubmitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.submitBtnText}>{t.submitReport}</Text>}
      </PressableScale>
      <Text style={styles.footNote}>In an emergency call 117 (Disaster Management Centre).</Text>
    </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const lightStyles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  content: { padding: 18, paddingBottom: 40 },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  backBtn: { marginRight: 12, padding: 6 },
  backArrow: { fontSize: 24, color: '#1E293B', fontWeight: '700' },
  headerTitle: { fontSize: 20, fontWeight: '800', color: '#0F172A' },

  gpsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 16
  },
  gpsCardOk: { borderColor: '#BBF7D0', backgroundColor: '#F0FDF4' },
  gpsIcon: { fontSize: 24, marginRight: 12 },
  gpsTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  gpsSub: { fontSize: 12, color: '#475569', marginTop: 2 },
  gpsCoords: { fontSize: 11, color: '#64748B', marginTop: 2 },
  changeBtn: { paddingHorizontal: 12, paddingVertical: 7, backgroundColor: '#EFF6FF', borderRadius: 8, marginLeft: 8 },
  changeBtnText: { color: '#2563EB', fontSize: 12, fontWeight: '700' },

  sectionLabel: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 8 },
  singleInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: '#0F172A',
    marginBottom: 16
  },

  photoButtons: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  photoBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    paddingVertical: 18
  },
  photoBtnIcon: { fontSize: 26, marginBottom: 4 },
  photoBtnText: { fontSize: 13, fontWeight: '700', color: '#1E293B' },
  photoPreviewWrapper: { width: '100%', height: 190, borderRadius: 14, overflow: 'hidden', marginBottom: 16 },
  photoPreview: { width: '100%', height: '100%' },
  photoRemove: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8
  },
  photoRemoveText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },

  textInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 14,
    fontSize: 14,
    color: '#0F172A',
    minHeight: 100,
    textAlignVertical: 'top',
    marginBottom: 20
  },

  submitBtn: {
    backgroundColor: '#2563EB',
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    elevation: 4
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  footNote: { fontSize: 12, color: '#64748B', textAlign: 'center', marginTop: 12 }
});
