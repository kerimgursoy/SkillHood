import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IAvailabilitySlot extends Document {
  user_id: Types.ObjectId;
  start_time: Date;
  end_time: Date;
  is_recurring: boolean;
  day_of_week?: number;
  is_booked: boolean;
  created_at: Date;
  updated_at: Date;
}

const availabilitySlotSchema = new Schema<IAvailabilitySlot>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    start_time: { type: Date, required: true },
    end_time: { type: Date, required: true },
    is_recurring: { type: Boolean, default: false },
    day_of_week: { type: Number, min: 0, max: 6, required: false },
    is_booked: { type: Boolean, default: false, index: true },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

export const AvailabilitySlot = mongoose.model<IAvailabilitySlot>(
  'AvailabilitySlot',
  availabilitySlotSchema,
  'availability_slots'
);
