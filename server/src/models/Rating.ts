import mongoose, { Document, Schema, Types } from 'mongoose';
import { ExchangeType } from './types';

export interface IRating extends Document {
  rater_id: Types.ObjectId;
  ratee_id: Types.ObjectId;
  exchange_type: ExchangeType;
  exchange_id: Types.ObjectId;
  score: number;
  tags: string[];
  decay_weight: number;
  feedback: string;
  created_at: Date;
}

const ratingSchema = new Schema<IRating>(
  {
    rater_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    ratee_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    exchange_type: { type: String, enum: ['LIVE', 'SERVICE'], required: true },
    exchange_id: { type: Schema.Types.ObjectId, required: true },
    score: { type: Number, required: true, min: 1, max: 5 },
    tags: { type: [String], default: [] },
    decay_weight: { type: Number, default: 1.0 },
    feedback: { type: String, default: '' },
    created_at: { type: Date, default: () => new Date(), index: true },
  },
  { timestamps: false }
);

ratingSchema.index({ rater_id: 1, exchange_id: 1 }, { unique: true });

export const Rating = mongoose.model<IRating>('Rating', ratingSchema, 'ratings');
