import { App, cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { env } from './env';

export function getFirebaseApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }
  if (env.firebaseClientEmail && env.firebasePrivateKey) {
    return initializeApp({
      credential: cert({
        projectId: env.firebaseProjectId,
        clientEmail: env.firebaseClientEmail,
        privateKey: env.firebasePrivateKey,
      }),
      storageBucket: env.firebaseStorageBucket,
    });
  }
  // Works with GOOGLE_APPLICATION_CREDENTIALS or Firebase Emulator Suite
  // (FIREBASE_AUTH_EMULATOR_HOST / FIREBASE_STORAGE_EMULATOR_HOST)
  return initializeApp({
    projectId: env.firebaseProjectId,
    storageBucket: env.firebaseStorageBucket,
  });
}

export const getFirebaseAdmin = getFirebaseApp;
