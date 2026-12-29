import mongoose, { Document, Schema, Types } from 'mongoose';

export type AuditAction =
  | 'DATA_EXPORT'
  | 'ACCOUNT_ERASURE'
  | 'DISPUTE_RAISED'
  | 'AUTH_LOCKOUT'
  | 'SERVICE_WITHDRAWN'
  | 'SERVICE_DECLINED'
  | 'DISPUTE_RESOLVED'
  | 'LIVE_AUTO_SETTLED';

export interface IAuditLog extends Document {
  user_id: Types.ObjectId;
  action: AuditAction;
  metadata: Record<string, unknown>;
  created_at: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: {
      type: String,
      enum: [
        'DATA_EXPORT',
        'ACCOUNT_ERASURE',
        'DISPUTE_RAISED',
        'AUTH_LOCKOUT',
        'SERVICE_WITHDRAWN',
        'SERVICE_DECLINED',
        'DISPUTE_RESOLVED',
        'LIVE_AUTO_SETTLED',
      ],
      required: true,
    },
    metadata: { type: Schema.Types.Mixed, default: {} },
    created_at: { type: Date, default: () => new Date(), index: true },
  },
  { timestamps: false }
);

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema, 'audit_logs');
