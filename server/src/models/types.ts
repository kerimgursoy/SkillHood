export type ExchangeType = 'LIVE' | 'SERVICE';
export type DeliveryMode = 'ONLINE' | 'IN_PERSON' | 'EITHER';
export type SkillTier = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
/** DISPUTED freezes escrow; RESOLVED means a moderator decided where the credits went. */
export type LiveSessionStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'DISPUTED' | 'RESOLVED';
export type ServiceStatus = 'REQUESTED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'DISPUTED' | 'CANCELLED' | 'RESOLVED';
/** SPLIT: a moderator divided a disputed escrow between both sides. */
export type TransactionStatus = 'ESCROWED' | 'COMPLETED' | 'REFUNDED' | 'DISPUTED' | 'SPLIT';
export type DisputeOutcome = 'REFUND_REQUESTER' | 'PAY_PROVIDER' | 'SPLIT';
export type UserRole = 'USER' | 'MODERATOR' | 'ADMIN';

export interface ValuationBreakdown {
  base_rate: number;
  skill_value: number;
  demand_factor: number;
  reputation_factor: number;
  total_credits: number;
}
