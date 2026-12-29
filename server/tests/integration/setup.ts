import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { FirebaseService } from '../../src/services/FirebaseService';

let replSet: MongoMemoryReplSet | null = null;

export const MOCK_FIREBASE_USERS: Record<
  string,
  { uid: string; email: string; name: string }
> = {
  'token-alice': { uid: 'fb_alice', email: 'alice@skillhood.app', name: 'Alice' },
  'token-bob': { uid: 'fb_bob', email: 'bob@skillhood.app', name: 'Bob' },
  'token-charlie': { uid: 'fb_charlie', email: 'charlie@skillhood.app', name: 'Charlie' },
};

/**
 * ISO time `dayOffset` days after a base day that is always ~30 days in the future,
 * so tests never start failing just because the calendar moved past a hard-coded date.
 */
export function futureIso(dayOffset: number, hhmm: string): string {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + 30 + dayOffset);
  const [h, m] = hhmm.split(':').map(Number);
  base.setUTCHours(h, m, 0, 0);
  return base.toISOString();
}

export const revokedTokens = new Set<string>();
export const disabledUids = new Set<string>();

export async function setupTestDb(): Promise<void> {
  if (process.env.TEST_MONGODB_URI) {
    await mongoose.connect(process.env.TEST_MONGODB_URI);
    return;
  }
  replSet = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger' },
  });
  const uri = replSet.getUri();
  await mongoose.connect(uri);
}

export async function clearTestDb(): Promise<void> {
  const collections = mongoose.connection.collections;
  for (const key of Object.keys(collections)) {
    await collections[key].deleteMany({});
  }
}

export async function teardownTestDb(): Promise<void> {
  await mongoose.disconnect();
  if (replSet) {
    await replSet.stop();
    replSet = null;
  }
}

export function mockFirebaseService(): {
  verifySpy: jest.SpyInstance;
  revokeSpy: jest.SpyInstance;
  deleteSpy: jest.SpyInstance;
  pushSpy: jest.SpyInstance;
} {
  revokedTokens.clear();
  disabledUids.clear();

  const verifySpy = jest
    .spyOn(FirebaseService, 'verifyIdToken')
    .mockImplementation(async (token: string, checkRevoked = true) => {
      if (token === 'expired' || token === 'tampered') {
        throw new Error('Firebase token invalid or expired');
      }
      if (checkRevoked && revokedTokens.has(token)) {
        throw new Error('Firebase token revoked');
      }
      const user = MOCK_FIREBASE_USERS[token];
      if (!user) {
        throw new Error('Unknown token');
      }
      if (disabledUids.has(user.uid)) {
        throw new Error('User disabled');
      }
      return user;
    });

  const revokeSpy = jest
    .spyOn(FirebaseService, 'revokeRefreshTokens')
    .mockImplementation(async (uid: string) => {
      for (const [tok, u] of Object.entries(MOCK_FIREBASE_USERS)) {
        if (u.uid === uid) {
          revokedTokens.add(tok);
        }
      }
    });

  const deleteSpy = jest
    .spyOn(FirebaseService, 'deleteUser')
    .mockImplementation(async (uid: string) => {
      disabledUids.add(uid);
    });

  const pushSpy = jest
    .spyOn(FirebaseService, 'sendPushNotification')
    .mockResolvedValue(undefined);

  return { verifySpy, revokeSpy, deleteSpy, pushSpy };
}
