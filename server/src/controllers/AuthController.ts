import { NextFunction, Request, Response } from 'express';
import { AuditLog, User } from '../models';
import { FirebaseService } from '../services/FirebaseService';
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export class AuthController {
  static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const claims = req.firebaseClaims;
      if (!claims) {
        throw new UnauthorizedError('Missing verified Firebase claims.');
      }

      const { username, email, bio = '', fcm_token, consent } = req.body as {
        username: string;
        email: string;
        bio?: string;
        fcm_token?: string;
        consent?: { kvkk_accepted?: boolean; gdpr_accepted?: boolean; marketing_opt_in?: boolean };
      };

      const normalizedEmail = (email || claims.email || '').trim().toLowerCase();

      const existing = await User.findOne({
        $or: [
          { firebase_uid: claims.uid },
          { email: normalizedEmail },
          { username: username.trim() },
        ],
      }).lean();

      if (existing) {
        throw new ConflictError('An account with this email, username, or Firebase UID already exists.');
      }

      const user = await User.create({
        firebase_uid: claims.uid,
        username: username.trim(),
        email: normalizedEmail,
        bio: bio.trim(),
        wallet: {
          available_balance: 100.0,
          escrow_balance: 0.0,
          lifetime_earned: 0.0,
        },
        reputation_score: 4.0,
        reputation_factor: 1.33,
        fcm_tokens: fcm_token ? [fcm_token] : [],
        consent: {
          kvkk_accepted: consent?.kvkk_accepted ?? true,
          gdpr_accepted: consent?.gdpr_accepted ?? true,
          marketing_opt_in: consent?.marketing_opt_in ?? false,
          accepted_at: new Date(),
        },
        last_login_at: new Date(),
      });

      res.status(201).json({
        user: {
          _id: user._id,
          firebase_uid: user.firebase_uid,
          username: user.username,
          email: user.email,
          bio: user.bio,
          avatar_url: user.avatar_url,
          wallet: user.wallet,
          reputation_score: user.reputation_score,
          reputation_factor: user.reputation_factor,
          notification_preferences: user.notification_preferences,
          is_active: user.is_active,
          last_login_at: user.last_login_at,
          created_at: user.created_at,
        },
        firebase_claims: claims,
      });
    } catch (err) {
      next(err);
    }
  }

  static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authUser = req.user;
      if (!authUser) {
        throw new UnauthorizedError();
      }

      const user = await User.findById(authUser.userId);
      if (!user || !user.is_active) {
        throw new NotFoundError('User account not found or deactivated.');
      }

      if (user.lockout_until && user.lockout_until > new Date()) {
        throw new ForbiddenError('Account is temporarily locked due to repeated failed login attempts.');
      }

      const { fcm_token } = (req.body || {}) as { fcm_token?: string };

      user.last_login_at = new Date();
      user.failed_login_attempts = 0;
      user.lockout_until = null;
      if (fcm_token && !user.fcm_tokens.includes(fcm_token)) {
        user.fcm_tokens.push(fcm_token);
      }
      await user.save();

      res.status(200).json({
        user: {
          _id: user._id,
          firebase_uid: user.firebase_uid,
          username: user.username,
          email: user.email,
          bio: user.bio,
          avatar_url: user.avatar_url,
          wallet: user.wallet,
          reputation_score: user.reputation_score,
          reputation_factor: user.reputation_factor,
          notification_preferences: user.notification_preferences,
          last_login_at: user.last_login_at,
        },
        session: {
          authenticated: true,
          firebase_uid: authUser.firebaseUid,
        },
      });
    } catch (err) {
      next(err);
    }
  }

  static async recordFailedLoginAttempt(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { email } = req.body as { email: string };
      const user = await User.findOne({ email: email.trim().toLowerCase() });
      if (!user) {
        res.status(200).json({ locked: false, attempts_remaining: MAX_FAILED_ATTEMPTS });
        return;
      }

      if (user.lockout_until && user.lockout_until > new Date()) {
        res.status(423).json({
          error: {
            code: 'ACCOUNT_LOCKED',
            message: 'Account temporarily locked due to repeated failed login attempts.',
          },
          lockout_until: user.lockout_until,
        });
        return;
      }

      user.failed_login_attempts += 1;
      if (user.failed_login_attempts >= MAX_FAILED_ATTEMPTS) {
        user.lockout_until = new Date(Date.now() + LOCKOUT_MINUTES * 60_000);
        await user.save();
        await AuditLog.create({
          user_id: user._id,
          action: 'AUTH_LOCKOUT',
          metadata: { attempts: user.failed_login_attempts, lockout_until: user.lockout_until },
        });
        res.status(423).json({
          error: {
            code: 'ACCOUNT_LOCKED',
            message: 'Account temporarily locked due to repeated failed login attempts.',
          },
          lockout_until: user.lockout_until,
        });
        return;
      }

      await user.save();
      res.status(200).json({
        locked: false,
        attempts_remaining: MAX_FAILED_ATTEMPTS - user.failed_login_attempts,
      });
    } catch (err) {
      next(err);
    }
  }

  static async refreshToken(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authUser = req.user;
      if (!authUser) {
        throw new UnauthorizedError();
      }
      const user = await User.findById(authUser.userId)
        .select('-fcm_tokens -failed_login_attempts -lockout_until')
        .lean();

      if (!user || !user.is_active) {
        throw new UnauthorizedError('User account inactive.');
      }

      res.status(200).json({
        session: {
          valid: true,
          firebase_uid: authUser.firebaseUid,
          refreshed_at: new Date().toISOString(),
        },
        user,
      });
    } catch (err) {
      next(err);
    }
  }

  static async logout(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authUser = req.user;
      if (!authUser) {
        throw new UnauthorizedError();
      }

      const { fcm_token } = (req.body || {}) as { fcm_token?: string };

      await FirebaseService.revokeRefreshTokens(authUser.firebaseUid);

      if (fcm_token) {
        await User.findByIdAndUpdate(authUser.userId, {
          $pull: { fcm_tokens: fcm_token },
        });
      } else {
        await User.findByIdAndUpdate(authUser.userId, {
          $set: { fcm_tokens: [] },
        });
      }

      res.status(200).json({ message: 'Logged out and tokens revoked.' });
    } catch (err) {
      next(err);
    }
  }
}
