import { Router } from 'express';
import { z } from 'zod';
import { AuthController } from '../controllers/AuthController';
import { validateRequest } from '../middleware/validateRequest';
import { verifyFirebaseTokenOnly, verifyToken } from '../middleware/verifyToken';

const router = Router();

const registerSchema = z.object({
  username: z.string().trim().min(2).max(40),
  email: z.string().trim().email(),
  bio: z.string().max(500).optional(),
  fcm_token: z.string().min(1).optional(),
  consent: z
    .object({
      kvkk_accepted: z.boolean().optional(),
      gdpr_accepted: z.boolean().optional(),
      marketing_opt_in: z.boolean().optional(),
    })
    .optional(),
});

const loginSchema = z
  .object({
    fcm_token: z.string().min(1).optional(),
  })
  .optional();

const failedLoginSchema = z.object({
  email: z.string().trim().email(),
});

const logoutSchema = z
  .object({
    fcm_token: z.string().min(1).optional(),
  })
  .optional();

router.post(
  '/register',
  verifyFirebaseTokenOnly,
  validateRequest({ body: registerSchema }),
  AuthController.register
);
router.post('/login', verifyToken, validateRequest({ body: loginSchema }), AuthController.login);
router.post(
  '/failed-login',
  validateRequest({ body: failedLoginSchema }),
  AuthController.recordFailedLoginAttempt
);
router.post('/refresh-token', verifyToken, AuthController.refreshToken);
router.post('/logout', verifyToken, validateRequest({ body: logoutSchema }), AuthController.logout);

export default router;
