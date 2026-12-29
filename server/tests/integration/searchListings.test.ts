import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app';
import { SkillCategory, SkillListing, User } from '../../src/models';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb } from './setup';

const app = createApp();

describe('Integration: Skill search — DB paging, sorting & batched valuation (SRCH-001..003)', () => {
  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    mockFirebaseService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    mongoose.set('debug', false);
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  async function seed() {
    const register = (token: string, username: string, email: string) =>
      request(app).post('/api/auth/register').set('Authorization', `Bearer ${token}`).send({ username, email });
    const alice = (await register('token-alice', 'alice', 'alice@skillhood.app')).body.user;
    const bob = (await register('token-bob', 'bob', 'bob@skillhood.app')).body.user;
    const charlie = (await register('token-charlie', 'charlie', 'charlie@skillhood.app')).body.user;

    // Cached reputation drives min_rating and sort=rating.
    await User.updateOne({ _id: alice._id }, { $set: { reputation_score: 4.8 } });
    await User.updateOne({ _id: bob._id }, { $set: { reputation_score: 3.0 } });

    const cheap = await SkillCategory.create({ name: 'Cooking', base_skill_value: 1.0 });
    const pricey = await SkillCategory.create({ name: 'Programming', base_skill_value: 2.0 });

    const make = (user: string, category: unknown, title: string, tier: string, minutesAgo: number) =>
      SkillListing.create({
        user_id: user,
        category_id: category,
        title,
        description: `${title} — a friendly neighbourhood lesson.`,
        exchange_type: 'LIVE',
        tier_level: tier,
        created_at: new Date(Date.now() - minutesAgo * 60_000),
      });

    const listings = {
      pasta: await make(alice._id, cheap._id, 'Pasta basics', 'BEGINNER', 30), // 10 x 1.0 x 1.0
      ts: await make(bob._id, pricey._id, 'TypeScript deep dive', 'ADVANCED', 20), // 10 x 2.0 x 1.5
      sushi: await make(bob._id, cheap._id, 'Sushi rolling', 'ADVANCED', 10), // 10 x 1.0 x 1.5
      react: await make(alice._id, pricey._id, 'React intro', 'BEGINNER', 5), // 10 x 2.0 x 1.0
    };

    // Charlie's listing must disappear once his account is deactivated.
    await make(charlie._id, cheap._id, 'Bread baking', 'BEGINNER', 1);
    await User.updateOne({ _id: charlie._id }, { $set: { is_active: false } });

    return { alice, bob, listings };
  }

  const titles = (res: request.Response) => res.body.listings.map((l: { title: string }) => l.title);

  test('SRCH-001: newest / rating / credits sorting, paging and filters happen in the database', async () => {
    await seed();

    const newest = await request(app).get('/api/skills');
    expect(newest.status).toBe(200);
    expect(newest.body.total).toBe(4); // inactive provider excluded from total too
    expect(newest.body.sort).toBe('newest');
    expect(titles(newest)).toEqual(['React intro', 'Sushi rolling', 'TypeScript deep dive', 'Pasta basics']);

    const credits = await request(app).get('/api/skills?sort=credits');
    expect(titles(credits)).toEqual(['Pasta basics', 'Sushi rolling', 'React intro', 'TypeScript deep dive']);
    const prices = credits.body.listings.map((l: { valuation: { total_credits: number } }) => l.valuation.total_credits);
    expect([...prices].sort((a, b) => a - b)).toEqual(prices);

    const rating = await request(app).get('/api/skills?sort=rating');
    expect(titles(rating).slice(0, 2)).toEqual(['React intro', 'Pasta basics']); // alice (4.8) first, newest within
    expect(rating.body.listings[0].user_id.username).toBe('alice');

    const page1 = await request(app).get('/api/skills?sort=credits&limit=3&page=1');
    const page2 = await request(app).get('/api/skills?sort=credits&limit=3&page=2');
    expect(page1.body.has_more).toBe(true);
    expect(page2.body.has_more).toBe(false);
    expect([...titles(page1), ...titles(page2)]).toEqual(titles(credits));

    const minRating = await request(app).get('/api/skills?min_rating=4');
    expect(minRating.body.total).toBe(2);

    const keyword = await request(app).get('/api/skills?q=type');
    expect(titles(keyword)).toEqual(['TypeScript deep dive']);

    const badSort = await request(app).get('/api/skills?sort=cheapest');
    expect(badSort.status).toBe(400);
  });

  test('SRCH-002: search price equals the booking estimate for the same listing', async () => {
    const { listings } = await seed();
    const search = await request(app).get('/api/skills?q=Sushi');
    const estimate = await request(app)
      .post('/api/credits/calculate-estimate')
      .set('Authorization', 'Bearer token-alice')
      .send({ skill_id: listings.sushi._id.toString(), duration_minutes: 60 });
    expect(estimate.status).toBe(200);
    expect(search.body.listings[0].valuation).toEqual(estimate.body.breakdown);
  });

  test('SRCH-003: query count does not grow with the number of listings (no N+1)', async () => {
    const { alice } = await seed();
    const category = await SkillCategory.findOne({ name: 'Cooking' }).lean();

    const countQueries = async () => {
      let n = 0;
      mongoose.set('debug', () => {
        n += 1;
      });
      const res = await request(app).get('/api/skills?limit=50');
      mongoose.set('debug', false);
      expect(res.status).toBe(200);
      return { n, shown: res.body.listings.length };
    };

    const small = await countQueries();

    // 20 more listings in an existing (category, type) pair.
    await SkillListing.insertMany(
      Array.from({ length: 20 }, (_, i) => ({
        user_id: alice._id,
        category_id: category!._id,
        title: `Extra cooking class ${i}`,
        description: 'More neighbourhood cooking.',
        exchange_type: 'LIVE',
        tier_level: 'BEGINNER',
      }))
    );
    const large = await countQueries();

    expect(small.n).toBeGreaterThan(0); // the counter really sees queries
    expect(large.shown).toBe(small.shown + 20);
    expect(large.n).toBe(small.n);
  });
});
