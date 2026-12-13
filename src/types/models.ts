export type ExchangeType = 'LIVE' | 'SERVICE';
export type SkillTier = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
export type LiveSessionStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
export type ServiceStatus = 'REQUESTED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'DISPUTED' | 'CANCELLED';

export interface Wallet {
  available_balance: number;
  escrow_balance: number;
  /** Total credits ever received for completed exchanges (kept by the server) */
  lifetime_earned?: number;
}

export interface User {
  _id: string;
  firebase_uid: string;
  username: string;
  email: string;
  bio?: string;
  avatar_url?: string;
  wallet: Wallet;
  reputation_score: number;
  reputation_factor: number;
  notification_preferences?: {
    push_enabled: boolean;
    email_enabled: boolean;
  };
  is_active: boolean;
  created_at: string;
}

export interface SkillCategory {
  _id: string;
  name: string;
  base_skill_value: number;
  demand_factor: number; // Gerçek sistemde arz/talep oranından dinamik gelir
  description: string;
}

export interface SkillListing {
  _id: string;
  user_id: string;
  category_id: string;
  title: string;
  description: string;
  exchange_type: ExchangeType;
  tier_level: SkillTier;
  is_active: boolean;
  created_at: string;
}

export interface ValuationBreakdown {
  base_rate: number;
  skill_value: number;
  demand_factor: number;
  reputation_factor: number;
  total_credits: number;
}

export interface LiveSession {
  _id: string;
  skill_id: string;
  teacher_id: string;
  learner_id: string;
  scheduled_start: string;
  duration_minutes: number;
  agreed_credits: number;
  is_confirmed_by_teacher: boolean;
  is_confirmed_by_learner: boolean;
  status: LiveSessionStatus;
  meeting_url: string;
  /** Listing title, sent by the backend with the session (works even if the listing is hidden later) */
  skill_title?: string;
}

export interface ServiceRequest {
  _id: string;
  skill_id: string;
  requester_id: string;
  provider_id: string;
  description: string;
  deadline: string;
  agreed_credits: number;
  status: ServiceStatus;
  deliverable_notes?: string;
  deliverable_urls: string[];
  skill_title?: string;
}

export interface AvailabilitySlot {
  _id: string;
  user_id: string;
  start_time: string;
  end_time: string;
  is_booked: boolean;
}

export interface Transaction {
  _id: string;
  sender_id: string;
  receiver_id: string;
  exchange_type: ExchangeType;
  reference_exchange_id: string;
  amount: number;
  factor_breakdown: ValuationBreakdown;
  idempotency_key: string;
  status: 'COMPLETED' | 'ESCROWED' | 'REFUNDED' | 'DISPUTED';
  created_at: string;
}

export interface Rating {
  _id: string;
  rater_id: string;
  ratee_id: string;
  exchange_type: ExchangeType;
  exchange_id: string;
  score: number; // 1-5
  decay_weight: number;
  feedback: string;
  created_at: string;
}

export interface PublicReview {
  _id: string;
  score: number;
  tags: string[];
  feedback: string;
  exchange_type: ExchangeType;
  created_at: string;
  rater: { _id: string; username: string; avatar_url?: string } | null;
}

export interface ProviderReviewsData {
  total_ratings: number;
  distribution: Record<1 | 2 | 3 | 4 | 5, number>;
  reviews: PublicReview[];
}

/** In-app notification stored by the backend (new booking, task delivered, payment released...). */
export interface AppNotification {
  _id: string;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  /** Where the notification points, e.g. "/liveexchanges/<id>" or "/serviceexchanges/<id>" */
  action_url: string;
  created_at: string;
}

