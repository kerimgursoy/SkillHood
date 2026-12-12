import { NextFunction, Request, Response } from 'express';
import { SkillCategory, SkillListing } from '../models';
import { CreditEngineService } from '../services/CreditEngineService';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

export class SkillListingController {
  static async listCategories(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const categories = await SkillCategory.find({}).sort({ name: 1 }).lean();
      res.status(200).json({ categories });
    } catch (err) {
      next(err);
    }
  }

  static async searchListings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { q, category_id, exchange_type, min_rating, user_id, page = 1, limit = 20 } = req.query as {
        q?: string;
        category_id?: string;
        exchange_type?: 'LIVE' | 'SERVICE';
        min_rating?: number;
        user_id?: string;
        page?: number;
        limit?: number;
      };

      const filter: Record<string, unknown> = { is_active: true };
      if (category_id) filter.category_id = category_id;
      if (exchange_type) filter.exchange_type = exchange_type;
      if (user_id) filter.user_id = user_id;
      if (q && q.trim()) {
        const escaped = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const regex = new RegExp(escaped, 'i');
        filter.$or = [{ title: regex }, { description: regex }];
      }

      const skip = (Number(page) - 1) * Number(limit);

      const listings = await SkillListing.find(filter)
        .sort({ created_at: -1 })
        .populate('user_id', 'username avatar_url reputation_score reputation_factor is_active')
        .populate('category_id', 'name base_skill_value description')
        .lean();

      const filteredByRating = listings.filter((item) => {
        const provider = item.user_id as unknown as { is_active?: boolean; reputation_score?: number } | null;
        if (!provider || provider.is_active === false) return false;
        if (min_rating !== undefined && (provider.reputation_score ?? 0) < Number(min_rating)) {
          return false;
        }
        return true;
      });

      const paged = filteredByRating.slice(skip, skip + Number(limit));

      const enriched = await Promise.all(
        paged.map(async (item) => {
          const provider = item.user_id as unknown as { _id: { toString(): string } };
          let valuation = null;
          try {
            valuation = await CreditEngineService.calculateCreditValue(
              item._id.toString(),
              provider._id.toString()
            );
          } catch {
            valuation = null;
          }
          return { ...item, valuation };
        })
      );

      res.status(200).json({
        total: filteredByRating.length,
        page: Number(page),
        limit: Number(limit),
        listings: enriched,
      });
    } catch (err) {
      next(err);
    }
  }

  static async createListing(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { title, description, category_id, exchange_type, tier_level } = req.body as {
        title: string;
        description: string;
        category_id: string;
        exchange_type: 'LIVE' | 'SERVICE';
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

      const { title, description, category_id, exchange_type, tier_level, is_active } = req.body as {
        title?: string;
        description?: string;
        category_id?: string;
        exchange_type?: 'LIVE' | 'SERVICE';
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
