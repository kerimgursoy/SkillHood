import { NextFunction, Request, Response } from 'express';
import { ExchangeType } from '../models';
import { MatchingEngineService } from '../services/MatchingEngineService';
import { UnauthorizedError } from '../utils/errors';

export class MatchingController {
  static async getRecommendations(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const {
        exchange_type,
        min_rating,
        only_affordable,
        only_available,
        only_reciprocal,
        limit,
      } = req.query as {
        exchange_type?: ExchangeType;
        min_rating?: number;
        only_affordable?: boolean;
        only_available?: boolean;
        only_reciprocal?: boolean;
        limit?: number;
      };

      const result = await MatchingEngineService.getRecommendationsForUser(userId, {
        exchange_type,
        min_rating,
        only_affordable,
        only_available,
        only_reciprocal,
        limit,
      });

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  static async getReciprocalMatches(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { exchange_type, min_rating, only_affordable, only_available, limit } = req.query as {
        exchange_type?: ExchangeType;
        min_rating?: number;
        only_affordable?: boolean;
        only_available?: boolean;
        limit?: number;
      };

      const result = await MatchingEngineService.getRecommendationsForUser(userId, {
        exchange_type,
        min_rating,
        only_affordable,
        only_available,
        only_reciprocal: true,
        limit,
      });

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
}
