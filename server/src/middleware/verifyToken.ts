import { NextFunction, Request, Response } from 'express';
import { User, UserRole } from '../models';
import { FirebaseService } from '../services/FirebaseService';
import { UnauthorizedError } from '../utils/errors';

export interface AuthenticatedUser {
  userId: string;
  firebaseUid: string;
  email: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      firebaseClaims?: { uid: string; email?: string; name?: string };
    }
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or malformed Authorization Bearer token.');
  }
  const token = header.slice(7).trim();
  if (!token) {
    throw new UnauthorizedError('Empty Authorization Bearer token.');
  }
  return token;
}

export async function verifyFirebaseTokenOnly(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    const decoded = await FirebaseService.verifyIdToken(token, true);
    req.firebaseClaims = decoded;
    next();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      next(err);
      return;
    }
    next(new UnauthorizedError('Invalid, expired, or revoked Firebase ID token.'));
  }
}

export async function verifyToken(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    const decoded = await FirebaseService.verifyIdToken(token, true);
    const user = await User.findOne({ firebase_uid: decoded.uid }).lean();

    if (!user || !user.is_active) {
      throw new UnauthorizedError('User account not found or deactivated.');
    }

    req.firebaseClaims = decoded;
    req.user = {
      userId: user._id.toString(),
      firebaseUid: user.firebase_uid,
      email: user.email,
      role: user.role,
    };
    next();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      next(err);
      return;
    }
    next(new UnauthorizedError('Invalid, expired, or revoked Firebase ID token.'));
  }
}
