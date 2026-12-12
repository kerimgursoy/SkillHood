import { Types } from 'mongoose';
import { ExchangeType, LiveSession, Rating, ServiceRequest, Transaction, User } from '../models';
import { ConflictError, ForbiddenError, NotFoundError, BadRequestError } from '../utils/errors';
import { clamp, round2 } from '../utils/math';
import { CREDIT_CONSTANTS } from './CreditEngineService';

export const REPUTATION_CONSTANTS = {
  DECAY_LAMBDA: 0.015,
  DEFAULT_SCORE: 4.0,
} as const;

export function computeAgingWeight(createdAt: Date | string, now = new Date()): number {
  const createdMs = new Date(createdAt).getTime();
  const diffMs = Math.max(0, now.getTime() - createdMs);
  const daysElapsed = diffMs / (1000 * 60 * 60 * 24);
  return Math.exp(-REPUTATION_CONSTANTS.DECAY_LAMBDA * daysElapsed);
}

export function calculateAgedScoreFromRatings(
  ratings: Array<{ score: number; created_at: Date | string }>,
  now = new Date()
): number {
  if (ratings.length === 0) {
    return REPUTATION_CONSTANTS.DEFAULT_SCORE;
  }

  let weightedSum = 0;
  let totalWeight = 0;

  for (const r of ratings) {
    const w = computeAgingWeight(r.created_at, now);
    weightedSum += r.score * w;
    totalWeight += w;
  }

  return totalWeight === 0 ? REPUTATION_CONSTANTS.DEFAULT_SCORE : round2(weightedSum / totalWeight);
}

export function computeReputationFactor(agedScore: number): number {
  const normalized = (agedScore - 1) / 4;
  const raw =
    CREDIT_CONSTANTS.REP_FLOOR +
    normalized * (CREDIT_CONSTANTS.REP_CEILING - CREDIT_CONSTANTS.REP_FLOOR);
  return round2(clamp(raw, CREDIT_CONSTANTS.REP_FLOOR, CREDIT_CONSTANTS.REP_CEILING));
}

export class ReputationEngineService {
  static async recalculateAgedUserScore(userId: string | Types.ObjectId, now = new Date()): Promise<{
    reputation_score: number;
    reputation_factor: number;
  }> {
    const ratings = await Rating.find({ ratee_id: userId }).select('score created_at').lean();
    const reputation_score = calculateAgedScoreFromRatings(ratings, now);
    const reputation_factor = computeReputationFactor(reputation_score);

    await User.findByIdAndUpdate(userId, {
      $set: { reputation_score, reputation_factor },
    });

    return { reputation_score, reputation_factor };
  }

  static async recordFeedback(params: {
    raterId: string;
    exchangeId: string;
    exchangeType?: ExchangeType;
    score: number;
    tags?: string[];
    feedback?: string;
  }) {
    const { raterId, exchangeId, score, tags = [], feedback = '' } = params;

    if (score < 1 || score > 5 || !Number.isInteger(score)) {
      throw new BadRequestError('Rating score must be an integer between 1 and 5.');
    }

    // Resolve exchange (try live session first if type omitted or LIVE, then service request)
    let resolvedType: ExchangeType | null = null;
    let rateeId: string | null = null;

    const liveSession =
      !params.exchangeType || params.exchangeType === 'LIVE'
        ? await LiveSession.findById(exchangeId)
        : null;

    if (liveSession) {
      if (liveSession.status !== 'COMPLETED') {
        throw new BadRequestError('Exchange must be completed before submitting a rating.');
      }
      const teacherId = liveSession.teacher_id.toString();
      const learnerId = liveSession.learner_id.toString();
      if (raterId !== teacherId && raterId !== learnerId) {
        throw new ForbiddenError('Only exchange participants can submit a rating.');
      }
      resolvedType = 'LIVE';
      rateeId = raterId === teacherId ? learnerId : teacherId;
    } else {
      const serviceReq =
        !params.exchangeType || params.exchangeType === 'SERVICE'
          ? await ServiceRequest.findById(exchangeId)
          : null;

      if (!serviceReq) {
        throw new NotFoundError('Exchange not found.');
      }
      if (serviceReq.status !== 'COMPLETED') {
        throw new BadRequestError('Exchange must be completed before submitting a rating.');
      }
      // The provider can mark a task COMPLETED ("delivered") before the requester approves it,
      // so status alone is not enough: only rate once the escrow was actually paid out.
      const paid = await Transaction.exists({
        reference_exchange_id: serviceReq._id,
        status: 'COMPLETED',
      });
      if (!paid) {
        throw new BadRequestError('You can rate this task once it has been approved and paid.');
      }
      const requesterId = serviceReq.requester_id.toString();
      const providerId = serviceReq.provider_id.toString();
      if (raterId !== requesterId && raterId !== providerId) {
        throw new ForbiddenError('Only exchange participants can submit a rating.');
      }
      resolvedType = 'SERVICE';
      rateeId = raterId === requesterId ? providerId : requesterId;
    }

    const existing = await Rating.findOne({ rater_id: raterId, exchange_id: exchangeId });
    if (existing) {
      throw new ConflictError('You have already rated this exchange.');
    }

    const createdRating = await Rating.create({
      rater_id: raterId,
      ratee_id: rateeId,
      exchange_type: resolvedType,
      exchange_id: exchangeId,
      score,
      tags,
      decay_weight: 1.0,
      feedback: feedback.trim(),
      created_at: new Date(),
    });

    const updatedStats = await this.recalculateAgedUserScore(rateeId);

    return { rating: createdRating, updatedStats };
  }

  /** Ratings the user has GIVEN (so the app knows which exchanges are already rated). */
  static async getRatingsGivenBy(raterId: string) {
    return Rating.find({ rater_id: raterId })
      .sort({ created_at: -1 })
      .select('exchange_id exchange_type ratee_id score feedback created_at')
      .lean();
  }

  static async getUserPublicRatings(userId: string) {
    const user = await User.findById(userId)
      .select('username avatar_url reputation_score reputation_factor is_active')
      .lean();
    if (!user) {
      throw new NotFoundError('User not found.');
    }

    const ratings = await Rating.find({ ratee_id: userId })
      .sort({ created_at: -1 })
      .select('score tags feedback exchange_type created_at rater_id')
      .populate('rater_id', 'username avatar_url')
      .lean();

    const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    for (const r of ratings) {
      const star = Math.min(5, Math.max(1, Math.round(r.score))) as 1 | 2 | 3 | 4 | 5;
      distribution[star] += 1;
    }

    return {
      user: {
        _id: user._id,
        username: user.username,
        avatar_url: user.avatar_url,
        reputation_score: user.reputation_score,
        reputation_factor: user.reputation_factor,
      },
      total_ratings: ratings.length,
      distribution,
      reviews: ratings.map((r) => ({
        _id: r._id,
        score: r.score,
        tags: r.tags,
        feedback: r.feedback,
        exchange_type: r.exchange_type,
        created_at: r.created_at,
        rater: r.rater_id,
      })),
    };
  }
}
