import { NextFunction, Request, Response } from 'express';
import { UserRole } from '../models';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

/** Use after verifyToken. Rejects callers whose role is not in `roles`. */
export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new ForbiddenError('This action is limited to moderators.'));
      return;
    }
    next();
  };
}
