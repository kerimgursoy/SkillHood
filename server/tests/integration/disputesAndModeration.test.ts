import request from 'supertest';
import { createApp } from '../../src/app';
import {
  AuditLog,
  AvailabilitySlot,
  LiveSession,
  ServiceRequest,
  SkillCategory,
  SkillListing,
  Transaction,
  User,
} from '../../src/models';
import { DisputeService } from '../../src/services/DisputeService';
import { clearTestDb, futureIso, mockFirebaseService, setupTestDb, teardownTestDb } from './setup';

const app = createApp();
const HOUR = 60 * 60 * 1000;

async function walletOf(userId: string) {
  const u = await User.findById(userId).lean();
  return u!.wallet;
}

describe('Integration: Live disputes, moderator resolution & stale-session sweep (DISP-001..004)', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    mockFirebaseService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  async function setupActors() {
    const register = (token: string, username: string, email: string) =>
      request(app).post('/api/auth/register').set('Authorization', `Bearer ${token}`).send({ username, email });

    const alice = (await register('token-alice', 'alice_teacher', 'alice@skillhood.app')).body.user;
    const bob = (await register('token-bob', 'bob_learner', 'bob@skillhood.app')).body.user;
    const charlie = (await register('token-charlie', 'charlie_mod', 'charlie@skillhood.app')).body.user;

    const category = await SkillCategory.create({ name: 'Music', base_skill_value: 1.3 });
    const liveListing = await SkillListing.create({
      user_id: alice._id,
      category_id: category._id,
      title: 'Live Guitar Lesson',
      description: 'Interactive 1-on-1 beginner guitar coaching session.',
      exchange_type: 'LIVE',
      tier_level: 'BEGINNER',
    });
    const serviceListing = await SkillListing.create({
      user_id: alice._id,
      category_id: category._id,
      title: 'Song arrangement',
      description: 'I arrange your song for acoustic guitar and send the tabs.',
      exchange_type: 'SERVICE',
      tier_level: 'INTERMEDIATE',
    });
    return { alice, bob, charlie, liveListing, serviceListing };
  }

  async function bookLive(listingId: string, hhmm: string) {
    const [h, m] = hhmm.split(':').map(Number);
    const endHH = `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    const listing = await SkillListing.findById(listingId).lean();
    const slot = await AvailabilitySlot.create({
      user_id: listing!.user_id,
      start_time: new Date(futureIso(5, hhmm)),
      end_time: new Date(futureIso(5, endHH)),
      is_booked: false,
    });
    const res = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listingId,
        slot_id: slot._id.toString(),
        scheduled_start: futureIso(5, hhmm),
        duration_minutes: 60,
      });
    expect(res.status).toBe(201);
    return res.body.live_session as { _id: string; agreed_credits: number };
  }

  /** Bookings must be in the future; tests then move the session back in time. */
  async function moveStart(sessionId: string, msAgo: number) {
    await LiveSession.updateOne({ _id: sessionId }, { $set: { scheduled_start: new Date(Date.now() - msAgo) } });
  }

  test('DISP-001: learner disputes a no-show, moderator SPLITs; credits conserved, audited, cannot resolve twice', async () => {
    const { alice, bob, charlie, liveListing } = await setupActors();
    const live = await bookLive(liveListing._id.toString(), '14:00');
    const id = live._id;
    const amount = live.agreed_credits;

    // Before the start: dispute is refused (cancel gives a full refund instead).
    const early = await request(app)
      .post(`/api/liveexchanges/${id}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Teacher did not join' });
    expect(early.status).toBe(409);

    await moveStart(id, 2 * HOUR);

    // Outsiders cannot dispute someone else's session.
    const outsider = await request(app)
      .post(`/api/liveexchanges/${id}/dispute`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ reason: 'Teacher did not join' });
    expect(outsider.status).toBe(403);

    const dispute = await request(app)
      .post(`/api/liveexchanges/${id}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Teacher never joined the call' });
    expect(dispute.status).toBe(200);
    expect(dispute.body.live_session.status).toBe('DISPUTED');
    expect((await Transaction.findOne({ reference_exchange_id: id }).lean())?.status).toBe('DISPUTED');

    // Frozen: neither confirm, cancel nor a second dispute can move the credits.
    const confirm = await request(app).post(`/api/liveexchanges/${id}/confirm`).set('Authorization', 'Bearer token-alice');
    expect(confirm.status).toBe(409);
    const cancel = await request(app).post(`/api/liveexchanges/${id}/cancel`).set('Authorization', 'Bearer token-bob');
    expect(cancel.status).toBe(409);
    const again = await request(app)
      .post(`/api/liveexchanges/${id}/dispute`)
      .set('Authorization', 'Bearer token-alice')
      .send({ reason: 'I was there, he was not' });
    expect(again.status).toBe(409);

    // Regular users cannot reach moderation.
    const notMod = await request(app).get('/api/moderation/disputes').set('Authorization', 'Bearer token-bob');
    expect(notMod.status).toBe(403);

    await User.updateOne({ _id: charlie._id }, { $set: { role: 'MODERATOR' } });

    const queue = await request(app).get('/api/moderation/disputes').set('Authorization', 'Bearer token-charlie');
    expect(queue.status).toBe(200);
    expect(queue.body.total).toBe(1);
    expect(queue.body.disputes[0]).toMatchObject({
      exchange_type: 'LIVE',
      dispute_reason: 'Teacher never joined the call',
    });
    expect(queue.body.disputes[0].requester.username).toBe('bob_learner');

    // SPLIT without a percentage is a validation error.
    const badSplit = await request(app)
      .post(`/api/moderation/disputes/LIVE/${id}/resolve`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ outcome: 'SPLIT', note: 'Teacher joined 30 minutes late' });
    expect(badSplit.status).toBe(400);

    const aliceBefore = await walletOf(alice._id);
    const bobBefore = await walletOf(bob._id);

    const resolve = await request(app)
      .post(`/api/moderation/disputes/LIVE/${id}/resolve`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ outcome: 'SPLIT', provider_percent: 40, note: 'Teacher joined 30 minutes late' });
    expect(resolve.status).toBe(200);
    expect(resolve.body.exchange.status).toBe('RESOLVED');
    expect(resolve.body.transaction.status).toBe('SPLIT');

    const toAlice = resolve.body.resolution.provider_credits;
    const toBob = resolve.body.resolution.requester_credits;
    expect(toAlice).toBeCloseTo(amount * 0.4, 2);
    expect(toAlice + toBob).toBeCloseTo(amount, 2); // nothing created or lost

    const aliceAfter = await walletOf(alice._id);
    const bobAfter = await walletOf(bob._id);
    expect(aliceAfter.available_balance).toBeCloseTo(aliceBefore.available_balance + toAlice, 2);
    expect(aliceAfter.lifetime_earned).toBeCloseTo(aliceBefore.lifetime_earned + toAlice, 2);
    expect(bobAfter.available_balance).toBeCloseTo(bobBefore.available_balance + toBob, 2);
    expect(bobAfter.escrow_balance).toBeCloseTo(0, 2);

    const audit = await AuditLog.findOne({ action: 'DISPUTE_RESOLVED' }).lean();
    expect(audit?.user_id.toString()).toBe(charlie._id);
    expect(audit?.metadata).toMatchObject({ outcome: 'SPLIT', exchange_type: 'LIVE', provider_percent: 40 });

    const twice = await request(app)
      .post(`/api/moderation/disputes/LIVE/${id}/resolve`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ outcome: 'PAY_PROVIDER', note: 'Changed my mind' });
    expect(twice.status).toBe(409);

    // Resolved disputes don't unlock ratings.
    const rate = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-bob')
      .send({ exchange_id: id, rating: 1, feedback: 'no show' });
    expect(rate.status).toBe(400);
    expect(rate.body.error?.message ?? rate.body.message).toMatch(/completed/i);
  });

  test('DISP-002: SERVICE dispute -> PAY_PROVIDER; a moderator cannot resolve a dispute they are part of', async () => {
    const { alice, bob, charlie, serviceListing } = await setupActors();

    const created = await request(app)
      .post('/api/serviceexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({ skill_id: serviceListing._id.toString(), description: 'Please arrange Wonderwall in drop D tuning.' });
    expect(created.status).toBe(201);
    const serviceId = created.body.service_request._id;
    const amount = created.body.service_request.agreed_credits;

    await request(app)
      .put(`/api/serviceexchanges/${serviceId}/status`)
      .set('Authorization', 'Bearer token-alice')
      .send({ status: 'ACCEPTED' });

    const dispute = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Delivered the wrong song' });
    expect(dispute.status).toBe(200);
    expect(dispute.body.service_request.disputed_at).toBeTruthy();

    // Alice is a moderator AND the provider: conflict of interest.
    await User.updateMany({ _id: { $in: [alice._id, charlie._id] } }, { $set: { role: 'MODERATOR' } });
    const own = await request(app)
      .post(`/api/moderation/disputes/SERVICE/${serviceId}/resolve`)
      .set('Authorization', 'Bearer token-alice')
      .send({ outcome: 'PAY_PROVIDER', note: 'I did the work' });
    expect(own.status).toBe(403);

    // Wrong type in the URL -> not found, nothing moves.
    const wrongType = await request(app)
      .post(`/api/moderation/disputes/LIVE/${serviceId}/resolve`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ outcome: 'PAY_PROVIDER', note: 'Deliverable matches the request' });
    expect(wrongType.status).toBe(404);

    const aliceBefore = await walletOf(alice._id);
    const resolve = await request(app)
      .post(`/api/moderation/disputes/SERVICE/${serviceId}/resolve`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ outcome: 'PAY_PROVIDER', note: 'Deliverable matches the request' });
    expect(resolve.status).toBe(200);
    expect(resolve.body.transaction.status).toBe('COMPLETED');

    const aliceAfter = await walletOf(alice._id);
    expect(aliceAfter.available_balance).toBeCloseTo(aliceBefore.available_balance + amount, 2);
    expect((await walletOf(bob._id)).escrow_balance).toBeCloseTo(0, 2);

    const sr = await ServiceRequest.findById(serviceId).lean();
    expect(sr?.status).toBe('RESOLVED');
    expect(sr?.resolution?.outcome).toBe('PAY_PROVIDER');

    // A resolved request can't be signed off, re-disputed or moved on.
    const signOff = await request(app).post(`/api/serviceexchanges/${serviceId}/sign-off`).set('Authorization', 'Bearer token-bob');
    expect(signOff.status).toBe(409);
    const reDispute = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Still unhappy with it' });
    expect(reDispute.status).toBe(409);
  });

  test('DISP-003: REFUND_REQUESTER returns the full escrow to the learner', async () => {
    const { alice, bob, charlie, liveListing } = await setupActors();
    const live = await bookLive(liveListing._id.toString(), '10:00');
    await moveStart(live._id, 3 * HOUR);
    await request(app)
      .post(`/api/liveexchanges/${live._id}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Teacher never showed up' });

    await User.updateOne({ _id: charlie._id }, { $set: { role: 'ADMIN' } });
    const aliceBefore = await walletOf(alice._id);
    const res = await request(app)
      .post(`/api/moderation/disputes/LIVE/${live._id}/resolve`)
      .set('Authorization', 'Bearer token-charlie')
      .send({ outcome: 'REFUND_REQUESTER', note: 'Teacher admitted the no-show' });
    expect(res.status).toBe(200);
    expect(res.body.transaction.status).toBe('REFUNDED');

    const bobAfter = await walletOf(bob._id);
    expect(bobAfter.available_balance).toBeCloseTo(100, 2);
    expect(bobAfter.escrow_balance).toBeCloseTo(0, 2);
    expect((await walletOf(alice._id)).available_balance).toBeCloseTo(aliceBefore.available_balance, 2);
  });

  test('DISP-004: stale sweep pays the teacher when someone confirmed, refunds when nobody did, skips fresh/disputed sessions', async () => {
    const { alice, bob, charlie, liveListing } = await setupActors();
    const confirmedByTeacher = await bookLive(liveListing._id.toString(), '09:00');
    const ghosted = await bookLive(liveListing._id.toString(), '11:00');
    const recent = await bookLive(liveListing._id.toString(), '13:00');
    const disputed = await bookLive(liveListing._id.toString(), '15:00');

    await moveStart(confirmedByTeacher._id, 72 * HOUR);
    await moveStart(ghosted._id, 72 * HOUR);
    await moveStart(recent._id, 2 * HOUR); // still inside the 48h window
    await moveStart(disputed._id, 72 * HOUR);

    const confirm = await request(app)
      .post(`/api/liveexchanges/${confirmedByTeacher._id}/confirm`)
      .set('Authorization', 'Bearer token-alice');
    expect(confirm.status).toBe(200);
    expect(confirm.body.settled).toBe(false); // learner never confirms

    await request(app)
      .post(`/api/liveexchanges/${disputed._id}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Session was cut short' });

    const aliceBefore = await walletOf(alice._id);
    const bobBefore = await walletOf(bob._id);

    // Only moderators can trigger the sweep by hand.
    const denied = await request(app)
      .post('/api/moderation/maintenance/settle-stale-sessions')
      .set('Authorization', 'Bearer token-bob');
    expect(denied.status).toBe(403);

    await User.updateOne({ _id: charlie._id }, { $set: { role: 'MODERATOR' } });
    const sweep = await request(app)
      .post('/api/moderation/maintenance/settle-stale-sessions')
      .set('Authorization', 'Bearer token-charlie');
    expect(sweep.status).toBe(200);
    expect(sweep.body).toEqual({ paid_teacher: 1, refunded_learner: 1, skipped: 0 });

    const paid = await LiveSession.findById(confirmedByTeacher._id).lean();
    expect(paid?.status).toBe('COMPLETED');
    expect(paid?.auto_settled_at).toBeTruthy();
    expect((await LiveSession.findById(ghosted._id).lean())?.status).toBe('CANCELLED');
    expect((await LiveSession.findById(recent._id).lean())?.status).toBe('SCHEDULED');
    expect((await LiveSession.findById(disputed._id).lean())?.status).toBe('DISPUTED');

    const aliceAfter = await walletOf(alice._id);
    const bobAfter = await walletOf(bob._id);
    expect(aliceAfter.available_balance).toBeCloseTo(
      aliceBefore.available_balance + confirmedByTeacher.agreed_credits,
      2
    );
    expect(bobAfter.available_balance).toBeCloseTo(bobBefore.available_balance + ghosted.agreed_credits, 2);
    // Recent + disputed sessions are still held.
    expect(bobAfter.escrow_balance).toBeCloseTo(recent.agreed_credits + disputed.agreed_credits, 2);

    expect(await AuditLog.countDocuments({ action: 'LIVE_AUTO_SETTLED' })).toBe(2);

    // Running it again is a no-op.
    expect(await DisputeService.autoSettleStaleLiveSessions()).toEqual({
      paid_teacher: 0,
      refunded_learner: 0,
      skipped: 0,
    });
  });
});
