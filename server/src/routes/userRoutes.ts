import { Router } from 'express';
import { z } from 'zod';
import { UserController } from '../controllers/UserController';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const updateProfileSchema = z.object({
  username: z.string().trim().min(2).max(40).optional(),
  bio: z.string().max(500).optional(),
  avatar_url: z.string().url().or(z.literal('')).optional(),
  fcm_token: z.string().min(1).optional(),
  remove_fcm_token: z.string().min(1).optional(),
  notification_preferences: z
    .object({
      push_enabled: z.boolean().optional(),
      email_enabled: z.boolean().optional(),
    })
    .optional(),
  matching_preferences: z
    .object({
      wanted_category_ids: z.array(objectIdSchema).max(20).optional(),
      wanted_tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
      preferred_exchange_type: z.enum(['ANY', 'LIVE', 'SERVICE']).optional(),
      min_provider_rating: z.number().min(1).max(5).optional(),
      max_distance_km: z.number().min(0.5).max(500).nullable().optional(),
    })
    .optional(),
  location: z
    .object({
      city: z.string().trim().max(80).optional(),
      neighborhood: z.string().trim().max(80).optional(),
      coordinates: z
        .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
        .nullable()
        .optional(),
    })
    .optional(),
  consent: z
    .object({
      kvkk_accepted: z.boolean().optional(),
      gdpr_accepted: z.boolean().optional(),
      marketing_opt_in: z.boolean().optional(),
    })
    .optional(),
});

router.get('/me', verifyToken, UserController.getProfile);
router.put('/me', verifyToken, validateRequest({ body: updateProfileSchema }), UserController.updateProfile);
router.get('/me/export', verifyToken, UserController.exportUserData);
router.delete('/me', verifyToken, UserController.deleteAccount);
router.get('/dashboard', verifyToken, UserController.getDashboard);
router.get('/notifications', verifyToken, UserController.getNotifications);
router.put('/notifications/read-all', verifyToken, UserController.markAllNotificationsRead);
router.put(
  '/notifications/:notificationId/read',
  verifyToken,
  validateRequest({ params: z.object({ notificationId: objectIdSchema }) }),
  UserController.markNotificationRead
);

export default router;
