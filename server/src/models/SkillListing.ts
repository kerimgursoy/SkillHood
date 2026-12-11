import mongoose, { Document, Schema, Types } from 'mongoose';
import { ExchangeType, SkillTier } from './types';

export interface ISkillListing extends Document {
  user_id: Types.ObjectId;
  category_id: Types.ObjectId;
  title: string;
  description: string;
  exchange_type: ExchangeType;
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
    tier_level: { type: String, enum: ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'], required: true },
    is_active: { type: Boolean, default: true, index: true },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

skillListingSchema.index({ title: 'text', description: 'text' });

export const SkillListing = mongoose.model<ISkillListing>('SkillListing', skillListingSchema, 'skill_listings');
