import { NextFunction, Request, Response } from 'express';
import { Transaction, User } from '../models';
import { CreditEngineService } from '../services/CreditEngineService';
import { NotFoundError, UnauthorizedError } from '../utils/errors';

export class CreditValuationController {
  static async getValuationEstimate(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const startNs = process.hrtime.bigint();
      const { skill_id, provider_id, duration_minutes = 60 } = req.body as {
        skill_id: string;
        provider_id?: string;
        duration_minutes?: number;
      };

      const breakdown = await CreditEngineService.calculateCreditValue(
        skill_id,
        provider_id,
        duration_minutes
      );
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;

      res.status(200).json({
        breakdown,
        calculation_ms: Math.round(elapsedMs * 100) / 100,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getTransactions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const page = Number(req.query.page ?? 1);
      const limit = Number(req.query.limit ?? 20);
      const skip = (page - 1) * limit;

      const filter = { $or: [{ sender_id: userId }, { receiver_id: userId }] };

      const [total, transactions] = await Promise.all([
        Transaction.countDocuments(filter),
        Transaction.find(filter)
          .sort({ created_at: -1 })
          .skip(skip)
          .limit(limit)
          .populate('sender_id', 'username')
          .populate('receiver_id', 'username')
          .lean(),
      ]);

      res.status(200).json({
        total,
        page,
        limit,
        transactions,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getWallet(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const user = await User.findById(userId).select('wallet').lean();
      if (!user) throw new NotFoundError('User not found.');

      res.status(200).json({ wallet: user.wallet });
    } catch (err) {
      next(err);
    }
  }
}
