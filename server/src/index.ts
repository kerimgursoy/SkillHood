import { createApp } from './app';
import { connectDatabase, disconnectDatabase } from './config/db';
import { env } from './config/env';
import { getFirebaseAdmin } from './config/firebase';

async function bootstrap() {
  await connectDatabase(env.mongoUri);
  getFirebaseAdmin();

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`SkillHood API server listening on http://localhost:${env.port}`);
  });

  const shutdown = async () => {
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
