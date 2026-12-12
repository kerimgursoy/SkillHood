import { NextFunction, Request, Response } from 'express';
import { ExchangeType } from '../models';
import { ReputationEngineService } from '../services/ReputationEngineService';
import { UnauthorizedError } from '../utils/errors';

export class ReputationController {
  static async submitRating(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const raterId = req.user?.userId;
      if (!raterId) throw new UnauthorizedError();

      const { exchange_id, exchange_type, rating, tags = [], feedback = '' } = req.body as {
        exchange_id: string;
        exchange_type?: ExchangeType;
        rating: number;
        tags?: string[];
        feedback?: string;
      };

      const result = await ReputationEngineService.recordFeedback({
        raterId,
        exchangeId: exchange_id,
        exchangeType: exchange_type,
        score: rating,
        tags,
        feedback,
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }

  /** GET /ratings/mine -> ratings I have given */
  static async getMyGivenRatings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const raterId = req.user?.userId;
      if (!raterId) throw new UnauthorizedError();
      const ratings = await ReputationEngineService.getRatingsGivenBy(raterId);
      res.status(200).json({ ratings });
    } catch (err) {
      next(err);
    }
  }

  static async getUserRatings(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const data = await ReputationEngineService.getUserPublicRatings(String(req.params.userId));
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  }
}
