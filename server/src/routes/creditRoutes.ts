import { Router } from 'express';
import { z } from 'zod';
import { CreditValuationController } from '../controllers/CreditValuationController';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const estimateSchema = z.object({
  skill_id: objectIdSchema,
  provider_id: objectIdSchema.optional(),
  duration_minutes: z.number().int().min(15).max(1440).default(60),
});

const transactionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

router.post(
  '/calculate-estimate',
  verifyToken,
  validateRequest({ body: estimateSchema }),
  CreditValuationController.getValuationEstimate
);
router.get(
  '/transactions',
  verifyToken,
  validateRequest({ query: transactionsQuerySchema }),
  CreditValuationController.getTransactions
);
router.get('/wallet', verifyToken, CreditValuationController.getWallet);

export default router;
