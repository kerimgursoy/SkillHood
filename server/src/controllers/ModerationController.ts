import { NextFunction, Request, Response } from 'express';
import { DisputeOutcome, ExchangeType } from '../models';
import { DisputeService } from '../services/DisputeService';
import { UnauthorizedError } from '../utils/errors';

export class ModerationController {
  /** GET /moderation/disputes -> open (DISPUTED) LIVE and SERVICE exchanges, oldest first. */
  static async listDisputes(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { type, page, limit } = req.query as unknown as {
        type?: ExchangeType;
        page: number;
        limit: number;
      };
      res.status(200).json(await DisputeService.listOpenDisputes({ type, page, limit }));
    } catch (err) {
      next(err);
    }
  }

  /** POST /moderation/disputes/:exchangeType/:exchangeId/resolve */
  static async resolveDispute(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const moderatorId = req.user?.userId;
      if (!moderatorId) throw new UnauthorizedError();

      const { exchangeType, exchangeId } = req.params as { exchangeType: ExchangeType; exchangeId: string };
      const { outcome, provider_percent, note } = req.body as {
        outcome: DisputeOutcome;
        provider_percent?: number;
        note: string;
      };

      const result = await DisputeService.resolveDispute({
        exchangeType,
        exchangeId,
        moderatorId,
        outcome,
        providerPercent: provider_percent,
        note,
      });

      res.status(200).json({
        exchange_type: exchangeType,
        exchange: result.exchange,
        resolution: result.resolution,
        transaction: result.transaction,
      });
    } catch (err) {
      next(err);
    }
  }

  /** POST /moderation/maintenance/settle-stale-sessions -> run the stale live-session sweep now. */
  static async settleStaleSessions(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      res.status(200).json(await DisputeService.autoSettleStaleLiveSessions());
    } catch (err) {
      next(err);
    }
  }
}
