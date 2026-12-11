import { NextFunction, Request, Response } from 'express';
import { AvailabilitySlot } from '../models';
import { SchedulingService } from '../services/SchedulingService';
import { UnauthorizedError } from '../utils/errors';

export class SchedulingController {
  static async addAvailability(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      const { start_time, end_time, is_recurring = false, day_of_week } = req.body as {
        start_time: string;
        end_time: string;
        is_recurring?: boolean;
        day_of_week?: number;
      };

      const slot = await SchedulingService.addAvailabilitySlot({
        userId,
        startTime: new Date(start_time),
        endTime: new Date(end_time),
        isRecurring: is_recurring,
        dayOfWeek: day_of_week,
      });

      res.status(201).json({ slot });
    } catch (err) {
      next(err);
    }
  }

  static async getProviderSlots(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const slots = await AvailabilitySlot.find({
        user_id: req.params.userId,
        is_booked: false,
      })
        .select('_id user_id start_time end_time is_recurring day_of_week is_booked')
        .sort({ start_time: 1 })
        .lean();

      res.status(200).json({ slots });
    } catch (err) {
      next(err);
    }
  }

  static async deleteSlot(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const userId = req.user?.userId;
      if (!userId) throw new UnauthorizedError();

      await SchedulingService.deleteSlot(String(req.params.slotId), userId);
      res.status(200).json({ message: 'Availability slot deleted.' });
    } catch (err) {
      next(err);
    }
  }
}
