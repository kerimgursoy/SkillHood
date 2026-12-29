import { Router } from 'express';
import { z } from 'zod';
import { ModerationController } from '../controllers/ModerationController';
import { requireRole } from '../middleware/requireRole';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

// Every moderation route needs a signed-in MODERATOR or ADMIN.
router.use(verifyToken, requireRole('MODERATOR', 'ADMIN'));

const listQuerySchema = z.object({
  type: z.enum(['LIVE', 'SERVICE']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const resolveParams = z.object({
  exchangeType: z.enum(['LIVE', 'SERVICE']),
  exchangeId: objectIdSchema,
});

const resolveBody = z
  .object({
    outcome: z.enum(['REFUND_REQUESTER', 'PAY_PROVIDER', 'SPLIT']),
    provider_percent: z.number().int().min(1).max(99).optional(),
    // Required so every decision in the audit log explains itself.
    note: z.string().trim().min(5).max(1000),
  })
  .superRefine((body, ctx) => {
    if (body.outcome === 'SPLIT' && body.provider_percent === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['provider_percent'], message: 'SPLIT needs provider_percent (1-99).' });
    }
    if (body.outcome !== 'SPLIT' && body.provider_percent !== undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['provider_percent'], message: 'provider_percent is only used with SPLIT.' });
    }
  });

router.get('/disputes', validateRequest({ query: listQuerySchema }), ModerationController.listDisputes);
router.post(
  '/disputes/:exchangeType/:exchangeId/resolve',
  validateRequest({ params: resolveParams, body: resolveBody }),
  ModerationController.resolveDispute
);
router.post('/maintenance/settle-stale-sessions', ModerationController.settleStaleSessions);

export default router;
