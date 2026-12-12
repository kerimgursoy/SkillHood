import { Router } from 'express';
import { z } from 'zod';
import { SchedulingController } from '../controllers/SchedulingController';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const addAvailabilitySchema = z.object({
  start_time: z.string().datetime({ offset: true }).or(z.string().datetime()),
  end_time: z.string().datetime({ offset: true }).or(z.string().datetime()),
  is_recurring: z.boolean().default(false),
  day_of_week: z.number().int().min(0).max(6).optional(),
});

router.post(
  '/availability',
  verifyToken,
  validateRequest({ body: addAvailabilitySchema }),
  SchedulingController.addAvailability
);
// Must stay above '/availability/:userId' so "me" is not read as a user id.
router.get('/availability/me', verifyToken, SchedulingController.getMySlots);
router.get(
  '/availability/:userId',
  validateRequest({ params: z.object({ userId: objectIdSchema }) }),
  SchedulingController.getProviderSlots
);
router.delete(
  '/availability/:slotId',
  verifyToken,
  validateRequest({ params: z.object({ slotId: objectIdSchema }) }),
  SchedulingController.deleteSlot
);

export default router;
