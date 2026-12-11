import { NextFunction, Request, Response } from 'express';
import { LiveSession, ServiceRequest } from '../models';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

export function checkParticipation(type: 'LIVE' | 'SERVICE', paramName: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.userId;
      if (!userId) {
        throw new UnauthorizedError();
      }

      const id = req.params[paramName];

      if (type === 'LIVE') {
        const sessionDoc = await LiveSession.findById(id);
        if (!sessionDoc) {
          throw new NotFoundError('Live session not found.');
        }
        const isParticipant =
          sessionDoc.teacher_id.toString() === userId ||
          sessionDoc.learner_id.toString() === userId;
        if (!isParticipant) {
          throw new ForbiddenError('Only session participants can access or modify this exchange.');
        }
        res.locals.exchange = sessionDoc;
      } else {
        const serviceDoc = await ServiceRequest.findById(id);
        if (!serviceDoc) {
          throw new NotFoundError('Service request not found.');
        }
        const isParticipant =
          serviceDoc.provider_id.toString() === userId ||
          serviceDoc.requester_id.toString() === userId;
        if (!isParticipant) {
          throw new ForbiddenError('Only exchange participants can access or modify this service request.');
        }
        res.locals.exchange = serviceDoc;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
