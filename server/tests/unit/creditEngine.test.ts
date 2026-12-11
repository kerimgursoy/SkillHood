import {
  CREDIT_CONSTANTS,
  calculateCreditValuation,
  computeDemandFactor,
  getTierMultiplier,
} from '../../src/services/CreditEngineService';

describe('CreditEngineService (CRED-001, CRED-002)', () => {
  test('CRED-001: calculates BaseRate * SkillValue * DemandFactor * ReputationFactor accurately', () => {
    // 10 * 1.3 * 1.2 * 1.47 = 22.932 -> 22.93
    const breakdown = calculateCreditValuation(1.3, 1.2, 1.47, 60);
    expect(breakdown).toEqual({
      base_rate: 10,
      skill_value: 1.3,
      demand_factor: 1.2,
      reputation_factor: 1.47,
      total_credits: 22.93,
    });
  });

  test('CRED-001: scales proportionally with duration_minutes and rounds consistently', () => {
    const halfHour = calculateCreditValuation(1.6, 1.0, 1.0, 30);
    expect(halfHour.total_credits).toBe(8.0);

    const ninetyMins = calculateCreditValuation(1.0, 1.25, 1.33, 90);
    // 10 * 1.0 * 1.25 * 1.33 * 1.5 = 24.9375 -> 24.94
    expect(ninetyMins.total_credits).toBe(24.94);
  });

  test('CRED-001: maps skill tiers to expected multipliers', () => {
    expect(getTierMultiplier('BEGINNER')).toBe(1.0);
    expect(getTierMultiplier('INTERMEDIATE')).toBe(1.25);
    expect(getTierMultiplier('ADVANCED')).toBe(1.5);
  });

  test('CRED-002: demand factor increases with high demand and decreases with high supply, respecting bounds', () => {
    const highDemand = computeDemandFactor(6, 2); // 3.0 -> capped at 2.5
    const balanced = computeDemandFactor(3, 3); // 1.0
    const lowDemand = computeDemandFactor(1, 5); // 0.2 -> floored at 0.5

    expect(highDemand).toBe(CREDIT_CONSTANTS.DEMAND_CEILING);
    expect(balanced).toBe(1.0);
    expect(lowDemand).toBe(CREDIT_CONSTANTS.DEMAND_FLOOR);
    expect(highDemand).toBeGreaterThan(balanced);
    expect(balanced).toBeGreaterThan(lowDemand);
  });

  test('CRED-002: handles zero providers safely without NaN or Infinity', () => {
    expect(computeDemandFactor(4, 0)).toBe(CREDIT_CONSTANTS.DEMAND_CEILING);
    expect(computeDemandFactor(0, 0)).toBe(1.0);
  });

  test('CRED-002: clamps extreme reputation and demand inputs to configured caps and floors', () => {
    const extremeHigh = calculateCreditValuation(1.0, 99, 99);
    expect(extremeHigh.demand_factor).toBe(CREDIT_CONSTANTS.DEMAND_CEILING);
    expect(extremeHigh.reputation_factor).toBe(CREDIT_CONSTANTS.REP_CEILING);

    const extremeLow = calculateCreditValuation(1.0, -5, 0.1);
    expect(extremeLow.demand_factor).toBe(CREDIT_CONSTANTS.DEMAND_FLOOR);
    expect(extremeLow.reputation_factor).toBe(CREDIT_CONSTANTS.REP_FLOOR);
  });
});
