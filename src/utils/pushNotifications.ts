import { Platform } from 'react-native';
import * as Device from 'expo-device';
import {
  AndroidImportance,
  addNotificationReceivedListener,
  addNotificationResponseReceivedListener,
  getDevicePushTokenAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';

let handlerConfigured = false;

/** Configures foreground presentation once on native platforms (web is a no-op). */
export function configurePushNotificationHandler(): void {
  if (Platform.OS === 'web' || handlerConfigured) return;
  handlerConfigured = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/**
 * Requests notification permissions and fetches a push token for this physical device.
 * Returns the native FCM token on Android (used directly by Firebase Admin on the backend).
 * Gracefully returns null on web, simulators, denied permissions, or Expo Go without push support.
 */
export async function registerForPushTokenAsync(): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (!Device.isDevice) return null;

  configurePushNotificationHandler();

  try {
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync('default', {
        name: 'SkillHood Notifications',
        importance: AndroidImportance.DEFAULT,
        vibrationPattern: [0, 200, 150, 200],
      });
    }

    const { status: existingStatus } = await getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') {
      return null;
    }

    // Native device token: raw FCM registration token on Android (matches backend Firebase Admin).
    const deviceToken = await getDevicePushTokenAsync();
    if (typeof deviceToken?.data === 'string' && deviceToken.data.length > 0) {
      return deviceToken.data;
    }
    return null;
  } catch {
    // In Expo Go or environments without Firebase native config (google-services.json),
    // getDevicePushTokenAsync throws; never block login or show an intrusive error.
    return null;
  }
}

export interface PushNotificationData {
  type?: string;
  action_url?: string;
}

/**
 * Subscribes to foreground pushes and notification taps on native platforms.
 * Returns a cleanup function.
 */
export function subscribeToPushEvents(callbacks: {
  onReceived?: (data: PushNotificationData) => void;
  onTapped?: (data: PushNotificationData) => void;
}): () => void {
  if (Platform.OS === 'web') return () => {};

  configurePushNotificationHandler();

  const receivedSub = addNotificationReceivedListener((notification) => {
    const raw = (notification.request.content.data ?? {}) as Record<string, unknown>;
    callbacks.onReceived?.({
      type: typeof raw.type === 'string' ? raw.type : undefined,
      action_url: typeof raw.action_url === 'string' ? raw.action_url : undefined,
    });
  });

  const responseSub = addNotificationResponseReceivedListener((response) => {
    const raw = (response.notification.request.content.data ?? {}) as Record<string, unknown>;
    callbacks.onTapped?.({
      type: typeof raw.type === 'string' ? raw.type : undefined,
      action_url: typeof raw.action_url === 'string' ? raw.action_url : undefined,
    });
  });

  return () => {
    receivedSub.remove();
    responseSub.remove();
  };
}
