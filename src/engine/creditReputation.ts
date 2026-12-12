import { SkillTier, ValuationBreakdown } from '../types/models';

export const ENGINE_CONSTANTS = {
  BASE_RATE: 10.0,
  DEMAND_CEILING: 2.5,
  DEMAND_FLOOR: 0.5,
  REP_CEILING: 1.5,
  REP_FLOOR: 0.8,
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