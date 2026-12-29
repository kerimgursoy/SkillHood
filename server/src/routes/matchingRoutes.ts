import { Router } from 'express';
import { z } from 'zod';
import { MatchingController } from '../controllers/MatchingController';
import { validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const booleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => v === true || v === 'true');

const matchQuerySchema = z.object({
  exchange_type: z.enum(['LIVE', 'SERVICE']).optional(),
  min_rating: z.coerce.number().min(1).max(5).optional(),
  only_affordable: booleanQuery.optional(),
  only_available: booleanQuery.optional(),
  only_reciprocal: booleanQuery.optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

router.get('/', verifyToken, validateRequest({ query: matchQuerySchema }), MatchingController.getRecommendations);
router.get(
  '/reciprocal',
  verifyToken,
  validateRequest({ query: matchQuerySchema }),
  MatchingController.getReciprocalMatches
);

export default router;
