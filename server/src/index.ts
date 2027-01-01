import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { env } from './config/env';
import { getFirebaseAdmin } from './config/firebase';
import { SkillCategory } from './models';
import { DisputeService } from './services/DisputeService';

const STALE_SESSION_SWEEP_MS = 15 * 60 * 1000;

const DEFAULT_CATEGORIES = [
  { name: 'Programming', base_skill_value: 1.6, description: 'Software & web dev' },
  { name: 'Music', base_skill_value: 1.3, description: 'Instruments & theory' },
  { name: 'Gardening', base_skill_value: 1.0, description: 'Plant care & pruning' },
  { name: 'Design', base_skill_value: 1.4, description: 'UI/UX & graphics' },
  { name: 'Language', base_skill_value: 1.2, description: 'Conversation & language coaching' },
];

/** Ensures a fresh cloud database always has the 5 default categories without adding demo users. */
async function ensureDefaultCategories(): Promise<void> {
  const count = await SkillCategory.countDocuments();
  if (count > 0) return;
  await Promise.all(
    DEFAULT_CATEGORIES.map((c) =>
      SkillCategory.findOneAndUpdate(
        { name: c.name },
        { $setOnInsert: c },
        { upsert: true, new: true }
      )
    )
  );
  console.log(`Initialized ${DEFAULT_CATEGORIES.length} default skill categories.`);
}

/** Closes live sessions nobody confirmed or disputed in time, so escrow never stays locked. */
async function runStaleSessionSweep(): Promise<void> {
  try {
    const summary = await DisputeService.autoSettleStaleLiveSessions();
    if (summary.paid_teacher || summary.refunded_learner || summary.skipped) {
      console.log('Stale live-session sweep:', summary);
    }
  } catch (err) {
    console.error('Stale live-session sweep failed:', err);
  }
}

async function bootstrap() {
  await connectDatabase(env.mongoUri);
  getFirebaseAdmin();
  await ensureDefaultCategories();

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`SkillHood API server listening on http://localhost:${env.port}`);
  });

  void runStaleSessionSweep();
  const sweepTimer = setInterval(() => void runStaleSessionSweep(), STALE_SESSION_SWEEP_MS);
  sweepTimer.unref();

  const shutdown = async () => {
    clearInterval(sweepTimer);
    console.log('Shutting down SkillHood server gracefully...');
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
