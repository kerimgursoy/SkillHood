export type ExchangeType = 'LIVE' | 'SERVICE';
export type SkillTier = 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
export type LiveSessionStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
export type ServiceStatus = 'REQUESTED' | 'ACCEPTED' | 'IN_PROGRESS' | 'COMPLETED' | 'DISPUTED' | 'CANCELLED';
export type TransactionStatus = 'ESCROWED' | 'COMPLETED' | 'REFUNDED' | 'DISPUTED';
export type UserRole = 'USER' | 'MODERATOR' | 'ADMIN';

export interface ValuationBreakdown {
  base_rate: number;
  skill_value: number;
  demand_factor: number;
  reputation_factor: number;
  total_credits: number;
}
