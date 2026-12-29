import request from 'supertest';
import { createApp } from '../../src/app';
import { resetFailedLoginTrackerForTests } from '../../src/controllers/AuthController';
import { AuditLog, SkillCategory, SkillListing, Transaction, User } from '../../src/models';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb } from './setup';

const app = createApp();

describe('Integration: Authentication & Privacy (AUTH-001..004, PRIV-001..004)', () => {
  let spies: ReturnType<typeof mockFirebaseService>;

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    resetFailedLoginTrackerForTests();
    spies = mockFirebaseService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('AUTH-001 & AUTH-002: registers new user with 100.00 credits, rejects duplicates, verifies tokens', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_k', email: 'alice@skillhood.app', bio: 'Guitarist' });

    expect(res.status).toBe(201);
    expect(res.body.user.wallet.available_balance).toBe(100);
    expect(res.body.user.wallet.escrow_balance).toBe(0);

    // Duplicate email/uid returns 409
    const dup = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_k2', email: 'alice@skillhood.app' });
    expect(dup.status).toBe(409);

    // Login updates last_login_at and stores fcm_token
    const loginRes = await request(app)
      .post('/api/auth/login')
      .set('Authorization', 'Bearer token-alice')
      .send({ fcm_token: 'fcm_device_1' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.last_login_at).toBeTruthy();

    const dbUser = await User.findById(res.body.user._id).lean();
    expect(dbUser?.fcm_tokens).toContain('fcm_device_1');

    // Refresh token, get profile, update profile & consent, get dashboard
    const refreshRes = await request(app)
      .post('/api/auth/refresh-token')
      .set('Authorization', 'Bearer token-alice');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.session.valid).toBe(true);

    const meRes = await request(app)
      .get('/api/users/me')
      .set('Authorization', 'Bearer token-alice');
    expect(meRes.status).toBe(200);

    const updateRes = await request(app)
      .put('/api/users/me')
      .set('Authorization', 'Bearer token-alice')
      .send({
        bio: 'Updated acoustic guitarist bio',
        fcm_token: 'fcm_device_2',
        notification_preferences: { push_enabled: true, email_enabled: false },
        consent: { kvkk_accepted: true, gdpr_accepted: true, marketing_opt_in: true },
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.user.bio).toBe('Updated acoustic guitarist bio');

    const withTwoTokens = await User.findById(res.body.user._id).lean();
    expect(withTwoTokens?.fcm_tokens).toEqual(expect.arrayContaining(['fcm_device_1', 'fcm_device_2']));

    const removeTokenRes = await request(app)
      .put('/api/users/me')
      .set('Authorization', 'Bearer token-alice')
      .send({ remove_fcm_token: 'fcm_device_2' });
    expect(removeTokenRes.status).toBe(200);
    const afterRemove = await User.findById(res.body.user._id).lean();
    expect(afterRemove?.fcm_tokens).not.toContain('fcm_device_2');
    expect(afterRemove?.fcm_tokens).toContain('fcm_device_1');

    const dashRes = await request(app)
      .get('/api/users/dashboard')
      .set('Authorization', 'Bearer token-alice');
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.wallet.available_balance).toBe(100);
  });

  test('AUTH-002, AUTH-003, AUTH-004: rejects missing/expired/revoked tokens and supports logout revocation + lockout', async () => {
    await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_k', email: 'alice@skillhood.app' });

    // Missing, expired, tampered tokens -> 401
    expect((await request(app).get('/api/users/me')).status).toBe(401);
    expect(
      (await request(app).get('/api/users/me').set('Authorization', 'Bearer expired')).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/users/me').set('Authorization', 'Bearer tampered')).status
    ).toBe(401);

    // Logout revokes token & clears FCM token
    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Authorization', 'Bearer token-alice')
      .send({});
    expect(logoutRes.status).toBe(200);
    expect(spies.revokeSpy).toHaveBeenCalledWith('fb_alice');

    // Revoked token rejected on protected route
    const afterLogout = await request(app)
      .get('/api/users/me')
      .set('Authorization', 'Bearer token-alice');
    expect(afterLogout.status).toBe(401);

    // Repeated failed login attempts lock account after 5 attempts
    for (let i = 0; i < 4; i++) {
      const attempt = await request(app)
        .post('/api/auth/failed-login')
        .send({ email: 'alice@skillhood.app' });
      expect(attempt.status).toBe(200);
      expect(attempt.body.locked).toBe(false);
    }
    const fifth = await request(app)
      .post('/api/auth/failed-login')
      .send({ email: 'alice@skillhood.app' });
    expect(fifth.status).toBe(423);
  });

  test('PRIV-002 & PRIV-003: GDPR/KVKK data export logs audit entry and account deletion anonymizes PII while keeping transactions', async () => {
    const aliceReg = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_k', email: 'alice@skillhood.app' });
    const bobReg = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_m', email: 'bob@skillhood.app' });

    const category = await SkillCategory.create({ name: 'Music', base_skill_value: 1.3 });
    await SkillListing.create({
      user_id: aliceReg.body.user._id,
      category_id: category._id,
      title: 'Alice Guitar Class',
      description: 'Learn acoustic guitar chords',
      exchange_type: 'LIVE',
      tier_level: 'BEGINNER',
      is_active: true,
    });

    await Transaction.create({
      sender_id: bobReg.body.user._id,
      receiver_id: aliceReg.body.user._id,
      exchange_type: 'LIVE',
      reference_exchange_id: category._id,
      amount: 15,
      factor_breakdown: {
        base_rate: 10,
        skill_value: 1.3,
        demand_factor: 1.0,
        reputation_factor: 1.15,
        total_credits: 15,
      },
      idempotency_key: 'tx_priv_test',
      status: 'COMPLETED',
    });

    // Export
    const exportRes = await request(app)
      .get('/api/users/me/export')
      .set('Authorization', 'Bearer token-alice');
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.user.email).toBe('alice@skillhood.app');
    expect(exportRes.body.listings).toHaveLength(1);
    expect(exportRes.body.transactions).toHaveLength(1);

    const exportAudit = await AuditLog.findOne({
      user_id: aliceReg.body.user._id,
      action: 'DATA_EXPORT',
    });
    expect(exportAudit).toBeTruthy();

    // Delete account
    const delRes = await request(app)
      .delete('/api/users/me')
      .set('Authorization', 'Bearer token-alice');
    expect(delRes.status).toBe(200);
    expect(spies.deleteSpy).toHaveBeenCalledWith('fb_alice');

    const anonymized = await User.findById(aliceReg.body.user._id).lean();
    expect(anonymized?.is_active).toBe(false);
    expect(anonymized?.email).not.toBe('alice@skillhood.app');
    expect(anonymized?.fcm_tokens).toHaveLength(0);

    const listings = await SkillListing.find({ user_id: aliceReg.body.user._id }).lean();
    expect(listings[0].is_active).toBe(false);

    // Financial transaction preserved
    const preservedTx = await Transaction.findOne({ idempotency_key: 'tx_priv_test' }).lean();
    expect(preservedTx).toBeTruthy();

    // Deleted user cannot access protected routes
    const denied = await request(app)
      .get('/api/users/me')
      .set('Authorization', 'Bearer token-alice');
    expect(denied.status).toBe(401);
  });
});
