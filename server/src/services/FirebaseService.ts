import { getFirebaseAdmin } from '../config/firebase';
import { env } from '../config/env';

export interface DecodedFirebaseUser {
  uid: string;
  email?: string;
  name?: string;
}

export class FirebaseService {
  static async verifyIdToken(token: string, checkRevoked = true): Promise<DecodedFirebaseUser> {
    const admin = getFirebaseAdmin();
    const decoded = await admin.auth().verifyIdToken(token, checkRevoked);
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
    };
  }

  static async revokeRefreshTokens(firebaseUid: string): Promise<void> {
    const admin = getFirebaseAdmin();
    await admin.auth().revokeRefreshTokens(firebaseUid);
  }

  /**
   * Permanently removes the Firebase Auth account (email + password hash) for KVKK/GDPR erasure.
   * Deleting a user also invalidates their refresh tokens.
   */
  static async deleteUser(firebaseUid: string): Promise<void> {
    const admin = getFirebaseAdmin();
    try {
      await admin.auth().deleteUser(firebaseUid);
    } catch (err) {
      // Already gone (e.g. a retry after a partial failure) -> nothing left to erase.
      if ((err as { code?: string })?.code === 'auth/user-not-found') return;
      throw err;
    }
  }

  static async disableUser(firebaseUid: string): Promise<void> {
    const admin = getFirebaseAdmin();
    await admin.auth().revokeRefreshTokens(firebaseUid);
    await admin.auth().updateUser(firebaseUid, { disabled: true });
  }

  static async sendPushNotification(
    fcmTokens: string[],
    payload: { title: string; body: string; data?: Record<string, string> }
  ): Promise<void> {
    if (!fcmTokens || fcmTokens.length === 0) {
      return;
    }
    const admin = getFirebaseAdmin();
    await admin.messaging().sendEachForMulticast({
      tokens: fcmTokens,
      notification: {
        title: payload.title,
        body: payload.body,
      },
      data: payload.data,
    });
  }

  static async uploadDeliverable(buffer: Buffer, storagePath: string, contentType = 'application/octet-stream'): Promise<string> {
    const admin = getFirebaseAdmin();
    const bucket = admin.storage().bucket(env.firebaseStorageBucket);
    const file = bucket.file(storagePath);
    await file.save(buffer, { contentType, resumable: false });
    return `https://storage.googleapis.com/${env.firebaseStorageBucket}/${storagePath}`;
  }
}
