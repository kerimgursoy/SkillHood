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

  /**
   * Checks that `userId` has no overlapping SCHEDULED live session — whether as teacher OR learner.
   */
  static async verifyParticipantAvailability(
    userId: string | Types.ObjectId,
    start: Date,
    end: Date,
    session?: ClientSession
  ): Promise<boolean> {
    if (end <= start) {
      return false;
    }

    const sessions = await LiveSession.find({
      $or: [{ teacher_id: userId }, { learner_id: userId }],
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

    return !hasSessionConflict;
  }

  static async findCoveringSlot(
    providerId: string | Types.ObjectId,
    start: Date,
    end: Date,
    session?: ClientSession
  ) {
    return AvailabilitySlot.findOne({
      user_id: providerId,
      is_booked: false,
      start_time: { $lte: start },
      end_time: { $gte: end },
    })
      .sort({ start_time: 1 })
      .session(session ?? null)
      .lean();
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

    const participantFree = await this.verifyParticipantAvailability(providerId, start, end, session);
    if (!participantFree) {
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

    const coveringSlot = await this.findCoveringSlot(providerId, start, end, session);
    return Boolean(coveringSlot);
  }

  /**
   * Atomically locks an availability slot. If `bookingStart`/`bookingEnd` cover only a
   * sub-interval of a larger slot, splits off any unbooked remainder >= 15 min so the
   * rest of the provider's time stays bookable.
   */
  static async lockSlot(
    slotId: string | Types.ObjectId,
    session: ClientSession,
    bookingStart?: Date,
    bookingEnd?: Date
  ): Promise<void> {
    const MIN_SLOT_MS = 15 * 60_000;
    const locked = await AvailabilitySlot.findOneAndUpdate(
      { _id: slotId, is_booked: false },
      { $set: { is_booked: true } },
      { new: true, session }
    );
    if (!locked) {
      throw new ConflictError('Selected availability slot is already booked or unavailable.');
    }

    if (!bookingStart || !bookingEnd) {
      return;
    }

    const slotStartMs = new Date(locked.start_time).getTime();
    const slotEndMs = new Date(locked.end_time).getTime();
    const bookStartMs = bookingStart.getTime();
    const bookEndMs = bookingEnd.getTime();

    if (bookStartMs < slotStartMs || bookEndMs > slotEndMs) {
      throw new ConflictError('Requested session time falls outside the selected availability slot.');
    }

    const leftoverBeforeMs = bookStartMs - slotStartMs;
    const leftoverAfterMs = slotEndMs - bookEndMs;
    const splitDocs: Array<{
      user_id: Types.ObjectId;
      start_time: Date;
      end_time: Date;
      is_recurring: boolean;
      day_of_week?: number;
      is_booked: boolean;
    }> = [];

    let updatedStart = locked.start_time;
    let updatedEnd = locked.end_time;

    if (leftoverBeforeMs >= MIN_SLOT_MS) {
      splitDocs.push({
        user_id: locked.user_id,
        start_time: new Date(slotStartMs),
        end_time: new Date(bookStartMs),
        is_recurring: locked.is_recurring,
        day_of_week: locked.day_of_week,
        is_booked: false,
      });
      updatedStart = new Date(bookStartMs);
    }

    if (leftoverAfterMs >= MIN_SLOT_MS) {
      splitDocs.push({
        user_id: locked.user_id,
        start_time: new Date(bookEndMs),
        end_time: new Date(slotEndMs),
        is_recurring: locked.is_recurring,
        day_of_week: locked.day_of_week,
        is_booked: false,
      });
      updatedEnd = new Date(bookEndMs);
    }

    if (splitDocs.length > 0) {
      locked.start_time = updatedStart;
      locked.end_time = updatedEnd;
      await locked.save({ session });
      await AvailabilitySlot.insertMany(splitDocs, { session });
    }
  }

  /**
   * Frees a booked slot and merges any directly adjacent unbooked slots for the same user
   * so cancellations don't fragment availability into small pieces.
   */
  static async releaseSlot(slotId: string | Types.ObjectId, session: ClientSession): Promise<void> {
    const slot = await AvailabilitySlot.findByIdAndUpdate(
      slotId,
      { $set: { is_booked: false } },
      { new: true, session }
    );
    if (!slot) return;

    const [prevSlot, nextSlot] = await Promise.all([
      AvailabilitySlot.findOne({
        _id: { $ne: slot._id },
        user_id: slot.user_id,
        is_booked: false,
        end_time: slot.start_time,
      }).session(session),
      AvailabilitySlot.findOne({
        _id: { $ne: slot._id },
        user_id: slot.user_id,
        is_booked: false,
        start_time: slot.end_time,
      }).session(session),
    ]);

    const idsToDelete: Types.ObjectId[] = [];
    if (prevSlot) {
      slot.start_time = prevSlot.start_time;
      idsToDelete.push(prevSlot._id as Types.ObjectId);
    }
    if (nextSlot) {
      slot.end_time = nextSlot.end_time;
      idsToDelete.push(nextSlot._id as Types.ObjectId);
    }

    if (idsToDelete.length > 0) {
      await slot.save({ session });
      await AvailabilitySlot.deleteMany({ _id: { $in: idsToDelete } }, { session });
    }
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
