import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { env } from './config/env';
import { getFirebaseAdmin } from './config/firebase';
import { DisputeService } from './services/DisputeService';

const STALE_SESSION_SWEEP_MS = 15 * 60 * 1000;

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
