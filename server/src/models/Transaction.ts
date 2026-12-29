import mongoose, { Document, Schema, Types } from 'mongoose';
import { ExchangeType, TransactionStatus, ValuationBreakdown } from './types';

export interface ITransaction extends Document {
  sender_id: Types.ObjectId;
  receiver_id: Types.ObjectId;
  exchange_type: ExchangeType;
  reference_exchange_id: Types.ObjectId;
  amount: number;
  factor_breakdown: ValuationBreakdown;
  idempotency_key: string;
  status: TransactionStatus;
  /** Filled when a disputed escrow is settled by a moderator. */
  provider_amount?: number;
  refunded_amount?: number;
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

const transactionSchema = new Schema<ITransaction>(
  {
    sender_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    receiver_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    exchange_type: { type: String, enum: ['LIVE', 'SERVICE'], required: true },
    reference_exchange_id: { type: Schema.Types.ObjectId, required: true, index: true },
    amount: { type: Number, required: true, min: 0 },
    factor_breakdown: { type: factorBreakdownSchema, required: true },
    idempotency_key: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ['ESCROWED', 'COMPLETED', 'REFUNDED', 'DISPUTED', 'SPLIT'],
      default: 'ESCROWED',
      index: true,
    },
    provider_amount: { type: Number, required: false, min: 0 },
    refunded_amount: { type: Number, required: false, min: 0 },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

export const Transaction = mongoose.model<ITransaction>('Transaction', transactionSchema, 'transactions');
