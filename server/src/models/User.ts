import mongoose, { Document, Schema } from 'mongoose';
import { UserRole } from './types';

export interface IWallet {
  available_balance: number;
  escrow_balance: number;
  lifetime_earned: number;
}

export interface IUser extends Document {
  firebase_uid: string;
  username: string;
  email: string;
  bio: string;
  avatar_url: string;
  wallet: IWallet;
  reputation_score: number;
  reputation_factor: number;
  fcm_tokens: string[];
  notification_preferences: {
    push_enabled: boolean;
    email_enabled: boolean;
  };
  consent: {
    kvkk_accepted: boolean;
    gdpr_accepted: boolean;
    marketing_opt_in: boolean;
    accepted_at: Date | null;
  };
  role: UserRole;
  is_active: boolean;
  failed_login_attempts: number;
  lockout_until: Date | null;
  last_login_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

const walletSchema = new Schema<IWallet>(
  {
    available_balance: { type: Number, required: true, default: 100.0, min: 0 },
    escrow_balance: { type: Number, required: true, default: 0.0, min: 0 },
    lifetime_earned: { type: Number, required: true, default: 0.0, min: 0 },
  },
  { _id: false }
);

const userSchema = new Schema<IUser>(
  {
    firebase_uid: { type: String, required: true, unique: true, index: true },
    username: { type: String, required: true, unique: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    bio: { type: String, default: '' },
    avatar_url: { type: String, default: '' },
    wallet: { type: walletSchema, default: () => ({ available_balance: 100.0, escrow_balance: 0.0, lifetime_earned: 0.0 }) },
    reputation_score: { type: Number, default: 4.0, min: 1, max: 5 },
    reputation_factor: { type: Number, default: 1.33, min: 0.8, max: 1.5 },
    fcm_tokens: { type: [String], default: [] },
    notification_preferences: {
      push_enabled: { type: Boolean, default: true },
      email_enabled: { type: Boolean, default: true },
    },
    consent: {
      kvkk_accepted: { type: Boolean, default: true },
      gdpr_accepted: { type: Boolean, default: true },
      marketing_opt_in: { type: Boolean, default: false },
      accepted_at: { type: Date, default: () => new Date() },
    },
    role: { type: String, enum: ['USER', 'MODERATOR', 'ADMIN'], default: 'USER' },
    is_active: { type: Boolean, default: true },
    failed_login_attempts: { type: Number, default: 0 },
    lockout_until: { type: Date, default: null },
    last_login_at: { type: Date, default: null },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

export const User = mongoose.model<IUser>('User', userSchema);
