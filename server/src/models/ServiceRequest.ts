import mongoose, { Document, Schema, Types } from 'mongoose';
import { IDisputeResolution, disputeResolutionSchema } from './DisputeResolution';
import { ServiceStatus, ValuationBreakdown } from './types';

export interface IServiceRequest extends Document {
  skill_id: Types.ObjectId;
  requester_id: Types.ObjectId;
  provider_id: Types.ObjectId;
  description: string;
  deadline?: Date;
  duration_minutes: number;
  agreed_credits: number;
  factor_breakdown: ValuationBreakdown;
  status: ServiceStatus;
  deliverable_notes: string;
  deliverable_urls: string[];
  dispute_reason?: string;
  disputed_by?: Types.ObjectId;
  disputed_at?: Date;
  resolution?: IDisputeResolution;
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

const serviceRequestSchema = new Schema<IServiceRequest>(
  {
    skill_id: { type: Schema.Types.ObjectId, ref: 'SkillListing', required: true, index: true },
    requester_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    provider_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    description: { type: String, required: true, trim: true },
    deadline: { type: Date, required: false },
    duration_minutes: { type: Number, default: 60, min: 15, max: 1440 },
    agreed_credits: { type: Number, required: true, min: 0 },
    factor_breakdown: { type: factorBreakdownSchema, required: true },
    status: {
      type: String,
      enum: ['REQUESTED', 'ACCEPTED', 'IN_PROGRESS', 'COMPLETED', 'DISPUTED', 'CANCELLED', 'RESOLVED'],
      default: 'REQUESTED',
      index: true,
    },
    deliverable_notes: { type: String, default: '' },
    deliverable_urls: { type: [String], default: [] },
    dispute_reason: { type: String, required: false },
    disputed_by: { type: Schema.Types.ObjectId, ref: 'User', required: false },
    disputed_at: { type: Date, required: false },
    resolution: { type: disputeResolutionSchema, required: false },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

export const ServiceRequest = mongoose.model<IServiceRequest>('ServiceRequest', serviceRequestSchema, 'service_requests');
