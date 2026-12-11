import cors from 'cors';
import { env } from '../config/env';
import { ForbiddenError } from '../utils/errors';

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    // Allow native mobile clients / server-to-server / test runners with no Origin header
    if (!origin) {
      callback(null, true);
      return;
    }
    if (env.corsOrigins.includes(origin)) {
      callback(null, true);
      return;
    }
    callback(new ForbiddenError(`Origin ${origin} is not allowed by CORS policy.`));
  },
  credentials: true,
});
