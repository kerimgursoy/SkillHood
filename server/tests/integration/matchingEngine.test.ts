import request from 'supertest';
import { createApp } from '../../src/app';
import { AvailabilitySlot, LiveSession, SkillCategory, SkillListing, User } from '../../src/models';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb } from './setup';

const app = createApp();

describe('Integration: Matching & Recommendations (MATCH-001..003)', () => {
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

  function soonIso(daysAhead: number, hhmm: string): string {
    const d = new Date();
    d.setUTCHours(0, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() + daysAhead);
    const [h, m] = hhmm.split(':').map(Number);
    d.setUTCHours(h, m, 0, 0);
    return d.toISOString();
  }

  test('MATCH-001: ranks reciprocal + compatible-schedule match #1 and explains reasons', async () => {
    const [progCat, musicCat, gardenCat] = await Promise.all([
      SkillCategory.create({ name: 'Programming', base_skill_value: 1.6 }),
      SkillCategory.create({ name: 'Music', base_skill_value: 1.3 }),
      SkillCategory.create({ name: 'Gardening', base_skill_value: 1.0 }),
    ]);

    const aliceRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_dev', email: 'alice@skillhood.app' });
    const bobRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_guitar', email: 'bob@skillhood.app' });
    const charlieRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-charlie')
      .send({ username: 'charlie_music', email: 'charlie@skillhood.app' });

    const aliceId = aliceRes.body.user._id;
    const bobId = bobRes.body.user._id;
    const charlieId = charlieRes.body.user._id;

    // Alice teaches Programming and wants Music ("guitar")
    await SkillListing.create({
      user_id: aliceId,
      category_id: progCat._id,
      title: 'TypeScript Mentoring',
      description: 'Backend API design with Node and Express.',
      exchange_type: 'LIVE',
      tier_level: 'INTERMEDIATE',
      is_active: true,
    });
    const prefRes = await request(app)
      .put('/api/users/me')
      .set('Authorization', 'Bearer token-alice')
      .send({
        matching_preferences: {
          wanted_category_ids: [musicCat._id.toString()],
          wanted_tags: ['guitar'],
          preferred_exchange_type: 'ANY',
          min_provider_rating: 1,
        },
      });
    expect(prefRes.status).toBe(200);

    // Bob teaches Guitar AND wants Programming -> RECIPROCAL match!
    const bobListing = await SkillListing.create({
      user_id: bobId,
      category_id: musicCat._id,
      title: 'Acoustic Guitar 101',
      description: 'Chords and fingerpicking for beginners.',
      exchange_type: 'LIVE',
      tier_level: 'BEGINNER',
      is_active: true,
    });
    await request(app)
      .put('/api/users/me')
      .set('Authorization', 'Bearer token-bob')
      .send({
        matching_preferences: {
          wanted_category_ids: [progCat._id.toString()],
          wanted_tags: ['typescript'],
        },
      });

    // Charlie teaches Guitar too, but wants Gardening (NOT reciprocal)
    const charlieListing = await SkillListing.create({
      user_id: charlieId,
      category_id: musicCat._id,
      title: 'Guitar Rhythm Basics',
      description: 'Strumming patterns and tempo training.',
      exchange_type: 'LIVE',
      tier_level: 'BEGINNER',
      is_active: true,
    });
    await request(app)
      .put('/api/users/me')
      .set('Authorization', 'Bearer token-charlie')
      .send({
        matching_preferences: {
          wanted_category_ids: [gardenCat._id.toString()],
        },
      });

    // Give Bob an open slot in 2 days that fits Alice, and Charlie an open slot that CONFLICTS with Alice
    await AvailabilitySlot.create({
      user_id: bobId,
      start_time: new Date(soonIso(2, '14:00')),
      end_time: new Date(soonIso(2, '15:00')),
      is_booked: false,
    });
    await AvailabilitySlot.create({
      user_id: charlieId,
      start_time: new Date(soonIso(3, '10:00')),
      end_time: new Date(soonIso(3, '11:00')),
      is_booked: false,
    });
    // Alice already teaches a session at day+3 10:00-11:00 -> conflicts with Charlie!
    await LiveSession.create({
      skill_id: bobListing._id,
      teacher_id: aliceId,
      learner_id: bobId,
      scheduled_start: new Date(soonIso(3, '10:00')),
      duration_minutes: 60,
      agreed_credits: 15,
      factor_breakdown: {
        base_rate: 10,
        skill_value: 1.3,
        demand_factor: 1.0,
        reputation_factor: 1.24,
        total_credits: 15,
      },
      status: 'SCHEDULED',
    });

    const res = await request(app)
      .get('/api/matches')
      .set('Authorization', 'Bearer token-alice');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(2); // Alice's own listing excluded

    const [first, second] = res.body.matches;
    expect(first.listing._id).toBe(bobListing._id.toString());
    expect(first.is_reciprocal).toBe(true);
    expect(first.compatible_slots_count).toBe(1);
    expect(first.match_reasons.some((r: string) => r.includes('Reciprocal'))).toBe(true);

    expect(second.listing._id).toBe(charlieListing._id.toString());
    expect(second.is_reciprocal).toBe(false);
    expect(second.compatible_slots_count).toBe(0); // conflict excluded
    expect(first.match_score).toBeGreaterThan(second.match_score);

    // /api/matches/reciprocal returns ONLY Bob
    const recipRes = await request(app)
      .get('/api/matches/reciprocal')
      .set('Authorization', 'Bearer token-alice');
    expect(recipRes.status).toBe(200);
    expect(recipRes.body.total).toBe(1);
    expect(recipRes.body.matches[0].listing._id).toBe(bobListing._id.toString());

    // only_available=true excludes Charlie (whose only slot conflicts with Alice)
    const availRes = await request(app)
      .get('/api/matches?only_available=true')
      .set('Authorization', 'Bearer token-alice');
    expect(availRes.status).toBe(200);
    expect(availRes.body.total).toBe(1);
    expect(availRes.body.matches[0].listing._id).toBe(bobListing._id.toString());

    // only_affordable=true excludes listings costing more than caller balance
    await User.findByIdAndUpdate(aliceId, { $set: { 'wallet.available_balance': 5 } });
    const affordRes = await request(app)
      .get('/api/matches?only_affordable=true')
      .set('Authorization', 'Bearer token-alice');
    expect(affordRes.status).toBe(200);
    expect(affordRes.body.total).toBe(0);
  });

  test('MATCH-003: in-person matches respect distance, online matches do not, coordinates stay private', async () => {
    const musicCat = await SkillCategory.create({ name: 'Music', base_skill_value: 1.3 });

    const aliceRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_dev', email: 'alice@skillhood.app' });
    const bobRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_near', email: 'bob@skillhood.app' });
    const charlieRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-charlie')
      .send({ username: 'charlie_far', email: 'charlie@skillhood.app' });

    const locRes = await request(app)
      .put('/api/users/me')
      .set('Authorization', 'Bearer token-alice')
      .send({
        location: {
          city: 'Ankara',
          neighborhood: 'Çankaya',
          coordinates: [32.8597, 39.9208],
        },
        matching_preferences: { max_distance_km: 5 },
      });
    expect(locRes.status).toBe(200);
    expect(locRes.body.user.location).toEqual({ city: 'Ankara', neighborhood: 'Çankaya' });
    expect(locRes.body.user.location.coordinates).toBeUndefined();
    expect(JSON.stringify(locRes.body)).not.toContain('32.8597');

    const stored = await User.findById(aliceRes.body.user._id).lean();
    expect(stored?.location.coordinates?.[0]).toBeCloseTo(32.8597);
    expect(stored?.matching_preferences.max_distance_km).toBe(5);

    const meRes = await request(app).get('/api/users/me').set('Authorization', 'Bearer token-alice');
    expect(meRes.body.user.location.coordinates).toBeUndefined();

    await User.findByIdAndUpdate(bobRes.body.user._id, {
      location: { city: 'Ankara', neighborhood: 'Çankaya', coordinates: [32.8597, 39.929] },
    });
    await User.findByIdAndUpdate(charlieRes.body.user._id, {
      location: { city: 'Istanbul', neighborhood: 'Kadıköy', coordinates: [29.03, 40.99] },
    });

    const nearListing = await SkillListing.create({
      user_id: bobRes.body.user._id,
      category_id: musicCat._id,
      title: 'Neighborhood Guitar',
      description: 'In-person chords around the block.',
      exchange_type: 'LIVE',
      delivery_mode: 'IN_PERSON',
      tier_level: 'BEGINNER',
      is_active: true,
    });
    const farListing = await SkillListing.create({
      user_id: charlieRes.body.user._id,
      category_id: musicCat._id,
      title: 'Far City Guitar',
      description: 'In-person only, across the country.',
      exchange_type: 'LIVE',
      delivery_mode: 'IN_PERSON',
      tier_level: 'BEGINNER',
      is_active: true,
    });
    const remoteListing = await SkillListing.create({
      user_id: charlieRes.body.user._id,
      category_id: musicCat._id,
      title: 'Remote Guitar',
      description: 'Video call lessons from another city.',
      exchange_type: 'LIVE',
      delivery_mode: 'ONLINE',
      tier_level: 'BEGINNER',
      is_active: true,
    });

    const res = await request(app).get('/api/matches').set('Authorization', 'Bearer token-alice');
    expect(res.status).toBe(200);
    const ids = res.body.matches.map((m: { listing: { _id: string } }) => m.listing._id);
    expect(ids).toContain(nearListing._id.toString());
    expect(ids).toContain(remoteListing._id.toString());
    expect(ids).not.toContain(farListing._id.toString());
    expect(res.body.total).toBe(2);

    const near = res.body.matches.find(
      (m: { listing: { _id: string } }) => m.listing._id === nearListing._id.toString()
    );
    expect(near.provider.location).toEqual({ city: 'Ankara', neighborhood: 'Çankaya' });
    expect(near.provider.location.coordinates).toBeUndefined();
    expect(near.score_breakdown.mode_proximity_fit).toBe(15);
    const remote = res.body.matches.find(
      (m: { listing: { _id: string } }) => m.listing._id === remoteListing._id.toString()
    );
    expect(remote.score_breakdown.mode_proximity_fit).toBe(15);
    expect(JSON.stringify(res.body)).not.toContain('32.8597');
    expect(JSON.stringify(res.body)).not.toContain('29.03');
  });

  test('MATCH-002: requires authentication', async () => {
    const res = await request(app).get('/api/matches');
    expect(res.status).toBe(401);
  });
});
