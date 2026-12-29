import mongoose, { Document, Schema, Types } from 'mongoose';
import { IDisputeResolution, disputeResolutionSchema } from './DisputeResolution';
import { LiveSessionStatus, ValuationBreakdown } from './types';

export interface ILiveSession extends Document {
  skill_id: Types.ObjectId;
  slot_id?: Types.ObjectId;
  teacher_id: Types.ObjectId;
  learner_id: Types.ObjectId;
  scheduled_start: Date;
  duration_minutes: number;
  agreed_credits: number;
  factor_breakdown: ValuationBreakdown;
  is_confirmed_by_teacher: boolean;
  is_confirmed_by_learner: boolean;
  status: LiveSessionStatus;
  meeting_url: string;
  dispute_reason?: string;
  disputed_by?: Types.ObjectId;
  disputed_at?: Date;
  resolution?: IDisputeResolution;
  /** Set when the stale-session sweep closed it because nobody confirmed or disputed in time. */
  auto_settled_at?: Date;
  created_at: Date;
  updated_at: Date;
}

const factorBreakdownSchema = new Schema<ValuationBreakdown>(
  {
    base_rate: { type: Number, required: true },
    skill_value: { type: Number, required: true },
    demand_factor: { type: Number, required: true },
    reputation_factor: { type: Number, required: true },
    total_credits: { type: Number, required: true },
  },
  { _id: false }
);

const liveSessionSchema = new Schema<ILiveSession>(
  {
    skill_id: { type: Schema.Types.ObjectId, ref: 'SkillListing', required: true, index: true },
    slot_id: { type: Schema.Types.ObjectId, ref: 'AvailabilitySlot', required: false },
    teacher_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    learner_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    scheduled_start: { type: Date, required: true },
    duration_minutes: { type: Number, required: true, min: 15, max: 480 },
    agreed_credits: { type: Number, required: true, min: 0 },
    factor_breakdown: { type: factorBreakdownSchema, required: true },
    is_confirmed_by_teacher: { type: Boolean, default: false },
    is_confirmed_by_learner: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['SCHEDULED', 'COMPLETED', 'CANCELLED', 'DISPUTED', 'RESOLVED'],
      default: 'SCHEDULED',
      index: true,
    },
    // Empty until the teacher pastes a Google Meet / Zoom link.
    meeting_url: { type: String, default: '' },
    dispute_reason: { type: String, required: false },
    disputed_by: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    disputed_at: { type: Date, required: false },
    resolution: { type: disputeResolutionSchema, required: false },
    auto_settled_at: { type: Date, required: false },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

// Stale-session sweep: SCHEDULED sessions ordered by start time.
liveSessionSchema.index({ status: 1, scheduled_start: 1 });

export const LiveSession = mongoose.model<ILiveSession>('LiveSession', liveSessionSchema, 'live_sessions');
