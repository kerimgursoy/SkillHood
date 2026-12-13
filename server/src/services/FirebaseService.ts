import crypto from 'crypto';
import { getAuth } from 'firebase-admin/auth';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage } from 'firebase-admin/storage';
import { getFirebaseApp } from '../config/firebase';
import { env } from '../config/env';

export interface DecodedFirebaseUser {
  uid: string;
  email?: string;
  name?: string;
}

export class FirebaseService {
  static async verifyIdToken(token: string, checkRevoked = true): Promise<DecodedFirebaseUser> {
    const auth = getAuth(getFirebaseApp());
    const decoded = await auth.verifyIdToken(token, checkRevoked);
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    };
  }

  static async revokeRefreshTokens(firebaseUid: string): Promise<void> {
    await getAuth(getFirebaseApp()).revokeRefreshTokens(firebaseUid);
  }

  /**
   * Permanently removes the Firebase Auth account (email + password hash) for KVKK/GDPR erasure.
   * Deleting a user also invalidates their refresh tokens.
   */
  static async deleteUser(firebaseUid: string): Promise<void> {
    try {
      await getAuth(getFirebaseApp()).deleteUser(firebaseUid);
    } catch (err) {
      // Already gone (e.g. a retry after a partial failure) -> nothing left to erase.
      if ((err as { code?: string })?.code === 'auth/user-not-found') return;
      throw err;
    }
  }

  static async disableUser(firebaseUid: string): Promise<void> {
    const auth = getAuth(getFirebaseApp());
    await auth.revokeRefreshTokens(firebaseUid);
    await auth.updateUser(firebaseUid, { disabled: true });
  }

  static async sendPushNotification(
    fcmTokens: string[],
    payload: { title: string; body: string; data?: Record<string, string> }
  ): Promise<void> {
    if (!fcmTokens || fcmTokens.length === 0) {
      return;
    }
    const expoTokens = fcmTokens.filter((t) => /^(Exponent|Expo)PushToken\[/.test(t));
    const nativeTokens = fcmTokens.filter((t) => !/^(Exponent|Expo)PushToken\[/.test(t));

    if (nativeTokens.length > 0) {
      await getMessaging(getFirebaseApp()).sendEachForMulticast({
        tokens: nativeTokens,
        notification: {
          title: payload.title,
          body: payload.body,
        },
        data: payload.data,
      });
    }

    if (expoTokens.length > 0) {
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(
          expoTokens.map((to) => ({
            to,
            title: payload.title,
            body: payload.body,
            data: payload.data ?? {},
            sound: 'default',
          }))
        ),
      });
    }
  }

  static async uploadFile(
    buffer: Buffer,
    storagePath: string,
    contentType = 'application/octet-stream'
  ): Promise<string> {
    const bucket = getStorage(getFirebaseApp()).bucket(env.firebaseStorageBucket);
    const file = bucket.file(storagePath);
    const downloadToken = crypto.randomUUID();
    await file.save(buffer, {
      contentType,
      resumable: false,
      metadata: {
        contentType,
        metadata: {
          firebaseStorageDownloadTokens: downloadToken,
        },
      },
    });
    const encodedPath = encodeURIComponent(storagePath);
    return `https://firebasestorage.googleapis.com/v0/b/${encodeURIComponent(
      env.firebaseStorageBucket
    )}/o/${encodedPath}?alt=media&token=${downloadToken}`;
  }

  static async deleteFileByUrl(fileUrl: string): Promise<void> {
    try {
      const parsed = new URL(fileUrl);
      if (parsed.hostname !== 'firebasestorage.googleapis.com') return;
      const match = parsed.pathname.match(/^\/v0\/b\/([^/]+)\/o\/(.+)$/);
      if (!match) return;
      const bucketName = decodeURIComponent(match[1]);
      const storagePath = decodeURIComponent(match[2]);
      await getStorage(getFirebaseApp())
        .bucket(bucketName)
        .file(storagePath)
        .delete({ ignoreNotFound: true });
    } catch {
      // Best-effort cleanup: never fail profile updates if an old file is already missing.
    }
  }

  static async uploadDeliverable(
    buffer: Buffer,
    storagePath: string,
    contentType = 'application/octet-stream'
  ): Promise<string> {
    return FirebaseService.uploadFile(buffer, storagePath, contentType);
  }
}
