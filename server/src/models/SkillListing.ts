import mongoose, { Document, Schema, Types } from 'mongoose';
import { DeliveryMode, ExchangeType, SkillTier } from './types';

export interface ISkillListing extends Document {
  user_id: Types.ObjectId;
  category_id: Types.ObjectId;
  title: string;
  description: string;
  exchange_type: ExchangeType;
  /** How the skill can be delivered. Existing listings stay ONLINE. */
  delivery_mode: DeliveryMode;
  tier_level: SkillTier;
  is_active: boolean;
  created_at: Date;
  updated_at: Date;
}

const skillListingSchema = new Schema<ISkillListing>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    category_id: { type: Schema.Types.ObjectId, ref: 'SkillCategory', required: true, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, required: true, trim: true },
    exchange_type: { type: String, enum: ['LIVE', 'SERVICE'], required: true, index: true },
    delivery_mode: {
      type: String,
      enum: ['ONLINE', 'IN_PERSON', 'EITHER'],
      default: 'ONLINE',
      index: true,
    },
    tier_level: { type: String, enum: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'], required: true },
    is_active: { type: Boolean, default: true, index: true },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

skillListingSchema.index({ title: 'text', description: 'text' });
// Default search path: active listings, newest first.
skillListingSchema.index({ is_active: 1, created_at: -1 });

export const SkillListing = mongoose.model<ISkillListing>('SkillListing', skillListingSchema, 'skill_listings');
