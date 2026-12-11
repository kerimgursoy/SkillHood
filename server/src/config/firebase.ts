import admin from 'firebase-admin';
import { env } from './env';

let initialized = false;

export function getFirebaseAdmin(): typeof admin {
  if (!initialized && admin.apps.length === 0) {
    if (env.firebaseClientEmail && env.firebasePrivateKey) {
      admin.initializeApp({
        credential: admin.credential.cert({
          projectId: env.firebaseProjectId,
          clientEmail: env.firebaseClientEmail,
          privateKey: env.firebasePrivateKey,
        }),
        storageBucket: env.firebaseStorageBucket,
      });
    } else {
      // Works with GOOGLE_APPLICATION_CREDENTIALS or Firebase Emulator Suite
      // (FIREBASE_AUTH_EMULATOR_HOST / FIREBASE_STORAGE_EMULATOR_HOST)
      admin.initializeApp({
        projectId: env.firebaseProjectId,
        storageBucket: env.firebaseStorageBucket,
      });
    }
    initialized = true;
  }
  return admin;
}
