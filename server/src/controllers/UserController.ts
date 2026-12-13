import { NextFunction, Request, Response } from 'express';
import {
  AuditLog,
  AvailabilitySlot,
  LiveSession,
  Notification,
  Rating,
  ServiceRequest,
  SkillListing,
  Transaction,
  User,
} from '../models';
import { CreditEngineService, runInTransaction } from '../services/CreditEngineService';
import { FirebaseService } from '../services/FirebaseService';
import { SchedulingService } from '../services/SchedulingService';
import { NotFoundError, UnauthorizedError } from '../utils/errors';

export class UserController {
  static async getProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const user = await User.findById(userId)
        .select('-failed_login_attempts -lockout_until')
        .lean();
      if (!user || !user.is_active) {
        throw new NotFoundError('User profile not found.');
      }

      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  }

  static async updateProfile(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { username, bio, avatar_url, notification_preferences, consent, fcm_token, remove_fcm_token } =
        req.body as {
          username?: string;
          bio?: string;
          avatar_url?: string;
          notification_preferences?: { push_enabled?: boolean; email_enabled?: boolean };
          consent?: { kvkk_accepted?: boolean; gdpr_accepted?: boolean; marketing_opt_in?: boolean };
          fcm_token?: string;
          remove_fcm_token?: string;
        };

      let previousAvatarUrl: string | undefined;
      if (avatar_url !== undefined) {
        const existing = await User.findById(userId).select('avatar_url').lean();
        previousAvatarUrl = existing?.avatar_url;
      }

      const updates: Record<string, unknown> = {};
      if (username !== undefined) updates.username = username.trim();
      if (bio !== undefined) updates.bio = bio.trim();
      if (avatar_url !== undefined) updates.avatar_url = avatar_url.trim();
      if (notification_preferences !== undefined) {
        if (notification_preferences.push_enabled !== undefined) {
          updates['notification_preferences.push_enabled'] = notification_preferences.push_enabled;
        }
        if (notification_preferences.email_enabled !== undefined) {
          updates['notification_preferences.email_enabled'] = notification_preferences.email_enabled;
        }
      }
      if (consent !== undefined) {
        if (consent.kvkk_accepted !== undefined) updates['consent.kvkk_accepted'] = consent.kvkk_accepted;
        if (consent.gdpr_accepted !== undefined) updates['consent.gdpr_accepted'] = consent.gdpr_accepted;
        if (consent.marketing_opt_in !== undefined) updates['consent.marketing_opt_in'] = consent.marketing_opt_in;
        updates['consent.accepted_at'] = new Date();
      }

      const updateQuery: Record<string, unknown> = {};
      if (Object.keys(updates).length > 0) {
        updateQuery.$set = updates;
      }
      if (fcm_token) {
        updateQuery.$addToSet = { fcm_tokens: fcm_token };
      }
      if (remove_fcm_token) {
        updateQuery.$pull = { fcm_tokens: remove_fcm_token };
      }

      const updated = await User.findByIdAndUpdate(userId, updateQuery, { new: true, runValidators: true })
        .select('-failed_login_attempts -lockout_until')
        .lean();

      if (!updated) throw new NotFoundError('User profile not found.');

      if (
        previousAvatarUrl &&
        avatar_url !== undefined &&
        avatar_url.trim() !== previousAvatarUrl &&
        previousAvatarUrl.includes('firebasestorage.googleapis.com')
      ) {
        void FirebaseService.deleteFileByUrl(previousAvatarUrl);
      }

      res.status(200).json({ user: updated });
    } catch (err) {
      next(err);
    }
  }

  static async getDashboard(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const [user, upcomingSessions, activeServices, unreadNotifications, myListingsCount] =
        await Promise.all([
          User.findById(userId).select('username wallet reputation_score reputation_factor').lean(),
          LiveSession.find({
            $or: [{ teacher_id: userId }, { learner_id: userId }],
            status: 'SCHEDULED',
          })
            .sort({ scheduled_start: 1 })
            .limit(5)
            .populate('skill_id', 'title exchange_type')
            .populate('teacher_id', 'username')
            .populate('learner_id', 'username')
            .lean(),
          ServiceRequest.find({
            $or: [{ provider_id: userId }, { requester_id: userId }],
            status: { $in: ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'DISPUTED'] },
          })
            .sort({ created_at: -1 })
            .limit(5)
            .populate('skill_id', 'title')
            .lean(),
          Notification.countDocuments({ user_id: userId, is_read: false }),
          SkillListing.countDocuments({ user_id: userId, is_active: true }),
        ]);

      if (!user) throw new NotFoundError('User not found.');

      res.status(200).json({
        wallet: user.wallet,
        reputation: {
          score: user.reputation_score,
          factor: user.reputation_factor,
        },
        upcoming_sessions: upcomingSessions,
        active_service_requests: activeServices,
        unread_notifications: unreadNotifications,
        active_listings_count: myListingsCount,
      });
    } catch (err) {
      next(err);
    }
  }

  static async exportUserData(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const [
        user,
        listings,
        liveSessions,
        serviceRequests,
        transactions,
        ratings,
        availabilitySlots,
        notifications,
      ] = await Promise.all([
        User.findById(userId).select('-fcm_tokens -failed_login_attempts -lockout_until').lean(),
        SkillListing.find({ user_id: userId }).lean(),
        LiveSession.find({ $or: [{ teacher_id: userId }, { learner_id: userId }] }).lean(),
        ServiceRequest.find({ $or: [{ provider_id: userId }, { requester_id: userId }] }).lean(),
        Transaction.find({ $or: [{ sender_id: userId }, { receiver_id: userId }] }).lean(),
        Rating.find({ $or: [{ rater_id: userId }, { ratee_id: userId }] }).lean(),
        AvailabilitySlot.find({ user_id: userId }).lean(),
        Notification.find({ user_id: userId }).lean(),
      ]);

      if (!user) throw new NotFoundError('User not found.');

      await AuditLog.create({
        user_id: userId,
        action: 'DATA_EXPORT',
        metadata: { exported_at: new Date().toISOString() },
      });

      res.status(200).json({
        exported_at: new Date().toISOString(),
        standard: 'GDPR Article 20 / KVKK Law No. 6698',
        user,
        listings,
        live_sessions: liveSessions,
        service_requests: serviceRequests,
        transactions,
        ratings,
        availability_slots: availabilitySlots,
        notifications,
      });
    } catch (err) {
      next(err);
    }
  }

  static async deleteAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const authUser = req.user;
      if (!authUser) throw new UnauthorizedError();

      const userId = authUser.userId;

      await runInTransaction(async (session) => {
        const user = await User.findById(userId).session(session);
        if (!user) {
          throw new NotFoundError('User not found.');
        }

        // Cancel open scheduled live sessions & refund escrow
        const openLiveSessions = await LiveSession.find({
          $or: [{ teacher_id: userId }, { learner_id: userId }],
          status: 'SCHEDULED',
        }).session(session);

        for (const live of openLiveSessions) {
          live.status = 'CANCELLED';
          await live.save({ session });
          await CreditEngineService.releaseEscrow({
            referenceExchangeId: live._id,
            session,
          });
          if (live.slot_id) {
            await SchedulingService.releaseSlot(live.slot_id, session);
          }
        }

        // Refund & cancel unstarted service requests
        const requestedServices = await ServiceRequest.find({
          $or: [{ provider_id: userId }, { requester_id: userId }],
          status: 'REQUESTED',
        }).session(session);

        for (const sr of requestedServices) {
          sr.status = 'DISPUTED';
          sr.dispute_reason = 'Account deleted before service started';
          await sr.save({ session });
          await CreditEngineService.releaseEscrow({
            referenceExchangeId: sr._id,
            session,
          });
        }

        // Unlist active skills
        await SkillListing.updateMany(
          { user_id: userId },
          { $set: { is_active: false } },
          { session }
        );

        // Anonymize PII while preserving financial transaction history integrity
        const shortSuffix = userId.slice(-6);
        user.username = `deleted_${shortSuffix}_${Date.now()}`;
        user.email = `deleted_${userId}@anonymized.skillhood.local`;
        user.bio = '';
        user.avatar_url = '';
        user.fcm_tokens = [];
        user.is_active = false;
        await user.save({ session });

        await AuditLog.create(
          [
            {
              user_id: userId,
              action: 'ACCOUNT_ERASURE',
              metadata: { erased_at: new Date().toISOString() },
            },
          ],
          { session }
        );
      });

      await FirebaseService.deleteUser(authUser.firebaseUid);

      res.status(200).json({
        message: 'Account PII anonymized, active skills unlisted, and Firebase Auth account deleted.',
      });
    } catch (err) {
      next(err);
    }
  }

  static async getNotifications(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const notifications = await Notification.find({ user_id: userId })
        .sort({ created_at: -1 })
        .limit(50)
        .lean();

      const unread_count = notifications.filter((n) => !n.is_read).length;

      res.status(200).json({ unread_count, notifications });
    } catch (err) {
      next(err);
    }
  }

  static async markNotificationRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const updated = await Notification.findOneAndUpdate(
        { _id: req.params.notificationId, user_id: userId },
        { $set: { is_read: true } },
        { new: true }
      ).lean();

      if (!updated) throw new NotFoundError('Notification not found.');

      res.status(200).json({ notification: updated });
    } catch (err) {
      next(err);
    }
  }

  static async markAllNotificationsRead(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const result = await Notification.updateMany(
        { user_id: userId, is_read: false },
        { $set: { is_read: true } }
      );

      res.status(200).json({ updated: result.modifiedCount });
    } catch (err) {
      next(err);
    }
  }
}
