// SDAS Anonymous Push Notification Registration & Notification Handler
// Integrates with expo-notifications and Supabase push_tokens table

import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { SUPABASE_CONFIG } from './supabaseClient';
import { APP_VERSION } from './updateService';
import { translations } from './i18n';

// EAS project id (needed by getExpoPushTokenAsync in standalone APK builds)
let EAS_PROJECT_ID = 'f1d29dc5-1b3d-4e26-8992-93d1fed12716';
try {
  // eslint-disable-next-line global-require
  const Constants = require('expo-constants').default;
  EAS_PROJECT_ID = Constants?.expoConfig?.extra?.eas?.projectId || EAS_PROJECT_ID;
} catch (e) {
  // expo-constants ships with expo; keep the app.json value if it cannot be read
}

// The same alert can arrive twice while the app is open: as a push and through realtime.
// Show it once.
const shownAlerts = new Set();

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    const id = notification?.request?.content?.data?.alertId;
    const repeated = id != null && shownAlerts.has(String(id));
    if (id != null) shownAlerts.add(String(id));
    return {
      shouldShowBanner: !repeated,
      shouldShowList: !repeated,
      shouldPlaySound: !repeated,
      shouldSetBadge: false
    };
  }
});

/**
 * Register device for push notifications and save to Supabase push_tokens
 */
export async function registerForPushNotificationsAsync(language = 'en') {
  let token = null;

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('sdas_flood_alerts', {
        name: 'SDAS Dam Flood Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#EF4444',
        sound: 'default'
      });
    }

    if (Device.isDevice) {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        return { success: false, token: null, status: 'PERMISSION_DENIED' };
      }

      // FIX: standalone builds need the projectId, otherwise no token is created
      const tokenData = await Notifications.getExpoPushTokenAsync({ projectId: EAS_PROJECT_ID }).catch((e) => {
        console.warn('[SDAS Notifications] getExpoPushTokenAsync fallback:', e.message);
        return null;
      });

      token = tokenData ? tokenData.data : null;
    } else {
      // FIX: emulators cannot receive push messages; do not store a fake token
      return { success: false, token: null, status: 'NOT_A_DEVICE' };
    }

    if (token) {
      // Store in Supabase push_tokens table (with ON CONFLICT do update)
      // FIX: without on_conflict=token, PostgREST checks only the primary key (id), so a phone
      // registering again hit the UNIQUE(token) constraint and got HTTP 409.
      const res = await fetch(`${SUPABASE_CONFIG.URL}/rest/v1/push_tokens?on_conflict=token`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_CONFIG.PUBLISHABLE_KEY,
          Authorization: `Bearer ${SUPABASE_CONFIG.PUBLISHABLE_KEY}`,
          'Content-Type': 'application/json',
          // FIX: merge-duplicates needs UPDATE rights that the public app does not have, so a
          // second registration of the same phone failed. Ignore duplicates instead.
          Prefer: 'resolution=ignore-duplicates'
        },
        body: JSON.stringify({
          token,
          language,
          app_version: APP_VERSION,
          platform: Platform.OS
        })
      });

      if (!res.ok) {
        console.warn('[SDAS Notifications] Push token store returned status:', res.status);
      }
    }

    return { success: true, token, status: 'REGISTERED' };
  } catch (err) {
    console.warn('[SDAS Notifications] Error registering push notifications:', err.message);
    return { success: false, token: null, status: 'ERROR', error: err.message };
  }
}

/**
 * Show a phone notification for a new alert row from Supabase (stage change or operator alert).
 * Called from the app's realtime subscription, so it works while the app is open or in the
 * background. A closed app gets its message from the Edge Function in supabase/functions.
 * NORMAL is the all-clear.
 */
export async function showStageNotification(alertRow, t = translations.en) {
  try {
    const title = t.alertTitle[alertRow?.stage];
    if (!title) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: `${STAGE_ICON[alertRow.stage]} ${title} - ${t.damName}`,
        body: alertText(alertRow, t),
        data: { stage: alertRow.stage, alertId: alertRow.id },
        sound: true
      },
      trigger: Platform.OS === 'android' ? { channelId: 'sdas_flood_alerts' } : null
    });
  } catch (err) {
    console.warn('[SDAS Notifications] showStageNotification failed:', err.message);
  }
}

const STAGE_ICON = { NORMAL: '✅', PRE_WARNING: '⚠️', CLEAR_AREA: '⚠️', DANGER: '🚨', SENSOR_FAULT: 'ℹ️' };

// Alert messages are stored in English. In Sinhala and Tamil the advice for the stage comes first.
export function alertText(alertRow, t) {
  const advice = t.stageSub[alertRow.stage] || '';
  if (t === translations.en) return alertRow.message || advice;
  return [advice, alertRow.message].filter(Boolean).join('\n');
}
