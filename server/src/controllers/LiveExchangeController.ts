import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import { ILiveSession, LiveSession, SkillListing } from '../models';
import { CreditEngineService, runInTransaction } from '../services/CreditEngineService';
import { DisputeService } from '../services/DisputeService';
import { NotificationService } from '../services/NotificationService';
import { SchedulingService } from '../services/SchedulingService';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../utils/errors';
import { MEETING_URL_HELP, normalizeMeetingUrl } from '../utils/meetingUrl';

export class LiveExchangeController {
  static async bookSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const learnerId = req.user?.userId;
      if (!learnerId) throw new UnauthorizedError();

      const {
        skill_id,
        provider_id,
        slot_id,
        scheduled_start,
        duration_minutes = 60,
        idempotency_key,
      } = req.body as {
        skill_id: string;
        provider_id?: string;
        slot_id?: string;
        scheduled_start: string;
        duration_minutes?: number;
        idempotency_key?: string;
      };

      // Retry of a request that already succeeded -> return the original booking, don't book twice.
      const replayId = await CreditEngineService.findReplay(idempotency_key, learnerId);
      if (replayId) {
        const original = await LiveSession.findById(replayId).lean();
        if (original) {
          res.status(200).json({ live_session: original, valuation: original.factor_breakdown, replayed: true });
          return;
        }
      }

      const listing = await SkillListing.findById(skill_id).lean();
      if (!listing || !listing.is_active || listing.exchange_type !== 'LIVE') {
        throw new NotFoundError('Active LIVE skill listing not found.');
      }

      const teacherId = provider_id || listing.user_id.toString();
      if (listing.user_id.toString() !== teacherId) {
        throw new BadRequestError('Provider does not own the selected skill listing.');
      }
      if (teacherId === learnerId) {
        throw new BadRequestError('You cannot book your own skill listing.');
      }

      const startDate = new Date(scheduled_start);
      const endDate = new Date(startDate.getTime() + duration_minutes * 60_000);
      if (startDate.getTime() <= Date.now()) {
        throw new BadRequestError('A session must be booked for a future time.');
      }

      const breakdown = await CreditEngineService.calculateCreditValue(
        skill_id,
        teacherId,
        duration_minutes
      );

      const createdSession = await runInTransaction(async (dbSession) => {
        // Prevent double-booking for BOTH teacher and learner
        const learnerFree = await SchedulingService.verifyParticipantAvailability(
          learnerId,
          startDate,
          endDate,
          dbSession
        );
        if (!learnerFree) {
          throw new ConflictError('You already have another live session scheduled during this time.');
        }

        const available = await SchedulingService.verifyAvailability(
          teacherId,
          startDate,
          endDate,
          slot_id,
          dbSession
        );

        if (!available) {
          throw new ConflictError('Provider is not available at the selected time.');
        }

        // Always lock a concrete slot atomically — even when slot_id was omitted — to prevent races
        let resolvedSlotId: string | undefined = slot_id;
        if (!resolvedSlotId) {
          const covering = await SchedulingService.findCoveringSlot(
            teacherId,
            startDate,
            endDate,
            dbSession
          );
          if (!covering) {
            throw new ConflictError('Provider is not available at the selected time.');
          }
          resolvedSlotId = covering._id.toString();
        }

        await SchedulingService.lockSlot(resolvedSlotId, dbSession, startDate, endDate);

        const sessionId = new Types.ObjectId();
        const [liveSession] = await LiveSession.create(
          [
            {
              _id: sessionId,
              skill_id,
              slot_id: resolvedSlotId,
              teacher_id: teacherId,
              learner_id: learnerId,
              scheduled_start: startDate,
              duration_minutes,
              agreed_credits: breakdown.total_credits,
              factor_breakdown: breakdown,
              is_confirmed_by_teacher: false,
              is_confirmed_by_learner: false,
              status: 'SCHEDULED',
              meeting_url: '', // the teacher adds a real Google Meet / Zoom link later
            },
          ],
          { session: dbSession }
        );

        await CreditEngineService.escrowCredits({
          senderId: learnerId,
          receiverId: teacherId,
          exchangeType: 'LIVE',
          referenceExchangeId: liveSession._id,
          breakdown,
          idempotencyKey: idempotency_key || `escrow_live_${liveSession._id.toString()}`,
          session: dbSession,
        });

        return liveSession;
      });

      await NotificationService.notifyUser({
        userId: teacherId,
        title: 'New Live Session Booked',
        message: `A learner booked "${listing.title}" for ${breakdown.total_credits} credits.`,
        type: 'LIVE_BOOKED',
        actionUrl: `/liveexchanges/${createdSession._id.toString()}`,
        payload: { exchangeId: createdSession._id.toString() },
      });

      res.status(201).json({
        live_session: createdSession,
        valuation: breakdown,
      });
    } catch (err) {
      next(err);
    }
  }

  /** GET /liveexchanges -> every live session the caller teaches or attends, any status. */
  static async listMySessions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();
      const sessions = await LiveSession.find({
        $or: [{ teacher_id: userId }, { learner_id: userId }],
      })
        .sort({ scheduled_start: -1 })
        .limit(200)
        .populate('skill_id', 'title exchange_type tier_level')
        .populate('teacher_id', 'username avatar_url reputation_score')
        .populate('learner_id', 'username avatar_url reputation_score')
        .lean();
      res.status(200).json({ live_sessions: sessions });
    } catch (err) {
      next(err);
    }
  }

  static async getSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const liveSession = res.locals.exchange as ILiveSession;
      await liveSession.populate([
        { path: 'skill_id', select: 'title description exchange_type tier_level' },
        { path: 'teacher_id', select: 'username avatar_url reputation_score' },
        { path: 'learner_id', select: 'username avatar_url reputation_score' },
      ]);
      res.status(200).json({ live_session: liveSession });
    } catch (err) {
      next(err);
    }
  }

  /** PUT /liveexchanges/:exchangeId/meeting-url -> the teacher sets (or replaces) the Meet/Zoom link. */
  static async setMeetingUrl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const liveSession = res.locals.exchange as ILiveSession;
      if (liveSession.teacher_id.toString() !== userId) {
        throw new ForbiddenError('Only the teacher can set the meeting link.');
      }
      if (liveSession.status !== 'SCHEDULED') {
        throw new ConflictError(`Cannot change the link of a ${liveSession.status} session.`);
      }

      const cleaned = normalizeMeetingUrl((req.body as { meeting_url: string }).meeting_url);
      if (!cleaned) throw new BadRequestError(MEETING_URL_HELP);

      const hadLink = Boolean(liveSession.meeting_url);
      if (cleaned !== liveSession.meeting_url) {
        liveSession.meeting_url = cleaned;
        await liveSession.save();

        await NotificationService.notifyUser({
          userId: liveSession.learner_id,
          title: hadLink ? 'Meeting Link Updated' : 'Meeting Link Added',
          message: hadLink
            ? 'Your teacher changed the link for your live session. Open it from My Exchanges.'
            : 'Your teacher added the meeting link. Open it from My Exchanges to join.',
          type: 'LIVE_LINK_SET',
          actionUrl: `/liveexchanges/${liveSession._id.toString()}`,
          payload: { exchangeId: liveSession._id.toString() },
        });
      }

      res.status(200).json({ live_session: liveSession });
    } catch (err) {
      next(err);
    }
  }

  static async confirmSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const exchangeId = req.params.exchangeId;

      const result = await runInTransaction(async (dbSession) => {
        const liveSession = await LiveSession.findById(exchangeId).session(dbSession);
        if (!liveSession) {
          throw new NotFoundError('Live session not found.');
        }

        if (liveSession.status !== 'SCHEDULED') {
          throw new ConflictError(`Cannot confirm a session in ${liveSession.status} status.`);
        }
        // Completion can only be confirmed once the session has actually started;
        // otherwise credits could be released for a lesson that never happened.
        if (new Date(liveSession.scheduled_start).getTime() > Date.now()) {
          throw new ConflictError('You can confirm completion once the session has started.');
        }

        const isTeacher = liveSession.teacher_id.toString() === userId;
        const isLearner = liveSession.learner_id.toString() === userId;

        if (isTeacher) {
          if (liveSession.is_confirmed_by_teacher) {
            throw new ConflictError('Teacher has already confirmed completion.');
          }
          liveSession.is_confirmed_by_teacher = true;
        } else if (isLearner) {
          if (liveSession.is_confirmed_by_learner) {
            throw new ConflictError('Learner has already confirmed completion.');
          }
          liveSession.is_confirmed_by_learner = true;
        }

        let transaction = null;
        const bothConfirmed =
          liveSession.is_confirmed_by_teacher && liveSession.is_confirmed_by_learner;

        if (bothConfirmed) {
          liveSession.status = 'COMPLETED';
          await liveSession.save({ session: dbSession });
          transaction = await CreditEngineService.executeTransfer({
            referenceExchangeId: liveSession._id,
            session: dbSession,
          });
        } else {
          await liveSession.save({ session: dbSession });
        }

        return { liveSession, bothConfirmed, transaction, isTeacher };
      });

      if (result.bothConfirmed) {
        await Promise.all([
          NotificationService.notifyUser({
            userId: result.liveSession.teacher_id,
            title: 'Session Completed & Credits Settled',
            message: `${result.liveSession.agreed_credits} credits have been transferred to your wallet.`,
            type: 'CREDIT_SETTLED',
            actionUrl: `/liveexchanges/${exchangeId}`,
            payload: { exchangeId },
          }),
          NotificationService.notifyUser({
            userId: result.liveSession.learner_id,
            title: 'Session Completed',
            message: 'Both parties confirmed completion. Please leave a rating!',
            type: 'EXCHANGE_COMPLETED',
            actionUrl: `/liveexchanges/${exchangeId}`,
            payload: { exchangeId },
          }),
        ]);
      } else {
        const counterpartyId = result.isTeacher
          ? result.liveSession.learner_id
          : result.liveSession.teacher_id;
        await NotificationService.notifyUser({
          userId: counterpartyId,
          title: 'Completion Confirmation Requested',
          message: 'Your exchange partner confirmed completion. Please confirm to release credits.',
          type: 'CONFIRMATION_PENDING',
          actionUrl: `/liveexchanges/${exchangeId}`,
          payload: { exchangeId },
        });
      }

      res.status(200).json({
        live_session: result.liveSession,
        settled: result.bothConfirmed,
        transaction: result.transaction,
      });
    } catch (err) {
      next(err);
    }
  }

  static async cancelSession(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const exchangeId = req.params.exchangeId;

      const cancelled = await runInTransaction(async (dbSession) => {
        const existing = await LiveSession.findById(exchangeId).session(dbSession);
        if (!existing) {
          throw new NotFoundError('Live session not found.');
        }

        if (existing.status !== 'SCHEDULED') {
          throw new ConflictError(`Cannot cancel a session in ${existing.status} status.`);
        }
        // After the start time the lesson may already have been given; a refund then would
        // let a learner attend for free. Problems after the start go through POST /:id/dispute.
        if (new Date(existing.scheduled_start).getTime() <= Date.now()) {
          throw new ConflictError('A session can only be cancelled before it starts.');
        }

        const liveSession = await LiveSession.findOneAndUpdate(
          { _id: exchangeId, status: 'SCHEDULED' },
          { $set: { status: 'CANCELLED' } },
          { new: true, session: dbSession }
        );
        if (!liveSession) {
          throw new ConflictError('Session status changed concurrently.');
        }

        await CreditEngineService.releaseEscrow({
          referenceExchangeId: liveSession._id,
          session: dbSession,
        });

        if (liveSession.slot_id) {
          await SchedulingService.releaseSlot(liveSession.slot_id, dbSession);
        }

        return liveSession;
      });

      await Promise.all([
        NotificationService.notifyUser({
          userId: cancelled.teacher_id,
          title: 'Live Session Cancelled',
          message: 'A scheduled live session has been cancelled.',
          type: 'LIVE_CANCELLED',
          actionUrl: `/liveexchanges/${exchangeId}`,
          payload: { exchangeId },
        }),
        NotificationService.notifyUser({
          userId: cancelled.learner_id,
          title: 'Live Session Cancelled',
          message: `Session cancelled. ${cancelled.agreed_credits} escrowed credits have been refunded.`,
          type: 'LIVE_CANCELLED',
          actionUrl: `/liveexchanges/${exchangeId}`,
          payload: { exchangeId },
        }),
      ]);

      res.status(200).json({ live_session: cancelled });
    } catch (err) {
      next(err);
    }
  }

  /** POST /liveexchanges/:exchangeId/dispute -> no-show / ghosting after the start; freezes escrow. */
  static async raiseDispute(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();
      const disputed = await DisputeService.raiseLiveDispute({
        exchangeId: String(req.params.exchangeId),
        userId,
        reason: (req.body as { reason: string }).reason,
      });
      res.status(200).json({ live_session: disputed });
    } catch (err) {
      next(err);
    }
  }
}
