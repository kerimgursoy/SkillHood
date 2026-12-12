import { ClientSession, Types } from 'mongoose';
import { AvailabilitySlot, LiveSession } from '../models';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';

export class SchedulingService {
  static async addAvailabilitySlot(params: {
    userId: string;
    startTime: Date;
    endTime: Date;
    isRecurring?: boolean;
    dayOfWeek?: number;
  }) {
    const { userId, startTime, endTime, isRecurring = false, dayOfWeek } = params;

    if (endTime <= startTime) {
      throw new BadRequestError('Slot end_time must be after start_time.');
    }
    // Sessions are at least 15 minutes (see bookSessionSchema), so a shorter slot could never be booked.
    if (endTime.getTime() - startTime.getTime() < 15 * 60_000) {
      throw new BadRequestError('A slot must be at least 15 minutes long (the shortest bookable session).');
    }
    // A slot in the past could never really happen, but could still be "booked" and paid for.
    if (startTime.getTime() <= Date.now()) {
      throw new BadRequestError('Slot start_time must be in the future.');
    }

    const overlappingSlot = await AvailabilitySlot.findOne({
      user_id: userId,
      start_time: { $lt: endTime },
      end_time: { $gt: startTime },
    }).lean();

    if (overlappingSlot) {
      throw new ConflictError('Availability slot overlaps with an existing slot.');
    }

    return AvailabilitySlot.create({
      user_id: userId,
      start_time: startTime,
      end_time: endTime,
      is_recurring: isRecurring,
      day_of_week: dayOfWeek,
      is_booked: false,
    });
  }

  static async verifyAvailability(
    providerId: string | Types.ObjectId,
    start: Date,
    end: Date,
    slotId?: string,
    session?: ClientSession
  ): Promise<boolean> {
    if (end <= start) {
      return false;
    }

    // Check conflicting scheduled live sessions for the provider
    const sessions = await LiveSession.find({
      teacher_id: providerId,
      status: 'SCHEDULED',
      scheduled_start: { $lt: end },
    })
      .session(session ?? null)
      .lean();

    const hasSessionConflict = sessions.some((s) => {
      const sStart = new Date(s.scheduled_start).getTime();
      const sEnd = sStart + s.duration_minutes * 60_000;
      return sStart < end.getTime() && sEnd > start.getTime();
    });

    if (hasSessionConflict) {
      return false;
    }

    if (slotId) {
      const slot = await AvailabilitySlot.findById(slotId).session(session ?? null).lean();
      if (!slot || slot.user_id.toString() !== providerId.toString() || slot.is_booked) {
        return false;
      }
      return (
        new Date(slot.start_time).getTime() <= start.getTime() &&
        new Date(slot.end_time).getTime() >= end.getTime()
      );
    }

    // Otherwise check that at least one unbooked slot covers [start, end]
    const coveringSlot = await AvailabilitySlot.findOne({
      user_id: providerId,
      is_booked: false,
      start_time: { $lte: start },
      end_time: { $gte: end },
    })
      .session(session ?? null)
      .lean();

    return Boolean(coveringSlot);
  }

  static async lockSlot(slotId: string | Types.ObjectId, session: ClientSession): Promise<void> {
    const locked = await AvailabilitySlot.findOneAndUpdate(
      { _id: slotId, is_booked: false },
      { $set: { is_booked: true } },
      { new: true, session }
    );
    if (!locked) {
      throw new ConflictError('Selected availability slot is already booked or unavailable.');
    }
  }

  static async releaseSlot(slotId: string | Types.ObjectId, session: ClientSession): Promise<void> {
    await AvailabilitySlot.findByIdAndUpdate(
      slotId,
      { $set: { is_booked: false } },
      { session }
    );
  }

  static async deleteSlot(slotId: string, userId: string): Promise<void> {
    const slot = await AvailabilitySlot.findById(slotId);
    if (!slot) {
      throw new NotFoundError('Availability slot not found.');
    }
    if (slot.user_id.toString() !== userId) {
      throw new ConflictError('You can only delete your own availability slots.');
    }
    if (slot.is_booked) {
      throw new ConflictError('Cannot delete a booked availability slot.');
    }
    await slot.deleteOne();
  }
}
