import { Router } from 'express';
import { z } from 'zod';
import { UploadController } from '../controllers/UploadController';
import { checkParticipation } from '../middleware/checkParticipation';
import { objectIdSchema, validateRequest } from '../middleware/validateRequest';
import { verifyToken } from '../middleware/verifyToken';

const router = Router();

const uploadBodySchema = z.object({
  filename: z.string().trim().min(1).max(200),
  mime_type: z.string().trim().max(150).default('application/octet-stream'),
  data_base64: z.string().min(4),
});

const serviceIdParams = z.object({ serviceId: objectIdSchema });

router.post('/avatar', verifyToken, validateRequest({ body: uploadBodySchema }), UploadController.uploadAvatar);
router.post(
  '/deliverable/:serviceId',
  verifyToken,
  validateRequest({ params: serviceIdParams, body: uploadBodySchema }),
  checkParticipation('SERVICE', 'serviceId'),
  UploadController.uploadDeliverable
);

export default router;
