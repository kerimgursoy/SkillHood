import mongoose, { Document, Schema, Types } from 'mongoose';
import { ExchangeType, UserRole } from './types';

export type PreferredExchangeType = 'ANY' | ExchangeType;

export interface IMatchingPreferences {
  wanted_category_ids: Types.ObjectId[];
  wanted_tags: string[];
  preferred_exchange_type: PreferredExchangeType;
  min_provider_rating: number;
  /** In-person listings farther than this are dropped. Unset means no hard cutoff. */
  max_distance_km?: number | null;
}

/** [longitude, latitude]. Coordinates are matching inputs only and are never sent to clients. */
export type LngLat = [number, number];

export interface IUserLocation {
  city: string;
  neighborhood: string;
  coordinates?: LngLat;
}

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
  matching_preferences: IMatchingPreferences;
  location: IUserLocation;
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
    reputation_score: { type: Number, default: 3.5, min: 1, max: 5 },
    reputation_factor: { type: Number, default: 1.24, min: 0.8, max: 1.5 },
    fcm_tokens: { type: [String], default: [] },
    notification_preferences: {
      push_enabled: { type: Boolean, default: true },
      email_enabled: { type: Boolean, default: true },
    },
    matching_preferences: {
      wanted_category_ids: {
        type: [{ type: Schema.Types.ObjectId, ref: 'SkillCategory' }],
        default: [],
      },
      wanted_tags: { type: [String], default: [] },
      preferred_exchange_type: {
        type: String,
        enum: ['ANY', 'LIVE', 'SERVICE'],
        default: 'ANY',
      },
      min_provider_rating: { type: Number, default: 1.0, min: 1, max: 5 },
      max_distance_km: { type: Number, min: 0.5, max: 500 },
    },
    location: {
      city: { type: String, default: '', trim: true, maxlength: 80 },
      neighborhood: { type: String, default: '', trim: true, maxlength: 80 },
      coordinates: {
        type: [Number],
        validate: {
          validator(value: number[] | undefined) {
            if (!value || value.length === 0) return true;
            const [lng, lat] = value;
            return (
              value.length === 2 &&
              lng >= -180 &&
              lng <= 180 &&
              lat >= -90 &&
              lat <= 90
            );
          },
          message: 'coordinates must be [lng, lat]',
        },
      },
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

/** City and neighborhood are public labels. Exact coordinates stay on the server. */
export function publicLocation(location?: Partial<IUserLocation> | null): {
  city: string;
  neighborhood: string;
} {
  return {
    city: location?.city ?? '',
    neighborhood: location?.neighborhood ?? '',
  };
}

export function redactUserCoordinates<T>(user: T): T {
  if (!user || typeof user !== 'object') return user;
  const record = user as T & { location?: Partial<IUserLocation> | null };
  if (!record.location) return user;
  return { ...record, location: publicLocation(record.location) };
}

export const User = mongoose.model<IUser>('User', userSchema);
