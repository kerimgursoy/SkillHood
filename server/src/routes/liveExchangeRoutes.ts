import { Router } from 'express';
import { z } from 'zod';
import { LiveExchangeController } from '../controllers/LiveExchangeController';
import { checkParticipation } from '../middleware/checkParticipation';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';
import { MEETING_URL_HELP, normalizeMeetingUrl } from '../utils/meetingUrl';

const router = Router();

const bookSessionSchema = z.object({
  skill_id: objectIdSchema,
  provider_id: objectIdSchema.optional(),
  slot_id: objectIdSchema.optional(),
  scheduled_start: z.string().datetime({ offset: true }).or(z.string().datetime()),
  duration_minutes: z.number().int().min(15).max(480).default(60),
  idempotency_key: z.string().min(4).max(128).optional(),
});

const meetingUrlSchema = z.object({
  meeting_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => normalizeMeetingUrl(v) !== null, { message: MEETING_URL_HELP }),
});

const disputeSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
});

const exchangeIdParams = z.object({ exchangeId: objectIdSchema });

router.post('/', verifyToken, validateRequest({ body: bookSessionSchema }), LiveExchangeController.bookSession);
router.get('/', verifyToken, LiveExchangeController.listMySessions);
router.get(
  '/:exchangeId',
  verifyToken,
  validateRequest({ params: exchangeIdParams }),
  checkParticipation('LIVE', 'exchangeId'),
  LiveExchangeController.getSession
);
router.put(
  '/:exchangeId/meeting-url',
  verifyToken,
  validateRequest({ params: exchangeIdParams, body: meetingUrlSchema }),
  checkParticipation('LIVE', 'exchangeId'),
  LiveExchangeController.setMeetingUrl
);
router.post(
  '/:exchangeId/confirm',
  verifyToken,
  validateRequest({ params: exchangeIdParams }),
  checkParticipation('LIVE', 'exchangeId'),
  LiveExchangeController.confirmSession
);
router.post(
  '/:exchangeId/cancel',
  verifyToken,
  validateRequest({ params: exchangeIdParams }),
  checkParticipation('LIVE', 'exchangeId'),
  LiveExchangeController.cancelSession
);
router.post(
  '/:exchangeId/dispute',
  verifyToken,
  validateRequest({ params: exchangeIdParams, body: disputeSchema }),
  checkParticipation('LIVE', 'exchangeId'),
  LiveExchangeController.raiseDispute
);

export default router;
