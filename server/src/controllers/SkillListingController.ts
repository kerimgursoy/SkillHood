import { NextFunction, Request, Response } from 'express';
import { PipelineStage, Types } from 'mongoose';
import { ExchangeType, Rating, SkillCategory, SkillListing, SkillTier, User } from '../models';
import {
  CREDIT_CONSTANTS,
  CreditEngineService,
  calculateCreditValuation,
  getTierMultiplier,
} from '../services/CreditEngineService';
import { computeEffectiveReputation } from '../services/ReputationEngineService';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';
import { round2 } from '../utils/math';

export type SearchSort = 'newest' | 'rating' | 'credits';

interface SearchRow {
  exchange_type: ExchangeType;
  tier_level: SkillTier;
  provider: { _id: Types.ObjectId };
  category: { _id: Types.ObjectId; base_skill_value: number };
  _est_credits?: number;
}

/**
 * In-database price estimate used only for ORDERING by credits (60 min):
 * base_rate x skill_value x tier x demand x cached reputation_factor.
 * The price returned to the client is recomputed with fresh (time-decayed) reputation.
 */
function estimatedCreditsExpression(
  pairs: Array<{ _id: { c: Types.ObjectId; t: ExchangeType } }>,
  demandMap: Map<string, number>
): Record<string, unknown> {
  const demandTable = pairs.map((p) => ({
    c: p._id.c,
    t: p._id.t,
    f: demandMap.get(`${p._id.c.toString()}:${p._id.t}`) ?? 1.0,
  }));
  return {
    $multiply: [
      CREDIT_CONSTANTS.BASE_RATE,
      '$category.base_skill_value',
      {
        $switch: {
          branches: (['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as SkillTier[]).map((tier) => ({
            case: { $eq: ['$tier_level', tier] },
            then: getTierMultiplier(tier),
          })),
          default: 1,
        },
      },
      {
        $let: {
          vars: {
            hit: {
              $first: {
                $filter: {
                  input: { $literal: demandTable },
                  as: 'd',
                  cond: { $and: [{ $eq: ['$d.c', '$category_id'] }, { $eq: ['$d.t', '$exchange_type'] }] },
                },
              },
            },
          },
          in: { $ifNull: ['$hit.f', 1] },
        },
      },
      { $ifNull: ['$provider.reputation_factor', 1] },
    ],
  };
}

export class SkillListingController {
  static async listCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categories = await SkillCategory.find({}).sort({ name: 1 }).lean();
      res.status(200).json({ categories });
    } catch (err) {
      next(err);
    }
  }

  /**
   * GET /skills -> one aggregation does filtering, provider/category joins, counting, sorting and
   * paging inside MongoDB. Valuations are then computed for the returned page only, from batched
   * demand factors and ratings (a fixed number of queries per request instead of several per listing).
   */
  static async searchListings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const {
        q,
        category_id,
        exchange_type,
        min_rating,
        user_id,
        sort = 'newest',
        page = 1,
        limit = 20,
      } = req.query as unknown as {
        q?: string;
        category_id?: string;
        exchange_type?: ExchangeType;
        min_rating?: number;
        user_id?: string;
        sort?: SearchSort;
        page?: number;
        limit?: number;
      };

      const listingMatch: Record<string, unknown> = { is_active: true };
      if (category_id) listingMatch.category_id = new Types.ObjectId(category_id);
      if (exchange_type) listingMatch.exchange_type = exchange_type;
      if (user_id) listingMatch.user_id = new Types.ObjectId(user_id);
      if (q && q.trim()) {
        // Substring match (not $text) so partial words like "guit" still find "guitar".
        const regex = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        listingMatch.$or = [{ title: regex }, { description: regex }];
      }

      const providerMatch: Record<string, unknown> = { 'provider.is_active': { $ne: false } };
      if (min_rating !== undefined) providerMatch['provider.reputation_score'] = { $gte: Number(min_rating) };

      const joined: PipelineStage[] = [
        { $match: listingMatch },
        {
          $lookup: {
            from: User.collection.name,
            localField: 'user_id',
            foreignField: '_id',
            as: 'provider',
            pipeline: [
              { $project: { username: 1, avatar_url: 1, reputation_score: 1, reputation_factor: 1, is_active: 1 } },
            ],
          },
        },
        { $unwind: '$provider' },
        { $match: providerMatch },
        {
          $lookup: {
            from: SkillCategory.collection.name,
            localField: 'category_id',
            foreignField: '_id',
            as: 'category',
            pipeline: [{ $project: { name: 1, base_skill_value: 1, description: 1 } }],
          },
        },
        { $unwind: '$category' },
      ];

      // Sorting by price needs demand factors for every (category, type) in the result set,
      // not just the page. There are only a handful of such pairs, so this stays cheap.
      let demandMap = new Map<string, number>();
      const sortStages: PipelineStage[] = [];
      if (sort === 'credits') {
        const pairs = await SkillListing.aggregate<{ _id: { c: Types.ObjectId; t: ExchangeType } }>([
          ...joined,
          { $group: { _id: { c: '$category_id', t: '$exchange_type' } } },
        ]);
        demandMap = await CreditEngineService.getDemandFactorsBatch(
          pairs.map((p) => ({ categoryId: p._id.c.toString(), exchangeType: p._id.t }))
        );
        sortStages.push(
          { $addFields: { _est_credits: estimatedCreditsExpression(pairs, demandMap) } },
          { $sort: { _est_credits: 1, _id: 1 } }
        );
      } else if (sort === 'rating') {
        sortStages.push({ $sort: { 'provider.reputation_score': -1, created_at: -1, _id: -1 } });
      } else {
        sortStages.push({ $sort: { created_at: -1, _id: -1 } });
      }

      const pageNum = Number(page);
      const limitNum = Number(limit);
      const [result] = await SkillListing.aggregate<{
        items: Array<Record<string, unknown> & SearchRow>;
        total: Array<{ n: number }>;
      }>([
        ...joined,
        {
          $facet: {
            items: [...sortStages, { $skip: (pageNum - 1) * limitNum }, { $limit: limitNum }] as never,
            total: [{ $count: 'n' }],
          },
        },
      ]);
      const items = result?.items ?? [];
      const total = result?.total[0]?.n ?? 0;

      // Page-only valuation: same formula and inputs as booking, so the shown price is the charged price.
      const missingPairs = items
        .map((it) => ({ categoryId: it.category._id.toString(), exchangeType: it.exchange_type }))
        .filter((p) => !demandMap.has(`${p.categoryId}:${p.exchangeType}`));
      const providerIds = Array.from(new Set(items.map((it) => it.provider._id.toString())));
      const [extraDemand, ratings] = await Promise.all([
        missingPairs.length ? CreditEngineService.getDemandFactorsBatch(missingPairs) : new Map<string, number>(),
        providerIds.length
          ? Rating.find({ ratee_id: { $in: providerIds } }).select('ratee_id score created_at').lean()
          : [],
      ]);
      for (const [k, v] of extraDemand) demandMap.set(k, v);

      const ratingsByProvider = new Map<string, Array<{ score: number; created_at: Date }>>();
      for (const r of ratings) {
        const key = r.ratee_id.toString();
        const list = ratingsByProvider.get(key) ?? [];
        list.push({ score: r.score, created_at: r.created_at });
        ratingsByProvider.set(key, list);
      }

      const now = new Date();
      const listings = items.map((it) => {
        const { provider, category, _est_credits: _est, ...listing } = it;
        const demand = demandMap.get(`${category._id.toString()}:${it.exchange_type}`) ?? 1.0;
        const freshRep = computeEffectiveReputation(ratingsByProvider.get(provider._id.toString()) ?? [], now);
        const valuation = calculateCreditValuation(
          round2(category.base_skill_value * getTierMultiplier(it.tier_level)),
          demand,
          freshRep.reputation_factor
        );
        // Same response shape as before (user_id / category_id populated) so clients keep working.
        return { ...listing, user_id: provider, category_id: category, valuation };
      });

      res.status(200).json({
        total,
        page: pageNum,
        limit: limitNum,
        sort,
        has_more: pageNum * limitNum < total,
        listings,
      });
    } catch (err) {
      next(err);
    }
  }

  static async createListing(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { title, description, category_id, exchange_type, delivery_mode, tier_level } = req.body as {
        title: string;
        description: string;
        category_id: string;
        exchange_type: 'LIVE' | 'SERVICE';
        delivery_mode?: 'ONLINE' | 'IN_PERSON' | 'EITHER';
        tier_level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
      };

      const category = await SkillCategory.findById(category_id).lean();
      if (!category) {
        throw new NotFoundError('Skill category not found.');
      }

      const listing = await SkillListing.create({
        user_id: userId,
        category_id,
        title: title.trim(),
        description: description.trim(),
        exchange_type,
        delivery_mode: delivery_mode ?? 'ONLINE',
        tier_level,
        is_active: true,
      });

      res.status(201).json({ listing });
    } catch (err) {
      next(err);
    }
  }

  static async getListingById(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const listing = await SkillListing.findById(req.params.skillId)
        .populate('user_id', 'username bio avatar_url reputation_score reputation_factor is_active')
        .populate('category_id', 'name base_skill_value description')
        .lean();

      if (!listing || !listing.is_active) {
        throw new NotFoundError('Skill listing not found.');
      }

      const provider = listing.user_id as unknown as { _id: { toString(): string } };
      const valuation = await CreditEngineService.calculateCreditValue(
        listing._id.toString(),
        provider._id.toString()
      );

      res.status(200).json({ listing, valuation });
    } catch (err) {
      next(err);
    }
  }

  /** GET /skills/mine -> all of the caller's listings, hidden ones included (search shows only active). */
  static async listMyListings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();
      const listings = await SkillListing.find({ user_id: userId })
        .sort({ created_at: -1 })
        .populate('category_id', 'name base_skill_value description')
        .lean();
      res.status(200).json({ listings });
    } catch (err) {
      next(err);
    }
  }

  static async updateListing(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      // Hidden listings can still be edited by their owner (that's how they get re-published).
      const listing = await SkillListing.findById(req.params.skillId);
      if (!listing) {
        throw new NotFoundError('Skill listing not found.');
      }
      if (listing.user_id.toString() !== userId) {
        throw new ForbiddenError('Only the listing owner can update this listing.');
      }

      const { title, description, category_id, exchange_type, delivery_mode, tier_level, is_active } =
        req.body as {
          title?: string;
          description?: string;
          category_id?: string;
          exchange_type?: 'LIVE' | 'SERVICE';
          delivery_mode?: 'ONLINE' | 'IN_PERSON' | 'EITHER';
          tier_level?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
          is_active?: boolean;
        };

      if (category_id) {
        const category = await SkillCategory.findById(category_id).lean();
        if (!category) throw new NotFoundError('Skill category not found.');
        listing.category_id = category._id;
      }
      if (title !== undefined) listing.title = title.trim();
      if (description !== undefined) listing.description = description.trim();
      if (exchange_type !== undefined) listing.exchange_type = exchange_type;
      if (delivery_mode !== undefined) listing.delivery_mode = delivery_mode;
      if (tier_level !== undefined) listing.tier_level = tier_level;
      if (is_active !== undefined) listing.is_active = is_active;

      await listing.save();
      res.status(200).json({ listing });
    } catch (err) {
      next(err);
    }
  }

  static async deleteListing(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const listing = await SkillListing.findById(req.params.skillId);
      if (!listing) {
        throw new NotFoundError('Skill listing not found.');
      }
      if (listing.user_id.toString() !== userId) {
        throw new ForbiddenError('Only the listing owner can deactivate this listing.');
      }

      listing.is_active = false;
      await listing.save();

      res.status(200).json({ message: 'Skill listing deactivated.', listing });
    } catch (err) {
      next(err);
    }
  }
}
