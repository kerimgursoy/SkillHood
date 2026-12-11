import { Router } from 'express';
import { z } from 'zod';
import { SkillListingController } from '../controllers/SkillListingController';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const searchQuerySchema = z.object({
  q: z.string().max(100).optional(),
  category_id: objectIdSchema.optional(),
  exchange_type: z.enum(['LIVE', 'SERVICE']).optional(),
  min_rating: z.coerce.number().min(1).max(5).optional(),
  user_id: objectIdSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const createListingSchema = z.object({
  title: z.string().trim().min(4).max(120),
  description: z.string().trim().min(10).max(1000),
  category_id: objectIdSchema,
  exchange_type: z.enum(['LIVE', 'SERVICE']),
  tier_level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
});

const updateListingSchema = createListingSchema.partial();

router.get('/categories', SkillListingController.listCategories);
router.get('/', validateRequest({ query: searchQuerySchema }), SkillListingController.searchListings);
router.post('/', verifyToken, validateRequest({ body: createListingSchema }), SkillListingController.createListing);
router.get(
  '/:skillId',
  validateRequest({ params: z.object({ skillId: objectIdSchema }) }),
  SkillListingController.getListingById
);
router.put(
  '/:skillId',
  verifyToken,
  validateRequest({ params: z.object({ skillId: objectIdSchema }), body: updateListingSchema }),
  SkillListingController.updateListing
);
router.delete(
  '/:skillId',
  verifyToken,
  validateRequest({ params: z.object({ skillId: objectIdSchema }) }),
  SkillListingController.deleteListing
);

export default router;
