import express from 'express';
import path from 'path';
import helmet from 'helmet';
import { UPLOADS_ROOT } from './controllers/UploadController';
import { corsMiddleware } from './middleware/cors';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/authRoutes';
import creditRoutes from './routes/creditRoutes';
import liveExchangeRoutes from './routes/liveExchangeRoutes';
import matchingRoutes from './routes/matchingRoutes';
import moderationRoutes from './routes/moderationRoutes';
import ratingRoutes from './routes/ratingRoutes';
import schedulingRoutes from './routes/schedulingRoutes';
import serviceExchangeRoutes from './routes/serviceExchangeRoutes';
import skillRoutes from './routes/skillRoutes';
import uploadRoutes from './routes/uploadRoutes';
import userRoutes from './routes/userRoutes';
import { NotFoundError } from './utils/errors';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      // Allow the Expo web client on localhost:8081 to display avatars and files served from /uploads.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(corsMiddleware);

  // Static files for uploaded avatars & deliverables. Non-image/non-pdf deliverables download as attachments.
  app.use(
    '/uploads',
    express.static(UPLOADS_ROOT, {
      setHeaders: (res, filePath) => {
        const ext = path.extname(filePath).toLowerCase();
        const inlineSafe = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.pdf']);
        if (!inlineSafe.has(ext)) {
          res.setHeader('Content-Disposition', 'attachment');
        }
      },
    })
  );

  // Larger JSON body limit only for base64 file uploads; all other routes stay at 1mb.
  app.use('/api/uploads', express.json({ limit: '12mb' }), uploadRoutes);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', service: 'skillhood-server' });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/skills', skillRoutes);
  app.use('/api/liveexchanges', liveExchangeRoutes);
  app.use('/api/serviceexchanges', serviceExchangeRoutes);
  app.use('/api/credits', creditRoutes);
  app.use('/api/matches', matchingRoutes);
  app.use('/api/ratings', ratingRoutes);
  app.use('/api/scheduling', schedulingRoutes);
  app.use('/api/moderation', moderationRoutes);

  app.use((_req, _res, next) => {
    next(new NotFoundError('API endpoint not found.'));
  });

  app.use(errorHandler);

  return app;
}
