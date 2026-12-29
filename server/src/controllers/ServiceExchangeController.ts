import { NextFunction, Request, Response } from 'express';
import { Types } from 'mongoose';
import {
  AuditLog,
  IServiceRequest,
  ServiceRequest,
  ServiceStatus,
  SkillListing,
  Transaction,
} from '../models';
import { CreditEngineService, runInTransaction } from '../services/CreditEngineService';
import { NotificationService } from '../services/NotificationService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

const ALLOWED_TRANSITIONS: Record<ServiceStatus, ServiceStatus[]> = {
  REQUESTED: ['ACCEPTED'],
  ACCEPTED: ['IN_PROGRESS'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  DISPUTED: [],
  // Only a moderator decision (POST /moderation/disputes/...) leads here.
  RESOLVED: [],
  // Only reachable through POST /:serviceId/cancel (needs a refund), never through /status.
  CANCELLED: [],
};

export function isValidServiceTransition(from: ServiceStatus, to: ServiceStatus): boolean {
  return ALLOWED_TRANSITIONS[from]?.includes(to) ?? false;
}

export class ServiceExchangeController {
  /** GET /serviceexchanges -> every service request the caller asked for or provides, any status. */
  static async listMyServiceRequests(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();
      const requests = await ServiceRequest.find({
        $or: [{ provider_id: userId }, { requester_id: userId }],
      })
        .sort({ created_at: -1 })
        .limit(200)
        .populate('skill_id', 'title exchange_type tier_level')
        .populate('requester_id', 'username avatar_url reputation_score')
        .populate('provider_id', 'username avatar_url reputation_score')
        .lean();
      res.status(200).json({ service_requests: requests });
    } catch (err) {
      next(err);
    }
  }

  static async createServiceRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const requesterId = req.user?.userId;
      if (!requesterId) throw new UnauthorizedError();

      const { skill_id, description, deadline, duration_minutes = 60, idempotency_key } = req.body as {
        skill_id: string;
        description: string;
        deadline?: string;
        duration_minutes?: number;
        idempotency_key?: string;
      };

      // Retry of a request that already succeeded -> return the original, don't charge twice.
      const replayId = await CreditEngineService.findReplay(idempotency_key, requesterId);
      if (replayId) {
        const original = await ServiceRequest.findById(replayId).lean();
        if (original) {
          res
            .status(200)
            .json({ service_request: original, valuation: original.factor_breakdown, replayed: true });
          return;
        }
      }

      if (deadline && new Date(deadline).getTime() <= Date.now()) {
        throw new BadRequestError('The deadline must be in the future.');
      }

      const listing = await SkillListing.findById(skill_id).lean();
      if (!listing || !listing.is_active || listing.exchange_type !== 'SERVICE') {
        throw new NotFoundError('Active SERVICE skill listing not found.');
      }

      const providerId = listing.user_id.toString();
      if (providerId === requesterId) {
        throw new BadRequestError('You cannot request your own service listing.');
      }

      const breakdown = await CreditEngineService.calculateCreditValue(
        skill_id,
        providerId,
        duration_minutes
      );

      const created = await runInTransaction(async (dbSession) => {
        const serviceId = new Types.ObjectId();
        const [serviceReq] = await ServiceRequest.create(
          [
            {
              _id: serviceId,
              skill_id,
              requester_id: requesterId,
              provider_id: providerId,
              description: description.trim(),
              deadline: deadline ? new Date(deadline) : undefined,
              duration_minutes,
              agreed_credits: breakdown.total_credits,
              factor_breakdown: breakdown,
              status: 'REQUESTED',
            },
          ],
          { session: dbSession }
        );

        await CreditEngineService.escrowCredits({
          senderId: requesterId,
          receiverId: providerId,
          exchangeType: 'SERVICE',
          referenceExchangeId: serviceReq._id,
          breakdown,
          idempotencyKey: idempotency_key || `escrow_service_${serviceReq._id.toString()}`,
          session: dbSession,
        });

        return serviceReq;
      });

      await NotificationService.notifyUser({
        userId: providerId,
        title: 'New Service Request',
        message: `You received a new service request for "${listing.title}" (${breakdown.total_credits} credits escrowed).`,
        type: 'SERVICE_REQUESTED',
        actionUrl: `/serviceexchanges/${created._id.toString()}`,
        payload: { serviceId: created._id.toString() },
      });

      res.status(201).json({
        service_request: created,
        valuation: breakdown,
      });
    } catch (err) {
      next(err);
    }
  }

  static async getServiceRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const serviceReq = res.locals.exchange as IServiceRequest;
      await serviceReq.populate([
        { path: 'skill_id', select: 'title description exchange_type tier_level' },
        { path: 'provider_id', select: 'username avatar_url reputation_score' },
        { path: 'requester_id', select: 'username avatar_url reputation_score' },
      ]);
      res.status(200).json({ service_request: serviceReq });
    } catch (err) {
      next(err);
    }
  }

  static async updateTaskStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const serviceId = req.params.serviceId;
      const { status, deliverable_notes, deliverable_urls } = req.body as {
        status?: ServiceStatus;
        deliverable_notes?: string;
        deliverable_urls?: string[];
      };

      const serviceReq = await runInTransaction(async (dbSession) => {
        const current = await ServiceRequest.findById(serviceId).session(dbSession);
        if (!current) {
          throw new NotFoundError('Service request not found.');
        }
        if (current.provider_id.toString() !== userId) {
          throw new ForbiddenError('Only the service provider can update task status.');
        }

        if (current.status === 'CANCELLED' || current.status === 'DISPUTED' || current.status === 'RESOLVED') {
          throw new ConflictError(`Cannot modify a service request in ${current.status} state.`);
        }

        const existingTx = await Transaction.findOne({
          reference_exchange_id: current._id,
        }).session(dbSession);
        if (existingTx?.status === 'COMPLETED') {
          throw new ConflictError('Cannot modify a service request after payment has been settled.');
        }

        const updates: Record<string, unknown> = {};
        if (status && status !== current.status) {
          if (!isValidServiceTransition(current.status, status)) {
            throw new BadRequestError(
              `Invalid status transition from ${current.status} to ${status}.`
            );
          }
          updates.status = status;
        }
        if (deliverable_notes !== undefined) {
          updates.deliverable_notes = deliverable_notes.trim();
        }
        if (deliverable_urls !== undefined) {
          updates.deliverable_urls = deliverable_urls;
        }

        if (Object.keys(updates).length === 0) {
          return current;
        }

        // Conditional match on current.status prevents ACCEPTED vs cancel races.
        const updated = await ServiceRequest.findOneAndUpdate(
          { _id: current._id, provider_id: userId, status: current.status },
          { $set: updates },
          { new: true, session: dbSession }
        );
        if (!updated) {
          throw new ConflictError('Service request status changed concurrently. Please refresh.');
        }
        return updated;
      });

      await NotificationService.notifyUser({
        userId: serviceReq.requester_id,
        title: `Service Status: ${serviceReq.status}`,
        message: `Your service request moved to ${serviceReq.status}.`,
        type: 'SERVICE_STATUS_UPDATED',
        actionUrl: `/serviceexchanges/${serviceReq._id.toString()}`,
        payload: { serviceId: serviceReq._id.toString(), status: serviceReq.status },
      });

      res.status(200).json({ service_request: serviceReq });
    } catch (err) {
      next(err);
    }
  }

  static async completeTaskSignOff(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const serviceId = req.params.serviceId;

      const settled = await runInTransaction(async (dbSession) => {
        const serviceReq = await ServiceRequest.findById(serviceId).session(dbSession);
        if (!serviceReq) {
          throw new NotFoundError('Service request not found.');
        }

        if (serviceReq.requester_id.toString() !== userId) {
          throw new ForbiddenError('Only the requester can sign off on a service deliverable.');
        }

        if (
          serviceReq.status === 'DISPUTED' ||
          serviceReq.status === 'CANCELLED' ||
          serviceReq.status === 'RESOLVED'
        ) {
          throw new ConflictError(`Cannot sign off on a ${serviceReq.status.toLowerCase()} service request.`);
        }

        if (serviceReq.status === 'REQUESTED' || serviceReq.status === 'ACCEPTED') {
          throw new BadRequestError(
            `Cannot sign off while task is in ${serviceReq.status} state.`
          );
        }

        const existingTx = await Transaction.findOne({
          reference_exchange_id: serviceReq._id,
        }).session(dbSession);
        if (existingTx?.status === 'COMPLETED') {
          throw new ConflictError('Service exchange has already been signed off and settled.');
        }

        if (serviceReq.status !== 'COMPLETED') {
          serviceReq.status = 'COMPLETED';
          await serviceReq.save({ session: dbSession });
        }

        const tx = await CreditEngineService.executeTransfer({
          referenceExchangeId: serviceReq._id,
          session: dbSession,
        });

        return { serviceReq, tx };
      });

      await NotificationService.notifyUser({
        userId: settled.serviceReq.provider_id,
        title: 'Deliverable Signed Off & Credits Settled',
        message: `${settled.serviceReq.agreed_credits} credits have been transferred to your wallet.`,
        type: 'CREDIT_SETTLED',
        actionUrl: `/serviceexchanges/${serviceId}`,
        payload: { serviceId },
      });

      res.status(200).json({
        service_request: settled.serviceReq,
        transaction: settled.tx,
      });
    } catch (err) {
      next(err);
    }
  }

  /**
   * POST /serviceexchanges/:serviceId/cancel
   * Requester withdraws, or provider declines, a request that has NOT been accepted yet.
   * Status change and escrow refund happen in one transaction.
   */
  static async cancelServiceRequest(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();
      const serviceId = req.params.serviceId;

      const result = await runInTransaction(async (dbSession) => {
        const serviceReq = await ServiceRequest.findById(serviceId).session(dbSession);
        if (!serviceReq) throw new NotFoundError('Service request not found.');

        if (serviceReq.status !== 'REQUESTED') {
          throw new ConflictError(
            'Only requests that have not been accepted yet can be withdrawn or declined.'
          );
        }

        const byRequester = serviceReq.requester_id.toString() === userId;
        const cancelled = await ServiceRequest.findOneAndUpdate(
          { _id: serviceId, status: 'REQUESTED' },
          { $set: { status: 'CANCELLED' } },
          { new: true, session: dbSession }
        );
        if (!cancelled) {
          throw new ConflictError('Only requests that have not been accepted yet can be withdrawn or declined.');
        }

        await CreditEngineService.releaseEscrow({
          referenceExchangeId: cancelled._id,
          session: dbSession,
        });

        await AuditLog.create(
          [
            {
              user_id: userId,
              action: byRequester ? 'SERVICE_WITHDRAWN' : 'SERVICE_DECLINED',
              metadata: { service_id: serviceId, refunded_credits: cancelled.agreed_credits },
            },
          ],
          { session: dbSession }
        );

        return { serviceReq: cancelled, byRequester };
      });

      const { serviceReq, byRequester } = result;
      await NotificationService.notifyUser({
        userId: byRequester ? serviceReq.provider_id : serviceReq.requester_id,
        title: byRequester ? 'Service Request Withdrawn' : 'Service Request Declined',
        message: byRequester
          ? 'The requester withdrew their service request.'
          : `The provider declined your request. ${serviceReq.agreed_credits} escrowed credits were refunded.`,
        type: 'SERVICE_CANCELLED',
        actionUrl: `/serviceexchanges/${serviceId}`,
        payload: { serviceId },
      });

      res.status(200).json({ service_request: serviceReq });
    } catch (err) {
      next(err);
    }
  }

  static async raiseDispute(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const serviceId = req.params.serviceId;
      const { reason } = req.body as { reason: string };

      const disputed = await runInTransaction(async (dbSession) => {
        const serviceReq = await ServiceRequest.findById(serviceId).session(dbSession);
        if (!serviceReq) {
          throw new NotFoundError('Service request not found.');
        }

        if (serviceReq.status === 'DISPUTED') {
          throw new ConflictError('This service request is already disputed.');
        }
        if (serviceReq.status === 'RESOLVED') {
          throw new ConflictError('This dispute was already resolved by a moderator.');
        }

        const frozenTx = await CreditEngineService.freezeEscrowForDispute({
          referenceExchangeId: serviceReq._id,
          session: dbSession,
        });

        if (!frozenTx) {
          throw new ConflictError('Credits have already been settled or refunded; cannot freeze escrow.');
        }

        serviceReq.status = 'DISPUTED';
        serviceReq.dispute_reason = reason.trim();
        serviceReq.disputed_by = new Types.ObjectId(userId);
        serviceReq.disputed_at = new Date();
        await serviceReq.save({ session: dbSession });

        await AuditLog.create(
          [
            {
              user_id: userId,
              action: 'DISPUTE_RAISED',
              metadata: { service_id: serviceId, reason: serviceReq.dispute_reason },
            },
          ],
          { session: dbSession }
        );

        return serviceReq;
      });

      const counterpartyId =
        disputed.requester_id.toString() === userId ? disputed.provider_id : disputed.requester_id;

      await NotificationService.notifyUser({
        userId: counterpartyId,
        title: 'Service Exchange Disputed',
        message: 'A dispute has been raised and escrowed credits are frozen pending review.',
        type: 'SERVICE_DISPUTED',
        actionUrl: `/serviceexchanges/${serviceId}`,
        payload: { serviceId },
      });

      res.status(200).json({ service_request: disputed });
    } catch (err) {
      next(err);
    }
  }
}
