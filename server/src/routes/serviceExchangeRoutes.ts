import { Router } from 'express';
import { z } from 'zod';
import { ServiceExchangeController } from '../controllers/ServiceExchangeController';
import { checkParticipation } from '../middleware/checkParticipation';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const createServiceSchema = z.object({
  skill_id: objectIdSchema,
  description: z.string().trim().min(10).max(2000),
  deadline: z.string().datetime({ offset: true }).or(z.string().datetime()).optional(),
  duration_minutes: z.number().int().min(15).max(1440).default(60),
  idempotency_key: z.string().min(4).max(128).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED']).optional(),
  deliverable_notes: z.string().max(2000).optional(),
  deliverable_urls: z.array(z.string().url()).max(10).optional(),
});

const disputeSchema = z.object({
  reason: z.string().trim().min(5).max(1000),
});

const serviceIdParams = z.object({ serviceId: objectIdSchema });

router.post(
  '/',
  verifyToken,
  validateRequest({ body: createServiceSchema }),
  ServiceExchangeController.createServiceRequest
);
router.get('/', verifyToken, ServiceExchangeController.listMyServiceRequests);
router.get(
  '/:serviceId',
  verifyToken,
  validateRequest({ params: serviceIdParams }),
  checkParticipation('SERVICE', 'serviceId'),
  ServiceExchangeController.getServiceRequest
);
router.put(
  '/:serviceId/status',
  verifyToken,
  validateRequest({ params: serviceIdParams, body: updateStatusSchema }),
  checkParticipation('SERVICE', 'serviceId'),
  ServiceExchangeController.updateTaskStatus
);
router.post(
  '/:serviceId/sign-off',
  verifyToken,
  validateRequest({ params: serviceIdParams }),
  checkParticipation('SERVICE', 'serviceId'),
  ServiceExchangeController.completeTaskSignOff
);
router.post(
  '/:serviceId/cancel',
  verifyToken,
  validateRequest({ params: serviceIdParams }),
  checkParticipation('SERVICE', 'serviceId'),
  ServiceExchangeController.cancelServiceRequest
);
router.post(
  '/:serviceId/dispute',
  verifyToken,
  validateRequest({ params: serviceIdParams, body: disputeSchema }),
  checkParticipation('SERVICE', 'serviceId'),
  ServiceExchangeController.raiseDispute
);

export default router;
