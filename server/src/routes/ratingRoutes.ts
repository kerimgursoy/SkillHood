import { Router } from 'express';
import { z } from 'zod';
import { ReputationController } from '../controllers/ReputationController';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const submitRatingSchema = z.object({
  exchange_id: objectIdSchema,
  exchange_type: z.enum(['LIVE', 'SERVICE']).optional(),
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  feedback: z.string().max(1000).optional(),
});

router.post('/', verifyToken, validateRequest({ body: submitRatingSchema }), ReputationController.submitRating);
router.get('/mine', verifyToken, ReputationController.getMyGivenRatings);
router.get(
  '/user/:userId',
  validateRequest({ params: z.object({ userId: objectIdSchema }) }),
  ReputationController.getUserRatings
);

export default router;
