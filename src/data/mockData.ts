import {
  AvailabilitySlot,
  LiveSession,
  Rating,
  ServiceRequest,
  SkillCategory,
  SkillListing,
  Transaction,
  User,
} from '../types/models';

export const INITIAL_USERS: User[] = [
  {
    _id: 'u1',
    firebase_uid: 'fb_u1',
    username: 'demo_user',
    email: 'demo@skillhood.app',
    bio: 'CS student offering TypeScript mentoring and looking for guitar lessons.',
    wallet: { available_balance: 100.0, escrow_balance: 24.5 },
    reputation_score: 4.6,
    reputation_factor: 1.43,
    is_active: true,
    created_at: '2026-09-01T10:00:00Z',
  },
  {
    _id: 'u2',
    firebase_uid: 'fb_u2',
    username: 'selin_k',
    email: 'selin@skillhood.app',
    bio: 'Classical guitarist & UI designer.',
    wallet: { available_balance: 142.0, escrow_balance: 0 },
    reputation_score: 4.8,
    reputation_factor: 1.47,
    is_active: true,
    created_at: '2026-08-15T10:00:00Z',
  },
  {
    _id: 'u3',
    firebase_uid: 'fb_u3',
    username: 'mert_a',
    email: 'mert@skillhood.app',
    bio: 'Urban gardening and bicycle maintenance.',
    wallet: { available_balance: 85.0, escrow_balance: 0 },
    reputation_score: 4.2,
    reputation_factor: 1.36,
    is_active: true,
    created_at: '2026-10-01T10:00:00Z',
  },
];

export const INITIAL_CATEGORIES: SkillCategory[] = [
  { _id: 'c1', name: 'Programming', base_skill_value: 1.6, demand_factor: 1.4, description: 'Software & web dev' },
  { _id: 'c2', name: 'Music', base_skill_value: 1.3, demand_factor: 1.2, description: 'Instruments & theory' },
  { _id: 'c3', name: 'Gardening', base_skill_value: 1.0, demand_factor: 0.9, description: 'Plant care & pruning' },
  { _id: 'c4', name: 'Design', base_skill_value: 1.4, demand_factor: 1.3, description: 'UI/UX & graphics' },
];

export const INITIAL_LISTINGS: SkillListing[] = [
  {
    _id: 'l1',
    user_id: 'u2',
    category_id: 'c2',
    title: 'Acoustic Guitar Fundamentals (1-on-1)',
    description: 'Chords, rhythm patterns, and fingerpicking for beginners.',
    exchange_type: 'LIVE',
    tier_level: 'BEGINNER',
    is_active: true,
    created_at: '2026-11-20T12:00:00Z',
  },
  {
    _id: 'l2',
    user_id: 'u3',
    category_id: 'c3',
    title: 'Balcony Herb Garden Setup',
    description: 'Soil prep, potting, and seasonal care checklist delivered asynchronously.',
    exchange_type: 'SERVICE',
    tier_level: 'BEGINNER',
    is_active: true,
    created_at: '2026-11-25T09:00:00Z',
  },
  {
    _id: 'l3',
    user_id: 'u2',
    category_id: 'c4',
    title: 'Mobile App Figma Audit',
    description: 'Detailed WCAG 2.1 accessibility and UX review of up to 5 screens.',
    exchange_type: 'SERVICE',
    tier_level: 'ADVANCED',
    is_active: true,
    created_at: '2026-11-28T15:30:00Z',
  },
];

export const INITIAL_LIVE_SESSIONS: LiveSession[] = [
  {
    _id: 'ls1',
    skill_id: 'l1',
    teacher_id: 'u2',
    learner_id: 'u1',
    scheduled_start: '2026-12-08T18:00:00Z',
    duration_minutes: 60,
    agreed_credits: 22.93,
    is_confirmed_by_teacher: true,
    is_confirmed_by_learner: false,
    status: 'SCHEDULED',
    meeting_url: 'https://meet.skillhood.app/ls1',
  },
];

export const INITIAL_SERVICE_REQUESTS: ServiceRequest[] = [
  {
    _id: 'sr1',
    skill_id: 'l2',
    requester_id: 'u1',
    provider_id: 'u3',
    description: 'Help organize 6 pots of basil, mint, and rosemary on a south-facing balcony.',
    deadline: '2026-12-12T17:00:00Z',
    agreed_credits: 12.24,
    status: 'IN_PROGRESS',
    deliverable_notes: 'Planting plan uploaded, waiting for final photo confirmation.',
    deliverable_urls: ['https://storage.skillhood.app/deliverables/herb-guide.pdf'],
  },
];

export const INITIAL_SLOTS: AvailabilitySlot[] = [
  { _id: 's1', user_id: 'u2', start_time: '2026-12-09T17:00:00Z', end_time: '2026-12-09T18:00:00Z', is_booked: false },
  { _id: 's2', user_id: 'u1', start_time: '2026-12-10T14:00:00Z', end_time: '2026-12-10T15:00:00Z', is_booked: false },
];

export const INITIAL_TRANSACTIONS: Transaction[] = [
  {
    _id: 't1',
    sender_id: 'u3',
    receiver_id: 'u1',
    exchange_type: 'LIVE',
    reference_exchange_id: 'ls0',
    amount: 32.03,
    factor_breakdown: {
      base_rate: 10,
      skill_value: 1.6,
      demand_factor: 1.4,
      reputation_factor: 1.43,
      total_credits: 32.03,
    },
    idempotency_key: 'idem_t1',
    status: 'COMPLETED',
    created_at: '2026-11-30T19:00:00Z',
  },
];

export const INITIAL_RATINGS: Rating[] = [
  {
    _id: 'r1',
    rater_id: 'u3',
    ratee_id: 'u1',
    exchange_type: 'LIVE',
    exchange_id: 'ls0',
    score: 5,
    decay_weight: 0.93,
    feedback: 'Clear explanations and very patient.',
    created_at: '2026-11-30T19:10:00Z',
  },
];