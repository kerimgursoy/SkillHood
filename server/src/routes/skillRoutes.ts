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
  // newest (default) | rating: best-rated providers first | credits: cheapest first
  sort: z.enum(['newest', 'rating', 'credits']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const createListingSchema = z.object({
  title: z.string().trim().min(4).max(120),
  description: z.string().trim().min(10).max(1000),
  category_id: objectIdSchema,
  exchange_type: z.enum(['LIVE', 'SERVICE']),
  delivery_mode: z.enum(['ONLINE', 'IN_PERSON', 'EITHER']).optional(),
  tier_level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
});

// is_active lets the owner hide (false) or re-publish (true) a listing.
const updateListingSchema = createListingSchema.partial().extend({
  is_active: z.boolean().optional(),
});

router.get('/categories', SkillListingController.listCategories);
router.get('/', validateRequest({ query: searchQuerySchema }), SkillListingController.searchListings);
router.post('/', verifyToken, validateRequest({ body: createListingSchema }), SkillListingController.createListing);
// Must stay above '/:skillId', otherwise Express would treat "mine" as a listing id.
router.get('/mine', verifyToken, SkillListingController.listMyListings);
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
