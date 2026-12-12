import { Rating, SkillTier, ValuationBreakdown } from '../types/models';

export const ENGINE_CONSTANTS = {
  BASE_RATE: 10.0,
  DEMAND_CEILING: 2.5,
  DEMAND_FLOOR: 0.5,
  REP_CEILING: 1.5,
  REP_FLOOR: 0.8,
  DECAY_LAMBDA: 0.015,
};

// Must stay identical to TIER_MULTIPLIERS in server/src/services/CreditEngineService.ts
export const TIER_MULTIPLIERS: Record<SkillTier, number> = {
  BEGINNER: 1.0,
  INTERMEDIATE: 1.25,
  ADVANCED: 1.5,
};

export const getTierMultiplier = (tier: SkillTier): number => TIER_MULTIPLIERS[tier] ?? 1.0;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

const round2 = (value: number): number => Math.round(value * 100) / 100;

/** Zaman aşımı (aging) ağırlığı: e^(-lambda * gün) */
export function computeAgingWeight(createdAt: string, now = new Date()): number {
  const diffMs = Math.max(0, now.getTime() - new Date(createdAt).getTime());
  const daysElapsed = diffMs / (1000 * 60 * 60 * 24);
  return Math.exp(-ENGINE_CONSTANTS.DECAY_LAMBDA * daysElapsed);
}

/** Yaşlandırma ağırlıklı itibar puanı (1-5) */
export function calculateAgedScore(ratings: Rating[]): number {
  if (ratings.length === 0) return 4.0; // Yeni kullanıcı başlangıç puanı

  let weightedSum = 0;
  let totalWeight = 0;

  for (const r of ratings) {
    const weight = computeAgingWeight(r.created_at);
    weightedSum += r.score * weight;
    totalWeight += weight;
  }

  return totalWeight === 0 ? 4.0 : round2(weightedSum / totalWeight);
}

/** 1-5 arası puanı [0.8, 1.5] aralığındaki ReputationFactor'a dönüştürür */
export function computeReputationFactor(agedScore: number): number {
  const normalized = (agedScore - 1) / 4; // 0..1
  const raw =
    ENGINE_CONSTANTS.REP_FLOOR +
    normalized * (ENGINE_CONSTANTS.REP_CEILING - ENGINE_CONSTANTS.REP_FLOOR);
  return round2(clamp(raw, ENGINE_CONSTANTS.REP_FLOOR, ENGINE_CONSTANTS.REP_CEILING));
}

/** BaseRate × SkillValue × DemandFactor × ReputationFactor */
export function calculateCreditValuation(
  skillValue: number,
  rawDemandFactor: number,
  rawReputationFactor: number
): ValuationBreakdown {
  const base_rate = ENGINE_CONSTANTS.BASE_RATE;
  const demand_factor = round2(
    clamp(rawDemandFactor, ENGINE_CONSTANTS.DEMAND_FLOOR, ENGINE_CONSTANTS.DEMAND_CEILING)
  );
  const reputation_factor = round2(
    clamp(rawReputationFactor, ENGINE_CONSTANTS.REP_FLOOR, ENGINE_CONSTANTS.REP_CEILING)
  );
  // Round skill value BEFORE multiplying, exactly like the server does; otherwise
  // e.g. 1.3 x 1.25 = 1.625 vs 1.63 gives a total that is off by a few hundredths.
  const skill_value = round2(skillValue);
  const total_credits = round2(base_rate * skill_value * demand_factor * reputation_factor);

  return {
    base_rate,
    skill_value,
    demand_factor,
    reputation_factor,
    total_credits,
  };
}