import { Types } from 'mongoose';
import {
  AuditLog,
  DisputeOutcome,
  ExchangeType,
  ILiveSession,
  IServiceRequest,
  LiveSession,
  ServiceRequest,
} from '../models';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { CreditEngineService, runInTransaction, splitDisputedAmount } from './CreditEngineService';
import { NotificationService } from './NotificationService';

export const DISPUTE_CONSTANTS = {
  /** After a live session ends, participants have this long to confirm or dispute. */
  LIVE_SETTLE_GRACE_HOURS: 48,
  /** Sessions closed per sweep run, so one run never holds the DB for long. */
  SWEEP_BATCH_SIZE: 100,
} as const;

const HOUR_MS = 60 * 60 * 1000;

export type StaleSessionOutcome = 'PAY_TEACHER' | 'REFUND_LEARNER';

/**
 * What happens to a live session nobody confirmed AND nobody disputed within the grace period.
 * A confirmation from either side is evidence the lesson happened (the learner confirming is
 * explicit consent; the teacher confirming went unchallenged for the whole grace period).
 * No confirmation at all means no evidence, so the learner gets the credits back.
 */
export function decideStaleSessionOutcome(session: {
  is_confirmed_by_teacher: boolean;
  is_confirmed_by_learner: boolean;
}): StaleSessionOutcome {
  return session.is_confirmed_by_teacher || session.is_confirmed_by_learner
    ? 'PAY_TEACHER'
    : 'REFUND_LEARNER';
}

export function liveSessionSettleDeadline(session: {
  scheduled_start: Date | string;
  duration_minutes: number;
}): Date {
  const endMs = new Date(session.scheduled_start).getTime() + session.duration_minutes * 60_000;
  return new Date(endMs + DISPUTE_CONSTANTS.LIVE_SETTLE_GRACE_HOURS * HOUR_MS);
}

function liveParties(s: ILiveSession) {
  return { providerId: s.teacher_id, requesterId: s.learner_id };
}

function serviceParties(s: IServiceRequest) {
  return { providerId: s.provider_id, requesterId: s.requester_id };
}

export class DisputeService {
  /**
   * A participant reports a live session that started but didn't go as agreed
   * (no-show, cut short, partner ghosted after the lesson). Freezes the escrow.
   */
  static async raiseLiveDispute(params: { exchangeId: string; userId: string; reason: string }) {
    const { exchangeId, userId } = params;
    const reason = params.reason.trim();

    const disputed = await runInTransaction(async (dbSession) => {
      const liveSession = await LiveSession.findById(exchangeId).session(dbSession);
      if (!liveSession) throw new NotFoundError('Live session not found.');

      if (liveSession.status === 'DISPUTED') {
        throw new ConflictError('This live session is already disputed.');
      }
      if (liveSession.status !== 'SCHEDULED') {
        throw new ConflictError(`Cannot dispute a session in ${liveSession.status} status.`);
      }
      if (new Date(liveSession.scheduled_start).getTime() > Date.now()) {
        throw new ConflictError('This session has not started yet. Cancel it instead to get a full refund.');
      }

      const frozenTx = await CreditEngineService.freezeEscrowForDispute({
        referenceExchangeId: liveSession._id,
        session: dbSession,
      });
      if (!frozenTx) {
        throw new ConflictError('Credits have already been settled or refunded; cannot freeze escrow.');
      }

      const updated = await LiveSession.findOneAndUpdate(
        { _id: liveSession._id, status: 'SCHEDULED' },
        {
          $set: {
            status: 'DISPUTED',
            dispute_reason: reason,
            disputed_by: new Types.ObjectId(userId),
            disputed_at: new Date(),
          },
        },
        { new: true, session: dbSession }
      );
      if (!updated) throw new ConflictError('Session status changed concurrently. Please refresh.');

      await AuditLog.create(
        [{ user_id: userId, action: 'DISPUTE_RAISED', metadata: { live_session_id: exchangeId, reason } }],
        { session: dbSession }
      );

      return updated;
    });

    const counterpartyId =
      disputed.teacher_id.toString() === userId ? disputed.learner_id : disputed.teacher_id;
    await NotificationService.notifyUser({
      userId: counterpartyId,
      title: 'Live Session Disputed',
      message: 'Your exchange partner reported a problem with this session. Credits are frozen until a moderator reviews it.',
      type: 'LIVE_DISPUTED',
      actionUrl: `/liveexchanges/${exchangeId}`,
      payload: { exchangeId },
    });

    return disputed;
  }

  /** Moderator queue: every frozen exchange, oldest dispute first. */
  static async listOpenDisputes(params: { type?: ExchangeType; page: number; limit: number }) {
    const { type, page, limit } = params;
    const window = page * limit; // enough rows from each collection to cover the requested page
    const participant = 'username avatar_url reputation_score';

    const [liveCount, serviceCount, live, services] = await Promise.all([
      type === 'SERVICE' ? 0 : LiveSession.countDocuments({ status: 'DISPUTED' }),
      type === 'LIVE' ? 0 : ServiceRequest.countDocuments({ status: 'DISPUTED' }),
      type === 'SERVICE'
        ? []
        : LiveSession.find({ status: 'DISPUTED' })
            .sort({ disputed_at: 1, updated_at: 1 })
            .limit(window)
            .populate('skill_id', 'title exchange_type tier_level')
            .populate('teacher_id', participant)
            .populate('learner_id', participant)
            .lean(),
      type === 'LIVE'
        ? []
        : ServiceRequest.find({ status: 'DISPUTED' })
            .sort({ disputed_at: 1, updated_at: 1 })
            .limit(window)
            .populate('skill_id', 'title exchange_type tier_level')
            .populate('provider_id', participant)
            .populate('requester_id', participant)
            .lean(),
    ]);

    const rows = [
      ...live.map((s) => ({
        exchange_type: 'LIVE' as const,
        exchange_id: s._id,
        skill: s.skill_id,
        provider: s.teacher_id,
        requester: s.learner_id,
        agreed_credits: s.agreed_credits,
        dispute_reason: s.dispute_reason ?? '',
        disputed_by: s.disputed_by ?? null,
        disputed_at: s.disputed_at ?? s.updated_at,
        context: {
          scheduled_start: s.scheduled_start,
          duration_minutes: s.duration_minutes,
          is_confirmed_by_teacher: s.is_confirmed_by_teacher,
          is_confirmed_by_learner: s.is_confirmed_by_learner,
          meeting_url: s.meeting_url,
        },
      })),
      ...services.map((s) => ({
        exchange_type: 'SERVICE' as const,
        exchange_id: s._id,
        skill: s.skill_id,
        provider: s.provider_id,
        requester: s.requester_id,
        agreed_credits: s.agreed_credits,
        dispute_reason: s.dispute_reason ?? '',
        disputed_by: s.disputed_by ?? null,
        disputed_at: s.disputed_at ?? s.updated_at,
        context: {
          description: s.description,
          deadline: s.deadline ?? null,
          deliverable_notes: s.deliverable_notes,
          deliverable_urls: s.deliverable_urls,
        },
      })),
    ].sort((a, b) => new Date(a.disputed_at).getTime() - new Date(b.disputed_at).getTime());

    return {
      total: liveCount + serviceCount,
      page,
      limit,
      disputes: rows.slice((page - 1) * limit, page * limit),
    };
  }

  /**
   * Moderator decision on a frozen exchange. Credits move, the exchange becomes RESOLVED and an
   * audit entry is written in ONE transaction: either all of it happens or none of it does.
   */
  static async resolveDispute(params: {
    exchangeType: ExchangeType;
    exchangeId: string;
    moderatorId: string;
    outcome: DisputeOutcome;
    providerPercent?: number;
    note: string;
  }) {
    const { exchangeType, exchangeId, moderatorId, outcome, providerPercent } = params;
    const note = params.note.trim();

    const result = await runInTransaction(async (dbSession) => {
      const exchange =
        exchangeType === 'LIVE'
          ? await LiveSession.findById(exchangeId).session(dbSession)
          : await ServiceRequest.findById(exchangeId).session(dbSession);
      if (!exchange) throw new NotFoundError(`${exchangeType === 'LIVE' ? 'Live session' : 'Service request'} not found.`);

      if (exchange.status !== 'DISPUTED') {
        throw new ConflictError(`Only DISPUTED exchanges can be resolved (this one is ${exchange.status}).`);
      }

      const { providerId, requesterId } =
        exchangeType === 'LIVE'
          ? liveParties(exchange as ILiveSession)
          : serviceParties(exchange as IServiceRequest);
      if (providerId.toString() === moderatorId || requesterId.toString() === moderatorId) {
        throw new ForbiddenError('You cannot resolve a dispute you are part of.');
      }

      const split = splitDisputedAmount(exchange.agreed_credits, outcome, providerPercent);
      const tx = await CreditEngineService.settleDisputedEscrow({
        referenceExchangeId: exchange._id,
        providerAmount: split.provider_credits,
        session: dbSession,
      });

      // The ledger is the source of truth for what actually moved.
      const resolution = {
        outcome,
        provider_credits: tx.provider_amount ?? split.provider_credits,
        requester_credits: tx.refunded_amount ?? split.requester_credits,
        note,
        resolved_by: new Types.ObjectId(moderatorId),
        resolved_at: new Date(),
      };

      const Model = exchangeType === 'LIVE' ? LiveSession : ServiceRequest;
      const updated = await (Model as typeof LiveSession).findOneAndUpdate(
        { _id: exchange._id, status: 'DISPUTED' },
        { $set: { status: 'RESOLVED', resolution } },
        { new: true, session: dbSession }
      );
      if (!updated) throw new ConflictError('This dispute was already resolved.');

      await AuditLog.create(
        [
          {
            user_id: moderatorId,
            action: 'DISPUTE_RESOLVED',
            metadata: {
              exchange_type: exchangeType,
              exchange_id: exchangeId,
              outcome,
              provider_percent: providerPercent ?? null,
              provider_credits: resolution.provider_credits,
              requester_credits: resolution.requester_credits,
              transaction_id: tx._id.toString(),
              note,
            },
          },
        ],
        { session: dbSession }
      );

      return { exchange: updated, resolution, transaction: tx, providerId, requesterId };
    });

    const base = exchangeType === 'LIVE' ? '/liveexchanges' : '/serviceexchanges';
    const payloadKey = exchangeType === 'LIVE' ? 'exchangeId' : 'serviceId';
    const { resolution } = result;
    await Promise.all([
      NotificationService.notifyUser({
        userId: result.providerId,
        title: 'Dispute Resolved',
        message:
          resolution.provider_credits > 0
            ? `A moderator resolved the dispute. ${resolution.provider_credits} credits were added to your wallet.`
            : 'A moderator resolved the dispute in favour of the other participant.',
        type: 'DISPUTE_RESOLVED',
        actionUrl: `${base}/${exchangeId}`,
        payload: { [payloadKey]: exchangeId, outcome },
      }),
      NotificationService.notifyUser({
        userId: result.requesterId,
        title: 'Dispute Resolved',
        message:
          resolution.requester_credits > 0
            ? `A moderator resolved the dispute. ${resolution.requester_credits} credits were refunded to your wallet.`
            : 'A moderator resolved the dispute in favour of the other participant.',
        type: 'DISPUTE_RESOLVED',
        actionUrl: `${base}/${exchangeId}`,
        payload: { [payloadKey]: exchangeId, outcome },
      }),
    ]);

    return result;
  }

  /**
   * Closes live sessions that ended more than LIVE_SETTLE_GRACE_HOURS ago and are still SCHEDULED
   * (nobody finished confirming, nobody disputed). This is what guarantees escrow can't stay
   * locked forever. Each session settles in its own transaction, so one bad record can't block the rest.
   */
  static async autoSettleStaleLiveSessions(now = new Date()) {
    const graceMs = DISPUTE_CONSTANTS.LIVE_SETTLE_GRACE_HOURS * HOUR_MS;
    // Coarse DB filter (start + grace already past); exact end-time check below.
    const candidates = await LiveSession.find({
      status: 'SCHEDULED',
      scheduled_start: { $lte: new Date(now.getTime() - graceMs) },
    })
      .sort({ scheduled_start: 1 })
      .limit(DISPUTE_CONSTANTS.SWEEP_BATCH_SIZE)
      .select('_id scheduled_start duration_minutes')
      .lean();

    const summary = { paid_teacher: 0, refunded_learner: 0, skipped: 0 };

    for (const candidate of candidates) {
      if (liveSessionSettleDeadline(candidate).getTime() > now.getTime()) continue;

      try {
        const settled = await runInTransaction(async (dbSession) => {
          const liveSession = await LiveSession.findOne({ _id: candidate._id, status: 'SCHEDULED' }).session(dbSession);
          if (!liveSession) return null; // confirmed, disputed or settled since we listed it

          const outcome = decideStaleSessionOutcome(liveSession);
          if (outcome === 'PAY_TEACHER') {
            liveSession.status = 'COMPLETED';
            await CreditEngineService.executeTransfer({ referenceExchangeId: liveSession._id, session: dbSession });
          } else {
            liveSession.status = 'CANCELLED';
            await CreditEngineService.releaseEscrow({ referenceExchangeId: liveSession._id, session: dbSession });
          }
          liveSession.auto_settled_at = now;
          await liveSession.save({ session: dbSession });

          await AuditLog.create(
            [
              {
                user_id: liveSession.learner_id,
                action: 'LIVE_AUTO_SETTLED',
                metadata: {
                  live_session_id: liveSession._id.toString(),
                  outcome,
                  credits: liveSession.agreed_credits,
                  confirmed_by_teacher: liveSession.is_confirmed_by_teacher,
                  confirmed_by_learner: liveSession.is_confirmed_by_learner,
                },
              },
            ],
            { session: dbSession }
          );

          return { liveSession, outcome };
        });

        if (!settled) {
          summary.skipped += 1;
          continue;
        }

        const { liveSession, outcome } = settled;
        const id = liveSession._id.toString();
        if (outcome === 'PAY_TEACHER') {
          summary.paid_teacher += 1;
          await Promise.all([
            NotificationService.notifyUser({
              userId: liveSession.teacher_id,
              title: 'Session Auto-Completed',
              message: `No dispute was raised within ${DISPUTE_CONSTANTS.LIVE_SETTLE_GRACE_HOURS}h, so ${liveSession.agreed_credits} credits were released to you.`,
              type: 'CREDIT_SETTLED',
              actionUrl: `/liveexchanges/${id}`,
              payload: { exchangeId: id },
            }),
            NotificationService.notifyUser({
              userId: liveSession.learner_id,
              title: 'Session Auto-Completed',
              message: `No dispute was raised within ${DISPUTE_CONSTANTS.LIVE_SETTLE_GRACE_HOURS}h, so the session was marked completed and credits were released.`,
              type: 'EXCHANGE_COMPLETED',
              actionUrl: `/liveexchanges/${id}`,
              payload: { exchangeId: id },
            }),
          ]);
        } else {
          summary.refunded_learner += 1;
          await Promise.all([
            NotificationService.notifyUser({
              userId: liveSession.learner_id,
              title: 'Session Closed & Refunded',
              message: `Nobody confirmed this session, so your ${liveSession.agreed_credits} credits were refunded.`,
              type: 'LIVE_CANCELLED',
              actionUrl: `/liveexchanges/${id}`,
              payload: { exchangeId: id },
            }),
            NotificationService.notifyUser({
              userId: liveSession.teacher_id,
              title: 'Session Closed Without Confirmation',
              message: 'Nobody confirmed this session in time, so the escrowed credits went back to the learner.',
              type: 'LIVE_CANCELLED',
              actionUrl: `/liveexchanges/${id}`,
              payload: { exchangeId: id },
            }),
          ]);
        }
      } catch (err) {
        summary.skipped += 1;
        console.error(`Auto-settle failed for live session ${candidate._id.toString()}:`, err);
      }
    }

    return summary;
  }
}
