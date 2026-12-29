import request from 'supertest';
import { createApp } from '../../src/app';
import { Rating, SkillCategory, SkillListing, Transaction, User } from '../../src/models';
import { ReputationEngineService } from '../../src/services/ReputationEngineService';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb, futureIso } from './setup';

const app = createApp();

describe('Integration: Service Exchanges & Ratings (SERV-001..005, REPU-001..003)', () => {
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

  async function setupServiceListing() {
    const aliceRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_provider', email: 'alice@skillhood.app' });
    const bobRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_requester', email: 'bob@skillhood.app' });
    await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-charlie')
      .send({ username: 'charlie_other', email: 'charlie@skillhood.app' });

    const category = await SkillCategory.create({ name: 'Design', base_skill_value: 1.4 });
    const listing = await SkillListing.create({
      user_id: aliceRes.body.user._id,
      category_id: category._id,
      title: 'Mobile UX Audit',
      description: 'Asynchronous WCAG 2.1 accessibility and UX review.',
      exchange_type: 'SERVICE',
      tier_level: 'BEGINNER',
      is_active: true,
    });

    return { alice: aliceRes.body.user, bob: bobRes.body.user, listing };
  }

  test('SERV-001..004 & REPU-001..003: full service lifecycle -> sign-off -> rating updates ReputationFactor', async () => {
    const { alice, bob, listing } = await setupServiceListing();

    const createRes = await request(app)
      .post('/api/serviceexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        description: 'Please audit our 5 onboarding screens for color contrast.',
        duration_minutes: 60,
      });
    expect(createRes.status).toBe(201);
    const serviceId = createRes.body.service_request._id;

    const getServiceRes = await request(app)
      .get(`/api/serviceexchanges/${serviceId}`)
      .set('Authorization', 'Bearer token-bob');
    expect(getServiceRes.status).toBe(200);

    // Invalid jump REQUESTED -> COMPLETED rejected
    const badJump = await request(app)
      .put(`/api/serviceexchanges/${serviceId}/status`)
      .set('Authorization', 'Bearer token-alice')
      .send({ status: 'COMPLETED' });
    expect(badJump.status).toBe(400);

    // Requester cannot update status -> 403
    const requesterStatus = await request(app)
      .put(`/api/serviceexchanges/${serviceId}/status`)
      .set('Authorization', 'Bearer token-bob')
      .send({ status: 'ACCEPTED' });
    expect(requesterStatus.status).toBe(403);

    // Rating before completion rejected -> 400
    const earlyRating = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-bob')
      .send({ exchange_id: serviceId, exchange_type: 'SERVICE', rating: 5 });
    expect(earlyRating.status).toBe(400);

    // Provider steps through ACCEPTED -> IN_PROGRESS -> COMPLETED with deliverable
    expect(
      (
        await request(app)
          .put(`/api/serviceexchanges/${serviceId}/status`)
          .set('Authorization', 'Bearer token-alice')
          .send({ status: 'ACCEPTED' })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .put(`/api/serviceexchanges/${serviceId}/status`)
          .set('Authorization', 'Bearer token-alice')
          .send({ status: 'IN_PROGRESS' })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .put(`/api/serviceexchanges/${serviceId}/status`)
          .set('Authorization', 'Bearer token-alice')
          .send({
            status: 'COMPLETED',
            deliverable_notes: 'Audit report attached.',
            deliverable_urls: ['https://storage.skillhood.app/audit.pdf'],
          })
      ).status
    ).toBe(200);

    // Provider cannot sign off -> 403
    const providerSignOff = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/sign-off`)
      .set('Authorization', 'Bearer token-alice');
    expect(providerSignOff.status).toBe(403);

    // Task is COMPLETED (delivered) but not yet approved/paid -> rating refused
    const unpaidRating = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-bob')
      .send({ exchange_id: serviceId, exchange_type: 'SERVICE', rating: 4 });
    expect(unpaidRating.status).toBe(400);

    // Requester signs off -> credits settle
    const signOff = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/sign-off`)
      .set('Authorization', 'Bearer token-bob');
    expect(signOff.status).toBe(200);
    expect(signOff.body.transaction.status).toBe('COMPLETED');

    // Second sign-off rejected -> 409
    const secondSignOff = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/sign-off`)
      .set('Authorization', 'Bearer token-bob');
    expect(secondSignOff.status).toBe(409);

    // Submit 5-star rating -> updates Alice's reputation score & factor
    const rateRes = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-bob')
      .send({
        exchange_id: serviceId,
        exchange_type: 'SERVICE',
        rating: 5,
        tags: ['Thorough', 'Fast'],
        feedback: 'Super helpful accessibility breakdown!',
      });
    expect(rateRes.status).toBe(201);
    // Bayesian smoothing: (2 * 3.5 + 5) / (2 + 1) = 4.00 -> 1.33x (not instant 5.0 / 1.5x)
    expect(rateRes.body.updatedStats.reputation_score).toBe(4);
    expect(rateRes.body.updatedStats.reputation_factor).toBe(1.33);
    expect(rateRes.body.updatedStats.confidence).toBe(0.33);

    // Duplicate rating rejected -> 409
    const dupRate = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-bob')
      .send({ exchange_id: serviceId, rating: 4 });
    expect(dupRate.status).toBe(409);

    // Non-participant rating rejected -> 403
    const outsiderRate = await request(app)
      .post('/api/ratings')
      .set('Authorization', 'Bearer token-charlie')
      .send({ exchange_id: serviceId, rating: 1 });
    expect(outsiderRate.status).toBe(403);

    // Public ratings endpoint exposes no private data (email/wallet)
    // Bob's "given" list contains this exchange; Alice (who has not rated yet) has none
    const bobGiven = await request(app).get('/api/ratings/mine').set('Authorization', 'Bearer token-bob');
    expect(bobGiven.status).toBe(200);
    expect(bobGiven.body.ratings.map((r: { exchange_id: string }) => String(r.exchange_id))).toContain(serviceId);
    const aliceGiven = await request(app).get('/api/ratings/mine').set('Authorization', 'Bearer token-alice');
    expect(aliceGiven.body.ratings).toHaveLength(0);

    const publicRatings = await request(app).get(`/api/ratings/user/${alice._id}`);
    expect(publicRatings.status).toBe(200);
    expect(publicRatings.body.distribution['5']).toBe(1);
    expect(publicRatings.body.user.email).toBeUndefined();
    expect(publicRatings.body.user.wallet).toBeUndefined();

    // Next estimate reflects Alice's updated 1.33 ReputationFactor
    const nextEstimate = await request(app)
      .post('/api/credits/calculate-estimate')
      .set('Authorization', 'Bearer token-bob')
      .send({ skill_id: listing._id.toString() });
    expect(nextEstimate.body.breakdown.reputation_factor).toBe(1.33);

    const aliceDb = await User.findById(alice._id).lean();
    const bobDb = await User.findById(bob._id).lean();
    expect(aliceDb?.wallet.available_balance).toBeGreaterThan(100);
    expect(bobDb?.wallet.escrow_balance).toBe(0);
  });

  test('SERV-006: same idempotency key twice -> one request, charged once; past deadline rejected', async () => {
    const { bob, listing } = await setupServiceListing();
    const body = {
      skill_id: listing._id.toString(),
      description: 'Please review the checkout flow for usability issues.',
      duration_minutes: 60,
      idempotency_key: 'req_double_tap_1',
    };

    const first = await request(app).post('/api/serviceexchanges').set('Authorization', 'Bearer token-bob').send(body);
    expect(first.status).toBe(201);
    const second = await request(app).post('/api/serviceexchanges').set('Authorization', 'Bearer token-bob').send(body);
    expect(second.status).toBe(200);
    expect(second.body.replayed).toBe(true);
    expect(second.body.service_request._id).toBe(first.body.service_request._id);

    const txCount = await Transaction.countDocuments({ sender_id: bob._id });
    expect(txCount).toBe(1);
    const bobAfter = await User.findById(bob._id).lean();
    expect(bobAfter?.wallet.available_balance).toBeCloseTo(100 - first.body.valuation.total_credits, 2);

    // Another user re-using someone else's key -> 409, nothing created
    const stolenKey = await request(app)
      .post('/api/serviceexchanges')
      .set('Authorization', 'Bearer token-charlie')
      .send(body);
    expect(stolenKey.status).toBe(409);

    const pastDeadline = await request(app)
      .post('/api/serviceexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({ ...body, idempotency_key: 'req_past_1', deadline: futureIso(-60, '18:00') });
    expect(pastDeadline.status).toBe(400);
  });

  test('SERV-007: withdraw/decline only while REQUESTED; refund is exact; outsiders blocked', async () => {
    const { bob, listing } = await setupServiceListing();
    const make = (key: string) =>
      request(app)
        .post('/api/serviceexchanges')
        .set('Authorization', 'Bearer token-bob')
        .send({
          skill_id: listing._id.toString(),
          description: 'Please review the onboarding copy for clarity.',
          duration_minutes: 60,
          idempotency_key: key,
        });

    // Requester withdraws -> CANCELLED, wallet back to 100 / 0
    const r1 = await make('withdraw_1');
    expect(r1.status).toBe(201); // fail here with a clear message if the request itself is rejected
    const id1 = r1.body.service_request._id;
    const outsider = await request(app)
      .post(`/api/serviceexchanges/${id1}/cancel`)
      .set('Authorization', 'Bearer token-charlie');
    expect(outsider.status).toBe(403);
    const withdraw = await request(app)
      .post(`/api/serviceexchanges/${id1}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(withdraw.status).toBe(200);
    expect(withdraw.body.service_request.status).toBe('CANCELLED');
    const bobAfter = await User.findById(bob._id).lean();
    expect(bobAfter?.wallet.available_balance).toBe(100);
    expect(bobAfter?.wallet.escrow_balance).toBe(0);
    const again = await request(app)
      .post(`/api/serviceexchanges/${id1}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(again.status).toBe(409);

    // Provider declines a new request -> refunded too
    const r2 = await make('withdraw_2');
    const decline = await request(app)
      .post(`/api/serviceexchanges/${r2.body.service_request._id}/cancel`)
      .set('Authorization', 'Bearer token-alice');
    expect(decline.status).toBe(200);

    // Once accepted, it can no longer be withdrawn
    const r3 = await make('withdraw_3');
    const id3 = r3.body.service_request._id;
    await request(app)
      .put(`/api/serviceexchanges/${id3}/status`)
      .set('Authorization', 'Bearer token-alice')
      .send({ status: 'ACCEPTED' });
    const late = await request(app)
      .post(`/api/serviceexchanges/${id3}/cancel`)
      .set('Authorization', 'Bearer token-bob');
    expect(late.status).toBe(409);
  });

  test('SERV-005: raising a dispute freezes escrowed credits and blocks sign-off', async () => {
    const { listing } = await setupServiceListing();

    const createRes = await request(app)
      .post('/api/serviceexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        description: 'Need full 5-screen UX audit.',
      });
    const serviceId = createRes.body.service_request._id;

    const disputeRes = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/dispute`)
      .set('Authorization', 'Bearer token-bob')
      .send({ reason: 'Provider did not respond within deadline.' });
    expect(disputeRes.status).toBe(200);
    expect(disputeRes.body.service_request.status).toBe('DISPUTED');

    const tx = await Transaction.findOne({ reference_exchange_id: serviceId }).lean();
    expect(tx?.status).toBe('DISPUTED');

    const signOffAfterDispute = await request(app)
      .post(`/api/serviceexchanges/${serviceId}/sign-off`)
      .set('Authorization', 'Bearer token-bob');
    expect(signOffAfterDispute.status).toBe(409);
  });

  test('REPU-004: stale cached reputation decays dynamically on read without needing a new rating', async () => {
    const { alice, bob, listing } = await setupServiceListing();

    // Pretend Alice earned a 5-star review 180 days ago and her User doc still caches 5.0 / 1.50
    await Rating.create({
      rater_id: bob._id,
      ratee_id: alice._id,
      exchange_type: 'SERVICE',
      exchange_id: listing._id,
      score: 5,
      created_at: new Date(Date.now() - 180 * 24 * 60 * 60 * 1000),
    });
    await User.findByIdAndUpdate(alice._id, {
      $set: { reputation_score: 5.0, reputation_factor: 1.5 },
    });

    const fresh = await ReputationEngineService.getFreshUserReputation(alice._id);
    // Old 5-star review has weight exp(-0.015 * 180) ~= 0.067, so score decays near prior 3.5
    expect(fresh.reputation_score).toBeLessThan(3.65);
    expect(fresh.reputation_score).toBeGreaterThan(3.5);
    expect(fresh.reputation_factor).toBeLessThan(1.3);

    const refreshedUser = await User.findById(alice._id).lean();
    expect(refreshedUser?.reputation_score).toBe(fresh.reputation_score);
    expect(refreshedUser?.reputation_factor).toBe(fresh.reputation_factor);
  });
});
