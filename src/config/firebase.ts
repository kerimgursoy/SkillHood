import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FirebaseApp, getApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth, getReactNativePersistence, initializeAuth } from 'firebase/auth';

// Values come from the root .env file (EXPO_PUBLIC_* variables are inlined at build time).
// They identify the Firebase project; they are not secrets.
const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  throw new Error(
    'Firebase config missing. Create a .env file in the project root (see .env.example) and restart Expo.'
  );
}

// getApps() check: Expo's fast refresh re-runs this file, and initializing twice throws.
const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);

function createAuth(): Auth {
  // Web: the browser keeps the login in its own storage automatically.
  if (Platform.OS === 'web') return getAuth(app);
  // iOS/Android: tell Firebase to save the login in AsyncStorage,
  // otherwise the user is logged out every time the app restarts.
  try {
    return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    // Already initialized (fast refresh) -> reuse the existing instance.
    return getAuth(app);
  }
}

export const auth = createAuth();
