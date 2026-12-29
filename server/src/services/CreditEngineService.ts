import mongoose, { ClientSession, Types } from 'mongoose';
import {
  DisputeOutcome,
  ExchangeType,
  LiveSession,
  ServiceRequest,
  SkillCategory,
  SkillListing,
  SkillTier,
  Transaction,
  User,
  ValuationBreakdown,
} from '../models';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { clamp, round2 } from '../utils/math';
import { ReputationEngineService } from './ReputationEngineService';

export const CREDIT_CONSTANTS = {
  BASE_RATE: 10.0,
  DEMAND_CEILING: 2.5,
  DEMAND_FLOOR: 0.5,
  DEMAND_PRIOR_WEIGHT: 3.0, // Laplace smoothing pseudo-count to prevent launch-phase swings
  RECENT_COMPLETED_WEIGHT: 0.5, // contribution of recent completed exchanges to demand
  DEMAND_WINDOW_DAYS: 30,
  REP_CEILING: 1.5,
  REP_FLOOR: 0.8,
} as const;

const TIER_MULTIPLIERS: Record<SkillTier, number> = {
  BEGINNER: 1.0,
  INTERMEDIATE: 1.25,
  ADVANCED: 1.5,
};

export function getTierMultiplier(tier: SkillTier): number {
  return TIER_MULTIPLIERS[tier] ?? 1.0;
}

/**
 * Laplace-smoothed demand ratio: (demandSignal + alpha) / (activeProviders + alpha).
 * Keeps quiet/new categories near 1.0x while converging to demand/supply at scale.
 */
export function computeDemandFactor(
  activeRequestsCount: number,
  activeProvidersCount: number,
  recentCompletedCount = 0
): number {
  const safeRequests = Math.max(0, activeRequestsCount);
  const safeCompleted = Math.max(0, recentCompletedCount);
  const safeProviders = Math.max(0, activeProvidersCount);
  const alpha = CREDIT_CONSTANTS.DEMAND_PRIOR_WEIGHT;

  const demandSignal = safeRequests + CREDIT_CONSTANTS.RECENT_COMPLETED_WEIGHT * safeCompleted;
  const smoothedRatio = (demandSignal + alpha) / (safeProviders + alpha);
  return round2(clamp(smoothedRatio, CREDIT_CONSTANTS.DEMAND_FLOOR, CREDIT_CONSTANTS.DEMAND_CEILING));
}

export function calculateCreditValuation(
  skillValue: number,
  rawDemandFactor: number,
  rawReputationFactor: number,
  durationMinutes = 60
): ValuationBreakdown {
  if (durationMinutes <= 0) {
    throw new BadRequestError('Duration must be greater than zero.');
  }
  const base_rate = CREDIT_CONSTANTS.BASE_RATE;
  const skill_value = round2(skillValue);
  const demand_factor = round2(
    clamp(rawDemandFactor, CREDIT_CONSTANTS.DEMAND_FLOOR, CREDIT_CONSTANTS.DEMAND_CEILING)
  );
  const reputation_factor = round2(
    clamp(rawReputationFactor, CREDIT_CONSTANTS.REP_FLOOR, CREDIT_CONSTANTS.REP_CEILING)
  );
  const durationScale = durationMinutes / 60;
  const total_credits = round2(
    base_rate * skill_value * demand_factor * reputation_factor * durationScale
  );

  return {
    base_rate,
    skill_value,
    demand_factor,
    reputation_factor,
    total_credits,
  };
}

/**
 * How a disputed escrow is divided. The two parts always add up to exactly `amount`
 * (the requester gets the remainder), so no credits are created or lost to rounding.
 */
export function splitDisputedAmount(
  amount: number,
  outcome: DisputeOutcome,
  providerPercent?: number
): { provider_credits: number; requester_credits: number } {
  const total = round2(Math.max(0, amount));
  let provider_credits: number;
  if (outcome === 'PAY_PROVIDER') {
    provider_credits = total;
  } else if (outcome === 'REFUND_REQUESTER') {
    provider_credits = 0;
  } else {
    if (providerPercent === undefined || providerPercent <= 0 || providerPercent >= 100) {
      throw new BadRequestError('A SPLIT needs provider_percent between 1 and 99.');
    }
    provider_credits = round2((total * providerPercent) / 100);
  }
  return { provider_credits, requester_credits: round2(total - provider_credits) };
}

export async function runInTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

export class CreditEngineService {
  static async getCategoryDemandFactor(
    categoryId: Types.ObjectId | string,
    exchangeType?: ExchangeType
  ): Promise<number> {
    const listingFilter: Record<string, unknown> = { category_id: categoryId, is_active: true };
    if (exchangeType) {
      listingFilter.exchange_type = exchangeType;
    }

    const categoryListings = await SkillListing.find(listingFilter).select('_id user_id').lean();

    const uniqueProviders = new Set(categoryListings.map((l) => l.user_id.toString())).size;
    const listingIds = categoryListings.map((l) => l._id);

    if (listingIds.length === 0) {
      return 1.0;
    }

    const windowStart = new Date(
      Date.now() - CREDIT_CONSTANTS.DEMAND_WINDOW_DAYS * 24 * 60 * 60 * 1000
    );

    const includeLive = !exchangeType || exchangeType === 'LIVE';
    const includeService = !exchangeType || exchangeType === 'SERVICE';

    const [activeLiveCount, activeServiceCount, recentLiveCount, recentServiceCount] =
      await Promise.all([
        includeLive
          ? LiveSession.countDocuments({ skill_id: { $in: listingIds }, status: 'SCHEDULED' })
          : 0,
        includeService
          ? ServiceRequest.countDocuments({
              skill_id: { $in: listingIds },
              status: { $in: ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS'] },
            })
          : 0,
        includeLive
          ? LiveSession.countDocuments({
              skill_id: { $in: listingIds },
              status: 'COMPLETED',
              updated_at: { $gte: windowStart },
            })
          : 0,
        includeService
          ? ServiceRequest.countDocuments({
              skill_id: { $in: listingIds },
              status: 'COMPLETED',
              updated_at: { $gte: windowStart },
            })
          : 0,
      ]);

    return computeDemandFactor(
      activeLiveCount + activeServiceCount,
      uniqueProviders,
      recentLiveCount + recentServiceCount
    );
  }

  /**
   * Computes smoothed demand factors for multiple (categoryId, exchangeType) keys in parallel
   * using a Map key format `${categoryId}:${exchangeType}` to avoid N+1 valuation queries.
   */
  static async getDemandFactorsBatch(
    pairs: Array<{ categoryId: string; exchangeType: ExchangeType }>
  ): Promise<Map<string, number>> {
    const unique = new Map<string, { categoryId: string; exchangeType: ExchangeType }>();
    for (const pair of pairs) {
      const key = `${pair.categoryId}:${pair.exchangeType}`;
      if (!unique.has(key)) {
        unique.set(key, pair);
      }
    }

    const entries = await Promise.all(
      Array.from(unique.entries()).map(async ([key, pair]) => {
        const factor = await this.getCategoryDemandFactor(pair.categoryId, pair.exchangeType);
        return [key, factor] as const;
      })
    );

    return new Map(entries);
  }

  static async calculateCreditValue(
    skillId: string,
    providerId?: string,
    durationMinutes = 60
  ): Promise<ValuationBreakdown> {
    const listing = await SkillListing.findById(skillId).lean();
    if (!listing || !listing.is_active) {
      throw new NotFoundError('Active skill listing not found.');
    }

    const resolvedProviderId = providerId || listing.user_id.toString();
    const [category, provider, demandFactor, freshRep] = await Promise.all([
      SkillCategory.findById(listing.category_id).lean(),
      User.findById(resolvedProviderId).select('reputation_factor is_active').lean(),
      this.getCategoryDemandFactor(listing.category_id, listing.exchange_type),
      ReputationEngineService.getFreshUserReputation(resolvedProviderId),
    ]);

    if (!category) {
      throw new NotFoundError('Skill category not found.');
    }
    if (!provider || !provider.is_active) {
      throw new NotFoundError('Provider not found or inactive.');
    }

    const effectiveSkillValue = round2(
      category.base_skill_value * getTierMultiplier(listing.tier_level)
    );

    return calculateCreditValuation(
      effectiveSkillValue,
      demandFactor,
      freshRep.reputation_factor,
      durationMinutes
    );
  }

  static async escrowCredits(params: {
    senderId: string | Types.ObjectId;
    receiverId: string | Types.ObjectId;
    exchangeType: ExchangeType;
    referenceExchangeId: string | Types.ObjectId;
    breakdown: ValuationBreakdown;
    idempotencyKey: string;
    session: ClientSession;
  }) {
    const {
      senderId,
      receiverId,
      exchangeType,
      referenceExchangeId,
      breakdown,
      idempotencyKey,
      session,
    } = params;

    const amount = round2(breakdown.total_credits);
    if (amount < 0) {
      throw new BadRequestError('Credit amount cannot be negative.');
    }

    const existingTx = await Transaction.findOne({ idempotency_key: idempotencyKey }).session(session);
    if (existingTx) {
      // Same key for the SAME exchange = a harmless retry. Same key for a DIFFERENT exchange
      // means a duplicate request slipped through: abort, otherwise that new exchange would
      // exist with no credits locked behind it.
      if (existingTx.reference_exchange_id.toString() !== referenceExchangeId.toString()) {
        throw new ConflictError('Duplicate request: this idempotency key was already used.');
      }
      return existingTx;
    }

    return this.createEscrow({ senderId, receiverId, exchangeType, referenceExchangeId, breakdown, idempotencyKey, session, amount });
  }

  /**
   * If this user already sent a request with this idempotency key, return the exchange id it
   * created (so the controller can answer with the original instead of creating a duplicate).
   */
  static async findReplay(idempotencyKey: string | undefined, senderId: string): Promise<string | null> {
    if (!idempotencyKey) return null;
    const tx = await Transaction.findOne({ idempotency_key: idempotencyKey }).lean();
    if (!tx) return null;
    if (tx.sender_id.toString() !== senderId) {
      throw new ConflictError('Duplicate request: this idempotency key was already used.');
    }
    return tx.reference_exchange_id.toString();
  }

  private static async createEscrow(params: {
    senderId: string | Types.ObjectId;
    receiverId: string | Types.ObjectId;
    exchangeType: ExchangeType;
    referenceExchangeId: string | Types.ObjectId;
    breakdown: ValuationBreakdown;
    idempotencyKey: string;
    session: ClientSession;
    amount: number;
  }) {
    const { senderId, receiverId, exchangeType, referenceExchangeId, breakdown, idempotencyKey, session, amount } =
      params;

    const updatedSender = await User.findOneAndUpdate(
      {
        _id: senderId,
        is_active: true,
        'wallet.available_balance': { $gte: amount },
      },
      {
        $inc: {
          'wallet.available_balance': -amount,
          'wallet.escrow_balance': amount,
        },
      },
      { new: true, session }
    );

    if (!updatedSender) {
      throw new BadRequestError('Insufficient available credits or inactive account.');
    }

    // Normalize floating-point rounding drift to 2 decimals
    updatedSender.wallet.available_balance = round2(updatedSender.wallet.available_balance);
    updatedSender.wallet.escrow_balance = round2(updatedSender.wallet.escrow_balance);
    await updatedSender.save({ session });

    const [tx] = await Transaction.create(
      [
        {
          sender_id: senderId,
          receiver_id: receiverId,
          exchange_type: exchangeType,
          reference_exchange_id: referenceExchangeId,
          amount,
          factor_breakdown: breakdown,
          idempotency_key: idempotencyKey,
          status: 'ESCROWED',
        },
      ],
      { session }
    );

    return tx;
  }

  static async releaseEscrow(params: {
    referenceExchangeId: string | Types.ObjectId;
    session: ClientSession;
  }) {
    const { referenceExchangeId, session } = params;

    const existingCompletedOrRefunded = await Transaction.findOne({
      reference_exchange_id: referenceExchangeId,
    }).session(session);

    if (!existingCompletedOrRefunded) {
      throw new NotFoundError('Escrow transaction not found.');
    }
    if (existingCompletedOrRefunded.status === 'REFUNDED') {
      return existingCompletedOrRefunded;
    }
    if (existingCompletedOrRefunded.status !== 'ESCROWED') {
      throw new ConflictError(`Cannot refund transaction in ${existingCompletedOrRefunded.status} state.`);
    }

    const tx = await Transaction.findOneAndUpdate(
      { _id: existingCompletedOrRefunded._id, status: 'ESCROWED' },
      { $set: { status: 'REFUNDED' } },
      { new: true, session }
    );

    if (!tx) {
      throw new ConflictError('Escrow transaction already processed.');
    }

    const amount = round2(tx.amount);
    const updatedSender = await User.findOneAndUpdate(
      {
        _id: tx.sender_id,
        'wallet.escrow_balance': { $gte: amount },
      },
      {
        $inc: {
          'wallet.escrow_balance': -amount,
          'wallet.available_balance': amount,
        },
      },
      { new: true, session }
    );

    if (!updatedSender) {
      throw new ConflictError('Escrow balance mismatch during refund.');
    }

    updatedSender.wallet.available_balance = round2(updatedSender.wallet.available_balance);
    updatedSender.wallet.escrow_balance = round2(updatedSender.wallet.escrow_balance);
    await updatedSender.save({ session });

    return tx;
  }

  static async freezeEscrowForDispute(params: {
    referenceExchangeId: string | Types.ObjectId;
    session: ClientSession;
  }) {
    const tx = await Transaction.findOneAndUpdate(
      { reference_exchange_id: params.referenceExchangeId, status: 'ESCROWED' },
      { $set: { status: 'DISPUTED' } },
      { new: true, session: params.session }
    );
    return tx;
  }

  static async executeTransfer(params: {
    referenceExchangeId: string | Types.ObjectId;
    session: ClientSession;
  }) {
    const { referenceExchangeId, session } = params;

    const existing = await Transaction.findOne({
      reference_exchange_id: referenceExchangeId,
    }).session(session);

    if (!existing) {
      throw new NotFoundError('Escrow transaction not found for exchange.');
    }

    // Idempotent retry safety: never double-transfer
    if (existing.status === 'COMPLETED') {
      return existing;
    }

    if (existing.status === 'DISPUTED') {
      throw new ConflictError('Credits are frozen while this exchange is disputed.');
    }

    if (existing.status !== 'ESCROWED') {
      throw new ConflictError(`Cannot settle transaction in ${existing.status} state.`);
    }

    const tx = await Transaction.findOneAndUpdate(
      { _id: existing._id, status: 'ESCROWED' },
      { $set: { status: 'COMPLETED' } },
      { new: true, session }
    );

    if (!tx) {
      // Concurrent settle won; re-read and return idempotently
      const settled = await Transaction.findById(existing._id).session(session);
      if (settled && settled.status === 'COMPLETED') {
        return settled;
      }
      throw new ConflictError('Concurrent transfer conflict.');
    }

    const amount = round2(tx.amount);

    const updatedSender = await User.findOneAndUpdate(
      {
        _id: tx.sender_id,
        'wallet.escrow_balance': { $gte: amount },
      },
      {
        $inc: {
          'wallet.escrow_balance': -amount,
        },
      },
      { new: true, session }
    );

    if (!updatedSender) {
      throw new ConflictError('Sender escrow balance insufficient for settlement.');
    }

    updatedSender.wallet.escrow_balance = round2(updatedSender.wallet.escrow_balance);
    await updatedSender.save({ session });

    const updatedReceiver = await User.findOneAndUpdate(
      { _id: tx.receiver_id },
      {
        $inc: {
          'wallet.available_balance': amount,
          'wallet.lifetime_earned': amount,
        },
      },
      { new: true, session }
    );

    if (!updatedReceiver) {
      throw new NotFoundError('Receiver account not found.');
    }

    updatedReceiver.wallet.available_balance = round2(updatedReceiver.wallet.available_balance);
    updatedReceiver.wallet.lifetime_earned = round2(updatedReceiver.wallet.lifetime_earned);
    await updatedReceiver.save({ session });

    return tx;
  }

  /**
   * Moderator settlement of a DISPUTED escrow: `providerAmount` goes to the receiver,
   * the rest goes back to the sender. Must run inside the caller's transaction.
   */
  static async settleDisputedEscrow(params: {
    referenceExchangeId: string | Types.ObjectId;
    providerAmount: number;
    session: ClientSession;
  }) {
    const { referenceExchangeId, session } = params;

    const existing = await Transaction.findOne({ reference_exchange_id: referenceExchangeId }).session(session);
    if (!existing) {
      throw new NotFoundError('Escrow transaction not found for exchange.');
    }
    if (existing.status !== 'DISPUTED') {
      throw new ConflictError(`Only disputed escrow can be resolved (this one is ${existing.status}).`);
    }

    const amount = round2(existing.amount);
    const toProvider = round2(clamp(params.providerAmount, 0, amount));
    const toSender = round2(amount - toProvider);
    const status = toProvider === amount ? 'COMPLETED' : toProvider === 0 ? 'REFUNDED' : 'SPLIT';

    const tx = await Transaction.findOneAndUpdate(
      { _id: existing._id, status: 'DISPUTED' },
      { $set: { status, provider_amount: toProvider, refunded_amount: toSender } },
      { new: true, session }
    );
    if (!tx) {
      throw new ConflictError('This dispute was already resolved.');
    }

    const updatedSender = await User.findOneAndUpdate(
      { _id: tx.sender_id, 'wallet.escrow_balance': { $gte: amount } },
      { $inc: { 'wallet.escrow_balance': -amount, 'wallet.available_balance': toSender } },
      { new: true, session }
    );
    if (!updatedSender) {
      throw new ConflictError('Escrow balance mismatch during dispute resolution.');
    }
    updatedSender.wallet.available_balance = round2(updatedSender.wallet.available_balance);
    updatedSender.wallet.escrow_balance = round2(updatedSender.wallet.escrow_balance);
    await updatedSender.save({ session });

    if (toProvider > 0) {
      const updatedReceiver = await User.findOneAndUpdate(
        { _id: tx.receiver_id },
        { $inc: { 'wallet.available_balance': toProvider, 'wallet.lifetime_earned': toProvider } },
        { new: true, session }
      );
      if (!updatedReceiver) {
        throw new NotFoundError('Receiver account not found.');
      }
      updatedReceiver.wallet.available_balance = round2(updatedReceiver.wallet.available_balance);
      updatedReceiver.wallet.lifetime_earned = round2(updatedReceiver.wallet.lifetime_earned);
      await updatedReceiver.save({ session });
    }

    return tx;
  }
}
