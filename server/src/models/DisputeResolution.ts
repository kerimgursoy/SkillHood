import { Schema, Types } from 'mongoose';
import { DisputeOutcome } from './types';

/** Embedded in LiveSession / ServiceRequest once a moderator settles a dispute. */
export interface IDisputeResolution {
  outcome: DisputeOutcome;
  provider_credits: number;
  requester_credits: number;
  note: string;
  resolved_by: Types.ObjectId;
  resolved_at: Date;
}

export const disputeResolutionSchema = new Schema<IDisputeResolution>(
  {
    outcome: { type: String, enum: ['REFUND_REQUESTER', 'PAY_PROVIDER', 'SPLIT'], required: true },
    provider_credits: { type: Number, required: true, min: 0 },
    requester_credits: { type: Number, required: true, min: 0 },
    note: { type: String, required: true, trim: true },
    resolved_by: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    resolved_at: { type: Date, required: true },
  },
  { _id: false }
);
