import request from 'supertest';
import { createApp } from '../../src/app';
import { AvailabilitySlot, SkillCategory } from '../../src/models';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb, futureIso } from './setup';

const app = createApp();

describe('Integration: Marketplace & Scheduling (SKILL-001..004, SCHD-001..003)', () => {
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

  test('SKILL-001..004: create, search/filter, get details, enforce ownership, and soft-delete listings', async () => {
    await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_k', email: 'alice@skillhood.app' });
    await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_m', email: 'bob@skillhood.app' });

    const prog = await SkillCategory.create({ name: 'Programming', base_skill_value: 1.6 });
    const music = await SkillCategory.create({ name: 'Music', base_skill_value: 1.3 });

    const catRes = await request(app).get('/api/skills/categories');
    expect(catRes.status).toBe(200);
    expect(catRes.body.categories).toHaveLength(2);

    const createRes = await request(app)
      .post('/api/skills')
      .set('Authorization', 'Bearer token-alice')
      .send({
        title: 'TypeScript Mentoring',
        description: 'Deep dive into strict TypeScript patterns and Express APIs.',
        category_id: prog._id.toString(),
        exchange_type: 'LIVE',
        tier_level: 'INTERMEDIATE',
      });
    expect(createRes.status).toBe(201);
    const skillId = createRes.body.listing._id;

    // Keyword + category + type search
    const searchHit = await request(app).get(
      `/api/skills?q=TypeScript&category_id=${prog._id.toString()}&exchange_type=LIVE`
    );
    expect(searchHit.status).toBe(200);
    expect(searchHit.body.total).toBe(1);
    expect(searchHit.body.listings[0].valuation).toBeTruthy();

    // Zero results when filtering wrong category
    const searchMiss = await request(app).get(
      `/api/skills?q=TypeScript&category_id=${music._id.toString()}`
    );
    expect(searchMiss.status).toBe(200);
    expect(searchMiss.body.total).toBe(0);

    // Listing details returns provider reputation and dynamic valuation
    const detailRes = await request(app).get(`/api/skills/${skillId}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.valuation.total_credits).toBeGreaterThan(0);

    // Non-owner cannot edit or delete -> 403
    const bobEdit = await request(app)
      .put(`/api/skills/${skillId}`)
      .set('Authorization', 'Bearer token-bob')
      .send({ title: 'Hijacked Title' });
    expect(bobEdit.status).toBe(403);

    // Owner can update listing
    const aliceEdit = await request(app)
      .put(`/api/skills/${skillId}`)
      .set('Authorization', 'Bearer token-alice')
      .send({ title: 'TypeScript Architecture Mentoring' });
    expect(aliceEdit.status).toBe(200);
    expect(aliceEdit.body.listing.title).toBe('TypeScript Architecture Mentoring');

    // Owner deactivates listing -> disappears from search
    const delRes = await request(app)
      .delete(`/api/skills/${skillId}`)
      .set('Authorization', 'Bearer token-alice');
    expect(delRes.status).toBe(200);

    const afterDelSearch = await request(app).get('/api/skills?q=TypeScript');
    expect(afterDelSearch.body.total).toBe(0);

    // Owner still sees the hidden listing in /mine (so it can be re-activated from Profile)
    const mineRes = await request(app)
      .get('/api/skills/mine')
      .set('Authorization', 'Bearer token-alice');
    expect(mineRes.status).toBe(200);
    expect(mineRes.body.listings).toHaveLength(1);
    expect(mineRes.body.listings[0].is_active).toBe(false);

    // Non-owner cannot re-activate -> 403
    const bobReactivate = await request(app)
      .put(`/api/skills/${skillId}`)
      .set('Authorization', 'Bearer token-bob')
      .send({ is_active: true });
    expect(bobReactivate.status).toBe(403);

    // Owner re-activates -> back in search
    const reactivate = await request(app)
      .put(`/api/skills/${skillId}`)
      .set('Authorization', 'Bearer token-alice')
      .send({ is_active: true });
    expect(reactivate.status).toBe(200);
    expect(reactivate.body.listing.is_active).toBe(true);

    const afterReactivate = await request(app).get('/api/skills?q=TypeScript');
    expect(afterReactivate.body.total).toBe(1);
  });

  test('SCHD-001..003: manages availability slots, rejects invalid/overlapping ranges and booked deletion', async () => {
    const alice = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_k', email: 'alice@skillhood.app' });

    const start = futureIso(9, '10:00');
    const end = futureIso(9, '11:00');

    // Invalid range (end before start)
    const badRange = await request(app)
      .post('/api/scheduling/availability')
      .set('Authorization', 'Bearer token-alice')
      .send({ start_time: end, end_time: start });
    expect(badRange.status).toBe(400);

    // Valid slot
    const addRes = await request(app)
      .post('/api/scheduling/availability')
      .set('Authorization', 'Bearer token-alice')
      .send({ start_time: start, end_time: end });
    expect(addRes.status).toBe(201);
    const slotId = addRes.body.slot._id;

    // Overlapping slot -> 409
    const overlapRes = await request(app)
      .post('/api/scheduling/availability')
      .set('Authorization', 'Bearer token-alice')
      .send({
        start_time: futureIso(9, '10:30'),
        end_time: futureIso(9, '11:30'),
      });
    expect(overlapRes.status).toBe(409);

    // View open slots
    const listRes = await request(app).get(
      `/api/scheduling/availability/${alice.body.user._id}`
    );
    expect(listRes.status).toBe(200);
    expect(listRes.body.slots).toHaveLength(1);

    // Slot shorter than the shortest bookable session (15 min) -> 400
    const tooShort = await request(app)
      .post('/api/scheduling/availability')
      .set('Authorization', 'Bearer token-alice')
      .send({ start_time: futureIso(5, '10:00'), end_time: futureIso(5, '10:01') });
    expect(tooShort.status).toBe(400);

    // Slot in the past -> 400
    const pastRes = await request(app)
      .post('/api/scheduling/availability')
      .set('Authorization', 'Bearer token-alice')
      .send({ start_time: futureIso(-60, '10:00'), end_time: futureIso(-60, '11:00') });
    expect(pastRes.status).toBe(400);

    // Mark booked -> deletion rejected
    await AvailabilitySlot.findByIdAndUpdate(slotId, { $set: { is_booked: true } });

    // Public list hides booked slots, but the owner still sees it in /me with is_booked
    const publicAfterBook = await request(app).get(
      `/api/scheduling/availability/${alice.body.user._id}`
    );
    expect(publicAfterBook.body.slots).toHaveLength(0);
    const mineRes = await request(app)
      .get('/api/scheduling/availability/me')
      .set('Authorization', 'Bearer token-alice');
    expect(mineRes.status).toBe(200);
    expect(mineRes.body.slots).toHaveLength(1);
    expect(mineRes.body.slots[0].is_booked).toBe(true);
    const delBooked = await request(app)
      .delete(`/api/scheduling/availability/${slotId}`)
      .set('Authorization', 'Bearer token-alice');
    expect(delBooked.status).toBe(409);

    // Unbook -> deletion succeeds
    await AvailabilitySlot.findByIdAndUpdate(slotId, { $set: { is_booked: false } });
    const delFree = await request(app)
      .delete(`/api/scheduling/availability/${slotId}`)
      .set('Authorization', 'Bearer token-alice');
    expect(delFree.status).toBe(200);
  });
});
