import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { IServiceRequest, Transaction, User, redactUserCoordinates } from '../models';
import { FirebaseService } from '../services/FirebaseService';
import { NotificationService } from '../services/NotificationService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

export const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');
export const AVATARS_DIR = path.join(UPLOADS_ROOT, 'avatars');
export const DELIVERABLES_DIR = path.join(UPLOADS_ROOT, 'deliverables');

const AVATAR_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

const DELIVERABLE_MIMES: Record<string, string> = {
  ...AVATAR_MIMES,
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/markdown': 'md',
  'text/csv': 'csv',
  'application/json': 'json',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

const SAFE_DELIVERABLE_EXTS = new Set(Object.values(DELIVERABLE_MIMES));

const MAX_AVATAR_BYTES = 3 * 1024 * 1024;
const MAX_DELIVERABLE_BYTES = 8 * 1024 * 1024;

function decodeBase64Payload(raw: string): Buffer {
  const stripped = raw.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
  if (!stripped || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    throw new BadRequestError('Invalid file data.');
  }
  const buf = Buffer.from(stripped, 'base64');
  if (buf.length === 0) {
    throw new BadRequestError('Uploaded file is empty.');
  }
  return buf;
}

function sanitizeBaseName(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  const cleaned = base.replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return cleaned || 'file';
}

function resolveExtension(filename: string, mimeType: string, mimeMap: Record<string, string>, allowExtFallback: boolean): string {
  const normalizedMime = mimeType.trim().toLowerCase().split(';')[0];
  if (mimeMap[normalizedMime]) {
    return mimeMap[normalizedMime];
  }
  if (allowExtFallback && (normalizedMime === 'application/octet-stream' || normalizedMime === '')) {
    const ext = path.extname(filename).replace('.', '').toLowerCase();
    if (SAFE_DELIVERABLE_EXTS.has(ext)) return ext;
  }
  throw new BadRequestError('Unsupported file type.');
}

function buildPublicUrl(req: Request, relativePath: string): string {
  const host = req.get('host');
  if (!host) return relativePath;
  return `${req.protocol}://${host}${relativePath}`;
}

function shouldUseFirebaseStorage(): boolean {
  if (process.env.FORCE_FIREBASE_STORAGE === 'true') return true;
  if (env.nodeEnv === 'test') return false;
  return Boolean(env.firebaseStorageBucket && env.firebaseStorageBucket !== 'skillhood-dev.appspot.com');
}

async function storeUploadedFile(params: {
  req: Request;
  buffer: Buffer;
  contentType: string;
  storagePath: string;
  localDir: string;
  localRelativeUrl: string;
  savedName: string;
}): Promise<string> {
  const { req, buffer, contentType, storagePath, localDir, localRelativeUrl, savedName } = params;
  if (shouldUseFirebaseStorage()) {
    try {
      return await FirebaseService.uploadFile(buffer, storagePath, contentType);
    } catch (err) {
      // If Firebase Storage is temporarily unreachable or unconfigured on a dev machine,
      // fall back to local disk so demo uploads still succeed.
      console.warn('[UploadController] Firebase Storage upload failed, falling back to local disk:', err);
    }
  }
  fs.mkdirSync(localDir, { recursive: true });
  fs.writeFileSync(path.join(localDir, savedName), buffer);
  return buildPublicUrl(req, localRelativeUrl);
}

export class UploadController {
  static async uploadAvatar(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { filename, mime_type, data_base64 } = req.body as {
        filename: string;
        mime_type: string;
        data_base64: string;
      };

      const ext = resolveExtension(filename, mime_type, AVATAR_MIMES, false);
      const normalizedMime = mime_type.trim().toLowerCase().split(';')[0] || 'image/jpeg';
      const buffer = decodeBase64Payload(data_base64);
      if (buffer.length > MAX_AVATAR_BYTES) {
        throw new BadRequestError('Profile picture must be 3 MB or smaller.');
      }

      const existing = await User.findById(userId).select('avatar_url').lean();
      if (!existing) throw new NotFoundError('User profile not found.');

      const savedName = `${userId}_${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const url = await storeUploadedFile({
        req,
        buffer,
        contentType: normalizedMime,
        storagePath: `avatars/${userId}/${savedName}`,
        localDir: AVATARS_DIR,
        localRelativeUrl: `/uploads/avatars/${savedName}`,
        savedName,
      });

      const updated = await User.findByIdAndUpdate(
        userId,
        { $set: { avatar_url: url } },
        { new: true }
      )
        .select('-failed_login_attempts -lockout_until -location.coordinates')
        .lean();

      // Remove the previous avatar (Firebase Storage or local disk) if this user already uploaded one.
      if (existing.avatar_url && existing.avatar_url !== url) {
        if (existing.avatar_url.includes('firebasestorage.googleapis.com')) {
          void FirebaseService.deleteFileByUrl(existing.avatar_url);
        } else if (existing.avatar_url.includes('/uploads/avatars/')) {
          const oldName = path.basename(existing.avatar_url.split('?')[0]);
          const oldPath = path.join(AVATARS_DIR, oldName);
          if (oldName !== savedName && fs.existsSync(oldPath)) {
            fs.unlink(oldPath, () => {});
          }
        }
      }

      res.status(200).json({ avatar_url: url, user: redactUserCoordinates(updated) });
    } catch (err) {
      next(err);
    }
  }

  static async uploadDeliverable(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const serviceReq = res.locals.exchange as IServiceRequest;
      if (serviceReq.provider_id.toString() !== userId) {
        throw new ForbiddenError('Only the service provider can upload deliverable files.');
      }
      if (!['ACCEPTED', 'IN_PROGRESS', 'COMPLETED'].includes(serviceReq.status)) {
        throw new ConflictError(`Cannot upload deliverables while task is ${serviceReq.status}.`);
      }
      const alreadySettled = await Transaction.exists({
        reference_exchange_id: serviceReq._id,
        status: 'COMPLETED',
      });
      if (alreadySettled) {
        throw new ConflictError('Cannot upload deliverables after payment has been released.');
      }
      if (serviceReq.deliverable_urls.length >= 10) {
        throw new BadRequestError('A task can have at most 10 deliverable links or files.');
      }

      const { filename, mime_type, data_base64 } = req.body as {
        filename: string;
        mime_type: string;
        data_base64: string;
      };

      const ext = resolveExtension(filename, mime_type, DELIVERABLE_MIMES, true);
      const normalizedMime = mime_type.trim().toLowerCase().split(';')[0] || 'application/octet-stream';
      const buffer = decodeBase64Payload(data_base64);
      if (buffer.length > MAX_DELIVERABLE_BYTES) {
        throw new BadRequestError('Deliverable file must be 8 MB or smaller.');
      }

      const base = sanitizeBaseName(filename);
      const savedName = `${base}--${crypto.randomUUID().slice(0, 8)}.${ext}`;
      const url = await storeUploadedFile({
        req,
        buffer,
        contentType: normalizedMime,
        storagePath: `deliverables/${serviceReq._id.toString()}/${savedName}`,
        localDir: DELIVERABLES_DIR,
        localRelativeUrl: `/uploads/deliverables/${savedName}`,
        savedName,
      });

      serviceReq.deliverable_urls = [...serviceReq.deliverable_urls, url];
      await serviceReq.save();

      await NotificationService.notifyUser({
        userId: serviceReq.requester_id,
        title: 'Deliverable File Uploaded',
        message: `The provider uploaded "${base}.${ext}" for your service request.`,
        type: 'SERVICE_STATUS_UPDATED',
        actionUrl: `/serviceexchanges/${serviceReq._id.toString()}`,
        payload: { serviceId: serviceReq._id.toString() },
      });

      res.status(201).json({
        url,
        filename: `${base}.${ext}`,
        service_request: serviceReq,
      });
    } catch (err) {
      next(err);
    }
  }
}
