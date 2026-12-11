import express from 'express';
import helmet from 'helmet';
import { corsMiddleware } from './middleware/cors';
import { errorHandler } from './middleware/errorHandler';
import authRoutes from './routes/authRoutes';
import creditRoutes from './routes/creditRoutes';
import liveExchangeRoutes from './routes/liveExchangeRoutes';
import ratingRoutes from './routes/ratingRoutes';
import schedulingRoutes from './routes/schedulingRoutes';
import serviceExchangeRoutes from './routes/serviceExchangeRoutes';
import skillRoutes from './routes/skillRoutes';
import userRoutes from './routes/userRoutes';
import { NotFoundError } from './utils/errors';

export function createApp() {
  const app = express();

  app.use(helmet());
  app.use(corsMiddleware);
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
  app.use('/api/ratings', ratingRoutes);
  app.use('/api/scheduling', schedulingRoutes);

  app.use((_req, _res, next) => {
    next(new NotFoundError('API endpoint not found.'));
  });

  app.use(errorHandler);

  return app;
}
