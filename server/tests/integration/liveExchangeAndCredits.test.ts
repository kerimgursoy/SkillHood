import request from 'supertest';
import { createApp } from '../../src/app';
import {
  AvailabilitySlot,
  LiveSession,
  Notification,
  SkillCategory,
  SkillListing,
  Transaction,
  User,
} from '../../src/models';
import { CreditEngineService, runInTransaction } from '../../src/services/CreditEngineService';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb, futureIso } from './setup';

const app = createApp();

describe('Integration: Live Exchange, Escrow & Credit Integrity (LIVE-001..003, CRED-003..005, NOTI-001..003)', () => {
  let spies: ReturnType<typeof mockFirebaseService>;

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    spies = mockFirebaseService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  async function setupExchangeActors() {
    const aliceRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_teacher', email: 'alice@skillhood.app', fcm_token: 'fcm_alice' });

    const bobRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_learner', email: 'bob@skillhood.app', fcm_token: 'fcm_bob' });

    await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-charlie')
      .send({ username: 'charlie_outsider', email: 'charlie@skillhood.app' });

    const category = await SkillCategory.create({ name: 'Music', base_skill_value: 1.3 });
    const listing = await SkillListing.create({
      user_id: aliceRes.body.user._id,
      category_id: category._id,
      title: 'Live Guitar Lesson',
      description: 'Interactive 1-on-1 beginner guitar coaching session.',
      exchange_type: 'LIVE',
      tier_level: 'BEGINNER',
      is_active: true,
    });

    const slot = await AvailabilitySlot.create({
      user_id: aliceRes.body.user._id,
      start_time: new Date(futureIso(31, '14:00')),
      end_time: new Date(futureIso(31, '15:00')),
      is_booked: false,
    });

    return {
      alice: aliceRes.body.user,
      bob: bobRes.body.user,
      listing,
      slot,
    };
  }

  test('LIVE-001, LIVE-002, NOTI-003: full booking -> dual confirmation -> atomic settlement (even if FCM fails)', async () => {
    const { alice, bob, listing, slot } = await setupExchangeActors();

    // Simulate FCM failure to verify NOTI-003 resilience
    spies.pushSpy.mockRejectedValue(new Error('Invalid FCM registration token'));

    // CRED-003: Calculate estimate < 100ms
    const estRes = await request(app)
      .post('/api/credits/calculate-estimate')
      .set('Authorization', 'Bearer token-bob')
      .send({ skill_id: listing._id.toString(), duration_minutes: 60 });
    expect(estRes.status).toBe(200);
    expect(estRes.body.calculation_ms).toBeLessThan(100);
    const expectedAmount = estRes.body.breakdown.total_credits;

    // Booking in the past -> 400
    const pastBook = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        slot_id: slot._id.toString(),
        scheduled_start: futureIso(-60, '14:00'),
        duration_minutes: 60,
      });
    expect(pastBook.status).toBe(400);

    // Booking at unavailable time -> 409
    const badBook = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        scheduled_start: futureIso(32, '14:00'),
        duration_minutes: 60,
      });
    expect(badBook.status).toBe(409);

    // Valid booking on Alice's open slot
    const bookRes = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        slot_id: slot._id.toString(),
        scheduled_start: futureIso(31, '14:00'),
        duration_minutes: 60,
      });
    expect(bookRes.status).toBe(201);
    const exchangeId = bookRes.body.live_session._id;

    // Check escrow locked on Bob
    const bobAfterBook = await User.findById(bob._id).lean();
    expect(bobAfterBook?.wallet.available_balance).toBeCloseTo(100 - expectedAmount, 2);
    expect(bobAfterBook?.wallet.escrow_balance).toBeCloseTo(expectedAmount, 2);

    // Check notification stored despite FCM failure & test notifications endpoints
    const aliceNotifs = await Notification.find({ user_id: alice._id }).lean();
    expect(aliceNotifs.length).toBeGreaterThanOrEqual(1);

    const notifListRes = await request(app)
      .get('/api/users/notifications')
      .set('Authorization', 'Bearer token-alice');
    expect(notifListRes.status).toBe(200);
    expect(notifListRes.body.unread_count).toBeGreaterThanOrEqual(1);

    const readNotifRes = await request(app)
      .put(`/api/users/notifications/${aliceNotifs[0]._id.toString()}/read`)
      .set('Authorization', 'Bearer token-alice');
    expect(readNotifRes.status).toBe(200);
    expect(readNotifRes.body.notification.is_read).toBe(true);

    // Participant can fetch session details
    const getLiveRes = await request(app)
      .get(`/api/liveexchanges/${exchangeId}`)
      .set('Authorization', 'Bearer token-bob');
    expect(getLiveRes.status).toBe(200);
    // No invented link: the teacher adds a real Meet/Zoom link after booking.
    expect(getLiveRes.body.live_session.meeting_url).toBe('');

    // Confirming before the session has started -> 409
    const tooEarly = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/confirm`)
      .set('Authorization', 'Bearer token-bob');
    expect(tooEarly.status).toBe(409);

    // Simulate time passing: the session started 5 minutes ago
    await LiveSession.findByIdAndUpdate(exchangeId, {
      $set: { scheduled_start: new Date(Date.now() - 5 * 60_000) },
    });

    // Outsider cannot read or confirm -> 403 (API-002, LIVE-002)
    const outsiderRes = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/confirm`)
      .set('Authorization', 'Bearer token-charlie');
    expect(outsiderRes.status).toBe(403);

    // First confirmation (learner) -> no credit transfer yet
    const c1 = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/confirm`)
      .set('Authorization', 'Bearer token-bob');
    expect(c1.status).toBe(200);
    expect(c1.body.settled).toBe(false);

    // Duplicate confirmation by learner -> 409
    const dupConfirm = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/confirm`)
      .set('Authorization', 'Bearer token-bob');
    expect(dupConfirm.status).toBe(409);

    // Second confirmation (teacher) -> atomic settlement!
    const c2 = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/confirm`)
      .set('Authorization', 'Bearer token-alice');
    expect(c2.status).toBe(200);
    expect(c2.body.settled).toBe(true);
    expect(c2.body.live_session.status).toBe('COMPLETED');

    const [aliceAfter, bobAfter] = await Promise.all([
      User.findById(alice._id).lean(),
      User.findById(bob._id).lean(),
    ]);

    expect(bobAfter?.wallet.escrow_balance).toBe(0);
    expect(aliceAfter?.wallet.available_balance).toBeCloseTo(100 + expectedAmount, 2);
    // Conservation of credits: combined balance remains 200.00
    expect(
      (aliceAfter?.wallet.available_balance ?? 0) + (bobAfter?.wallet.available_balance ?? 0)
    ).toBeCloseTo(200, 2);

    // CRED-004: wallet & paginated transactions endpoints
    const walletRes = await request(app)
      .get('/api/credits/wallet')
      .set('Authorization', 'Bearer token-alice');
    expect(walletRes.status).toBe(200);
    expect(walletRes.body.wallet.available_balance).toBeCloseTo(100 + expectedAmount, 2);

    const txRes = await request(app)
      .get('/api/credits/transactions?page=1&limit=10')
      .set('Authorization', 'Bearer token-bob');
    expect(txRes.status).toBe(200);
    expect(txRes.body.total).toBe(1);
    expect(txRes.body.transactions[0].factor_breakdown.total_credits).toBe(expectedAmount);

    // Rate completed live session
    const liveRateRes = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-bob')
      .send({ exchange_id: exchangeId, exchange_type: 'LIVE', rating: 5, feedback: 'Great session!' });
    expect(liveRateRes.status).toBe(201);
  });

  test('LIVE-004: only the teacher can set a Google Meet / Zoom link; learner is notified', async () => {
    const { listing, slot } = await setupExchangeActors();
    const bookRes = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        slot_id: slot._id.toString(),
        scheduled_start: futureIso(31, '14:00'),
        duration_minutes: 60,
      });
    expect(bookRes.status).toBe(201);
    const exchangeId = bookRes.body.live_session._id;
    const url = `/api/liveexchanges/${exchangeId}/meeting-url`;
    const meet = 'https://meet.google.com/abc-defg-hij';

    // Learner cannot set it, outsider cannot touch it
    const asLearner = await request(app).put(url).set('Authorization', 'Bearer token-bob').send({ meeting_url: meet });
    expect(asLearner.status).toBe(403);
    const asOutsider = await request(app).put(url).set('Authorization', 'Bearer token-charlie').send({ meeting_url: meet });
    expect(asOutsider.status).toBe(403);

    // Unsupported / unsafe links are rejected
    for (const bad of [
      'https://meet.skillhood.app/whatever',
      'http://meet.google.com/abc-defg-hij',
      'https://meet.google.com.evil.com/abc',
      'https://zoom.us',
      'not a url',
    ]) {
      const res = await request(app).put(url).set('Authorization', 'Bearer token-alice').send({ meeting_url: bad });
      expect(res.status).toBe(400);
    }

    // Teacher sets a Meet link -> both participants see it, learner gets a notification
    const ok = await request(app).put(url).set('Authorization', 'Bearer token-alice').send({ meeting_url: `  ${meet}  ` });
    expect(ok.status).toBe(200);
    expect(ok.body.live_session.meeting_url).toBe(meet);
    const learnerView = await request(app).get(`/api/liveexchanges/${exchangeId}`).set('Authorization', 'Bearer token-bob');
    expect(learnerView.body.live_session.meeting_url).toBe(meet);
    expect(await Notification.countDocuments({ type: 'LIVE_LINK_SET' })).toBe(1);

    // Replacing it with a Zoom link works; resending the same link does not re-notify
    const zoom = 'https://us02web.zoom.us/j/123456789?pwd=abc';
    const replaced = await request(app).put(url).set('Authorization', 'Bearer token-alice').send({ meeting_url: zoom });
    expect(replaced.status).toBe(200);
    expect(replaced.body.live_session.meeting_url).toBe(zoom);
    await request(app).put(url).set('Authorization', 'Bearer token-alice').send({ meeting_url: zoom });
    expect(await Notification.countDocuments({ type: 'LIVE_LINK_SET' })).toBe(2);

    // A cancelled session's link can no longer change
    await request(app).post(`/api/liveexchanges/${exchangeId}/cancel`).set('Authorization', 'Bearer token-bob');
    const afterCancel = await request(app).put(url).set('Authorization', 'Bearer token-alice').send({ meeting_url: meet });
    expect(afterCancel.status).toBe(409);
  });

  test('NOTI-004: mark-all-read only touches my own notifications', async () => {
    const { alice, bob } = await setupExchangeActors();
    await Notification.create([
      { user_id: alice._id, title: 'a1', message: 'm', type: 'T' },
      { user_id: alice._id, title: 'a2', message: 'm', type: 'T' },
      { user_id: bob._id, title: 'b1', message: 'm', type: 'T' },
    ]);
    const res = await request(app).put('/api/users/notifications/read-all').set('Authorization', 'Bearer token-alice');
    expect(res.status).toBe(200);
    expect(res.body.updated).toBe(2);
    expect(await Notification.countDocuments({ user_id: alice._id, is_read: false })).toBe(0);
    expect(await Notification.countDocuments({ user_id: bob._id, is_read: false })).toBe(1);
  });

  test('LIVE-003: cancellation refunds escrow and frees slot; cancelling completed session fails', async () => {
    const { bob, listing, slot } = await setupExchangeActors();

    const bookRes = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        slot_id: slot._id.toString(),
        scheduled_start: futureIso(31, '14:00'),
        duration_minutes: 60,
      });
    const exchangeId = bookRes.body.live_session._id;

    const cancelRes = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.live_session.status).toBe('CANCELLED');

    const bobAfter = await User.findById(bob._id).lean();
    expect(bobAfter?.wallet.available_balance).toBe(100);
    expect(bobAfter?.wallet.escrow_balance).toBe(0);

    const slotAfter = await AvailabilitySlot.findById(slot._id).lean();
    expect(slotAfter?.is_booked).toBe(false);

    // Cancel again -> 409
    const cancelAgain = await request(app)
      .post(`/api/liveexchanges/${exchangeId}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(cancelAgain.status).toBe(409);

    // Book the freed slot again, let the start time pass -> cancel refused, escrow stays locked
    const rebook = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        slot_id: slot._id.toString(),
        scheduled_start: futureIso(31, '14:00'),
        duration_minutes: 60,
      });
    expect(rebook.status).toBe(201);
    const rebookId = rebook.body.live_session._id;
    await LiveSession.findByIdAndUpdate(rebookId, {
      $set: { scheduled_start: new Date(Date.now() - 5 * 60_000) },
    });
    const lateCancel = await request(app)
      .post(`/api/liveexchanges/${rebookId}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(lateCancel.status).toBe(409);
    const stillScheduled = await LiveSession.findById(rebookId).lean();
    expect(stillScheduled?.status).toBe('SCHEDULED');
  });

  test('CRED-005: concurrent bookings cannot overdraw balance; mid-transfer rollback & retry idempotency hold', async () => {
    const { alice, bob, listing } = await setupExchangeActors();

    // With smoothed demand (0.75x) and neutral rep (1.24x), each 60-min session costs
    // 10 * 1.3 * 0.75 * 1.24 = 12.09 CR. Giving Bob 15 CR allows 1 booking, not 2 (24.18 > 15).
    await User.findByIdAndUpdate(bob._id, { $set: { 'wallet.available_balance': 15 } });
    await AvailabilitySlot.create({
      user_id: alice._id,
      start_time: new Date(futureIso(33, '14:00')),
      end_time: new Date(futureIso(33, '15:00')),
      is_booked: false,
    });
    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/liveexchanges')
        .set('Authorization', 'Bearer token-bob')
        .send({
          skill_id: listing._id.toString(),
          scheduled_start: futureIso(31, '14:00'),
          duration_minutes: 60,
        }),
      request(app)
        .post('/api/liveexchanges')
        .set('Authorization', 'Bearer token-bob')
        .send({
          skill_id: listing._id.toString(),
          scheduled_start: futureIso(33, '14:00'),
          duration_minutes: 60,
        }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([201, 400]);

    const bobAfterConcurrent = await User.findById(bob._id).lean();
    expect(bobAfterConcurrent?.wallet.available_balance).toBeGreaterThanOrEqual(0);

    // Mid-transfer failure rolls back cleanly
    const succeeded = r1.status === 201 ? r1.body.live_session : r2.body.live_session;
    await expect(
      runInTransaction(async (session) => {
        await CreditEngineService.executeTransfer({
          referenceExchangeId: succeeded._id,
          session,
        });
        throw new Error('Simulated crash before commit');
      })
    ).rejects.toThrow('Simulated crash before commit');

    const txStillEscrowed = await Transaction.findOne({ reference_exchange_id: succeeded._id }).lean();
    expect(txStillEscrowed?.status).toBe('ESCROWED');

    // Execute transfer once, then retry -> idempotent, never transfers twice
    await runInTransaction(async (session) => {
      await CreditEngineService.executeTransfer({
        referenceExchangeId: succeeded._id,
        session,
      });
    });
    const aliceAfterOnce = await User.findById(alice._id).lean();

    await runInTransaction(async (session) => {
      await CreditEngineService.executeTransfer({
        referenceExchangeId: succeeded._id,
        session,
      });
    });
    const aliceAfterRetry = await User.findById(alice._id).lean();
    expect(aliceAfterRetry?.wallet.available_balance).toBe(aliceAfterOnce?.wallet.available_balance);
  });

  test('CRED-006: LIVE and SERVICE demand stay isolated within the same category', async () => {
    const { alice, bob, listing } = await setupExchangeActors();

    // Add a SERVICE listing in the same Music category with multiple open requests
    const serviceListing = await SkillListing.create({
      user_id: alice._id,
      category_id: listing.category_id,
      title: 'Sheet Music Transcription',
      description: 'Transcribe a short melody asynchronously into PDF.',
      exchange_type: 'SERVICE',
      tier_level: 'BEGINNER',
      is_active: true,
    });

    const liveBefore = await CreditEngineService.getCategoryDemandFactor(listing.category_id, 'LIVE');
    const serviceBefore = await CreditEngineService.getCategoryDemandFactor(listing.category_id, 'SERVICE');

    // Create 3 open SERVICE requests for bob -> alice
    await Promise.all(
      [1, 2, 3].map(() =>
        request(app)
          .post('/api/serviceexchanges')
          .set('Authorization', 'Bearer token-bob')
          .send({
            skill_id: serviceListing._id.toString(),
            description: 'Transcribe this 16-bar acoustic riff.',
            duration_minutes: 30,
          })
      )
    );

    const liveAfter = await CreditEngineService.getCategoryDemandFactor(listing.category_id, 'LIVE');
    const serviceAfter = await CreditEngineService.getCategoryDemandFactor(listing.category_id, 'SERVICE');

    // SERVICE demand rose sharply; LIVE tutoring demand stayed untouched
    expect(serviceAfter).toBeGreaterThan(serviceBefore);
    expect(liveAfter).toBe(liveBefore);
    expect(bob._id).toBeTruthy();
  });

  test('SCHD-004: partial-slot booking splits free time cleanly and cancellation merges it back; learner cannot double-book', async () => {
    const { alice, bob, listing } = await setupExchangeActors();

    // Create a 3-hour slot for Alice (10:00-13:00) on day+35
    const longSlot = await AvailabilitySlot.create({
      user_id: alice._id,
      start_time: new Date(futureIso(35, '10:00')),
      end_time: new Date(futureIso(35, '13:00')),
      is_booked: false,
    });

    // Bob books 1 hour in the middle (11:00-12:00)
    const midBook = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        slot_id: longSlot._id.toString(),
        scheduled_start: futureIso(35, '11:00'),
        duration_minutes: 60,
      });
    expect(midBook.status).toBe(201);

    // Remaining open slots should be 10:00-11:00 and 12:00-13:00
    const openSlots = await AvailabilitySlot.find({ user_id: alice._id, is_booked: false, start_time: { $gte: new Date(futureIso(35, '09:00')) } })
      .sort({ start_time: 1 })
      .lean();
    expect(openSlots).toHaveLength(2);
    expect(new Date(openSlots[0].start_time).toISOString()).toBe(new Date(futureIso(35, '10:00')).toISOString());
    expect(new Date(openSlots[0].end_time).toISOString()).toBe(new Date(futureIso(35, '11:00')).toISOString());
    expect(new Date(openSlots[1].start_time).toISOString()).toBe(new Date(futureIso(35, '12:00')).toISOString());
    expect(new Date(openSlots[1].end_time).toISOString()).toBe(new Date(futureIso(35, '13:00')).toISOString());

    // Add a second teacher with a slot overlapping Bob's booked 11:00-12:00
    const charlie = await User.findOne({ username: 'charlie_outsider' }).lean();
    const charlieListing = await SkillListing.create({
      user_id: charlie!._id,
      category_id: listing.category_id,
      title: 'Bass Guitar Basics',
      description: 'Groove and basslines 1-on-1.',
      exchange_type: 'LIVE',
      tier_level: 'BEGINNER',
      is_active: true,
    });
    const charlieSlot = await AvailabilitySlot.create({
      user_id: charlie!._id,
      start_time: new Date(futureIso(35, '11:00')),
      end_time: new Date(futureIso(35, '12:00')),
      is_booked: false,
    });

    // Bob cannot double-book himself at 11:00-12:00 -> 409
    const doubleBook = await request(app)
      .post('/api/liveexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: charlieListing._id.toString(),
        slot_id: charlieSlot._id.toString(),
        scheduled_start: futureIso(35, '11:00'),
        duration_minutes: 60,
      });
    expect(doubleBook.status).toBe(409);

    // Cancel Bob's middle booking -> adjacent slots merge back into one 10:00-13:00 slot
    const cancelRes = await request(app)
      .post(`/api/liveexchanges/${midBook.body.live_session._id}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(cancelRes.status).toBe(200);

    const mergedSlots = await AvailabilitySlot.find({ user_id: alice._id, is_booked: false, start_time: { $gte: new Date(futureIso(35, '09:00')) } }).lean();
    expect(mergedSlots).toHaveLength(1);
    expect(new Date(mergedSlots[0].start_time).toISOString()).toBe(new Date(futureIso(35, '10:00')).toISOString());
    expect(new Date(mergedSlots[0].end_time).toISOString()).toBe(new Date(futureIso(35, '13:00')).toISOString());
    expect(bob._id).toBeTruthy();
  });
});
