import { connectDatabase, disconnectDatabase } from './config/db';
import {
  AvailabilitySlot,
  LiveSession,
  Rating,
  ServiceRequest,
  SkillCategory,
  SkillListing,
  Transaction,
  User,
} from './models';

export async function seedDatabase(): Promise<void> {
  // Only remove the previous SAMPLE data (sample users have firebase_uid "fb_..."),
  // so real accounts created through Firebase sign-up survive a re-seed.
  const sampleUsers = await User.find({ firebase_uid: /^fb_/ }).select('_id').lean();
  const sampleIds = sampleUsers.map((u) => u._id);
  await Promise.all([
    SkillListing.deleteMany({ user_id: { $in: sampleIds } }),
    LiveSession.deleteMany({
      $or: [{ teacher_id: { $in: sampleIds } }, { learner_id: { $in: sampleIds } }],
    }),
    ServiceRequest.deleteMany({
      $or: [{ provider_id: { $in: sampleIds } }, { requester_id: { $in: sampleIds } }],
    }),
    AvailabilitySlot.deleteMany({ user_id: { $in: sampleIds } }),
    Transaction.deleteMany({
      $or: [{ sender_id: { $in: sampleIds } }, { receiver_id: { $in: sampleIds } }],
    }),
    Rating.deleteMany({ $or: [{ rater_id: { $in: sampleIds } }, { ratee_id: { $in: sampleIds } }] }),
  ]);
  await User.deleteMany({ _id: { $in: sampleIds } });

  // Upsert by name instead of delete+insert: categories keep the same _id across re-seeds,
  // so listings that real users created don't point at a category that no longer exists.
  const categoryData = [
    { name: 'Programming', base_skill_value: 1.6, description: 'Software & web dev' },
    { name: 'Music', base_skill_value: 1.3, description: 'Instruments & theory' },
    { name: 'Gardening', base_skill_value: 1.0, description: 'Plant care & pruning' },
    { name: 'Design', base_skill_value: 1.4, description: 'UI/UX & graphics' },
    { name: 'Language', base_skill_value: 1.2, description: 'Conversation & language coaching' },
  ];
  const categories = await Promise.all(
    categoryData.map((c) =>
      SkillCategory.findOneAndUpdate(
        { name: c.name },
        { $set: c },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      ).orFail()
    )
  );

  const [progCat, musicCat, gardenCat, designCat] = categories;

  const users = await User.insertMany([
    {
      firebase_uid: 'fb_u1',
      username: 'demo_user',
      email: 'demo@skillhood.app',
      bio: 'CS student offering TypeScript mentoring and looking for guitar lessons.',
      wallet: { available_balance: 100.0, escrow_balance: 0, lifetime_earned: 32.03 },
      reputation_score: 4.6,
      reputation_factor: 1.43,
      matching_preferences: {
        wanted_category_ids: [musicCat._id, designCat._id],
        wanted_tags: ['guitar', 'figma'],
        preferred_exchange_type: 'ANY',
        min_provider_rating: 1.0,
        max_distance_km: 15,
      },
      location: {
        city: 'Ankara',
        neighborhood: 'Çankaya',
        coordinates: [32.8597, 39.9208],
      },
      is_active: true,
    },
    {
      firebase_uid: 'fb_u2',
      username: 'selin_k',
      email: 'selin@skillhood.app',
      bio: 'Classical guitarist & UI designer.',
      wallet: { available_balance: 142.0, escrow_balance: 0, lifetime_earned: 142.0 },
      reputation_score: 4.8,
      reputation_factor: 1.47,
      matching_preferences: {
        wanted_category_ids: [progCat._id],
        wanted_tags: ['typescript', 'react'],
        preferred_exchange_type: 'LIVE',
        min_provider_rating: 1.0,
      },
      location: {
        city: 'Ankara',
        neighborhood: 'Çankaya',
        coordinates: [32.854, 39.917],
      },
      is_active: true,
    },
    {
      firebase_uid: 'fb_u3',
      username: 'mert_a',
      email: 'mert@skillhood.app',
      bio: 'Urban gardening and bicycle maintenance.',
      wallet: { available_balance: 85.0, escrow_balance: 0, lifetime_earned: 85.0 },
      reputation_score: 4.2,
      reputation_factor: 1.36,
      matching_preferences: {
        wanted_category_ids: [musicCat._id],
        wanted_tags: ['guitar'],
        preferred_exchange_type: 'ANY',
        min_provider_rating: 1.0,
        max_distance_km: 8,
      },
      location: {
        city: 'Ankara',
        neighborhood: 'Keçiören',
        coordinates: [32.866, 39.98],
      },
      is_active: true,
    },
    {
      firebase_uid: 'fb_zero',
      username: 'zero_balance_user',
      email: 'zero@skillhood.app',
      bio: 'Test user with zero credits.',
      wallet: { available_balance: 0, escrow_balance: 0, lifetime_earned: 0 },
      reputation_score: 3.5,
      reputation_factor: 1.24,
      is_active: true,
    },
  ]);

  const [demoUser, selin, mert] = users;

  const listings = await SkillListing.insertMany([
    {
      user_id: selin._id,
      category_id: musicCat._id,
      title: 'Acoustic Guitar Fundamentals (1-on-1)',
      description: 'Chords, rhythm patterns, and fingerpicking for beginners.',
      exchange_type: 'LIVE',
      delivery_mode: 'EITHER',
      tier_level: 'BEGINNER',
      is_active: true,
    },
    {
      user_id: mert._id,
      category_id: gardenCat._id,
      title: 'Balcony Herb Garden Setup',
      description: 'Soil prep, potting, and seasonal care checklist delivered asynchronously.',
      exchange_type: 'SERVICE',
      delivery_mode: 'IN_PERSON',
      tier_level: 'BEGINNER',
      is_active: true,
    },
    {
      user_id: selin._id,
      category_id: designCat._id,
      title: 'Mobile App Figma Audit',
      description: 'Detailed WCAG 2.1 accessibility and UX review of up to 5 screens.',
      exchange_type: 'SERVICE',
      tier_level: 'ADVANCED',
      is_active: true,
    },
    {
      user_id: demoUser._id,
      category_id: progCat._id,
      title: 'TypeScript & React Native Architecture Review',
      description: 'Interactive debugging and modular architecture coaching.',
      exchange_type: 'LIVE',
      tier_level: 'INTERMEDIATE',
      is_active: true,
    },
  ]);

  const now = Date.now();
  await AvailabilitySlot.insertMany([
    {
      user_id: selin._id,
      start_time: new Date(now + 24 * 3600 * 1000),
      end_time: new Date(now + 25 * 3600 * 1000),
      is_booked: false,
    },
    {
      user_id: demoUser._id,
      start_time: new Date(now + 48 * 3600 * 1000),
      end_time: new Date(now + 49 * 3600 * 1000),
      is_booked: false,
    },
  ]);

  const pastSession = await LiveSession.create({
    skill_id: listings[3]._id,
    teacher_id: demoUser._id,
    learner_id: mert._id,
    scheduled_start: new Date(now - 5 * 24 * 3600 * 1000),
    duration_minutes: 60,
    agreed_credits: 32.03,
    factor_breakdown: {
      base_rate: 10,
      skill_value: 1.6,
      demand_factor: 1.4,
      reputation_factor: 1.43,
      total_credits: 32.03,
    },
    is_confirmed_by_teacher: true,
    is_confirmed_by_learner: true,
    status: 'COMPLETED',
    meeting_url: '',
  });

  await Transaction.create({
    sender_id: mert._id,
    receiver_id: demoUser._id,
    exchange_type: 'LIVE',
    reference_exchange_id: pastSession._id,
    amount: 32.03,
    factor_breakdown: pastSession.factor_breakdown,
    idempotency_key: `seed_${pastSession._id.toString()}`,
    status: 'COMPLETED',
  });

  await Rating.create({
    rater_id: mert._id,
    ratee_id: demoUser._id,
    exchange_type: 'LIVE',
    exchange_id: pastSession._id,
    score: 5,
    tags: ['Clear explanations', 'Patient'],
    decay_weight: 0.93,
    feedback: 'Clear explanations and very patient.',
    created_at: new Date(now - 5 * 24 * 3600 * 1000),
  });
}

if (require.main === module) {
  connectDatabase()
    .then(() => seedDatabase())
    .then(() => {
      console.log('Seeded SkillHood database successfully.');
      return disconnectDatabase();
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
