import {
  REPUTATION_CONSTANTS,
  calculateAgedScoreFromRatings,
  computeAgingWeight,
  computeEffectiveReputation,
  computeReputationFactor,
} from '../../src/services/ReputationEngineService';

describe('ReputationEngineService (REPU-002)', () => {
  test('returns neutral Bayesian prior score 3.5, factor 1.24, and confidence 0 when user has no ratings', () => {
    const stats = computeEffectiveReputation([]);
    expect(stats.reputation_score).toBe(REPUTATION_CONSTANTS.PRIOR_SCORE);
    expect(stats.reputation_factor).toBe(1.24);
    expect(stats.confidence).toBe(0);
    expect(calculateAgedScoreFromRatings([])).toBe(3.5);
  });

  test('Bayesian smoothing prevents a single rating from swinging reputation to extremes', () => {
    const now = new Date('2026-12-11T00:00:00Z');
    const oneFiveStar = computeEffectiveReputation([{ score: 5, created_at: now }], now);
    // (2 * 3.5 + 5) / (2 + 1) = 4.00 -> factor 1.33
    expect(oneFiveStar.reputation_score).toBe(4.0);
    expect(oneFiveStar.reputation_factor).toBe(1.33);
    expect(oneFiveStar.confidence).toBe(0.33);

    const manyFiveStars = computeEffectiveReputation(
      Array.from({ length: 10 }, () => ({ score: 5, created_at: now })),
      now
    );
    // (2 * 3.5 + 50) / (2 + 10) = 4.75 -> factor 1.46
    expect(manyFiveStars.reputation_score).toBe(4.75);
    expect(manyFiveStars.reputation_factor).toBe(1.46);
    expect(manyFiveStars.confidence).toBe(0.83);
    expect(manyFiveStars.reputation_score).toBeGreaterThan(oneFiveStar.reputation_score);
  });

  test('recent ratings carry higher weight than older ratings (exponential time decay)', () => {
    const now = new Date('2026-12-11T00:00:00Z');
    const recentDate = new Date('2026-12-10T00:00:00Z'); // 1 day old
    const oldDate = new Date('2026-06-11T00:00:00Z'); // ~183 days old

    const recentWeight = computeAgingWeight(recentDate, now);
    const oldWeight = computeAgingWeight(oldDate, now);

    expect(recentWeight).toBeCloseTo(Math.exp(-0.015 * 1), 5);
    expect(oldWeight).toBeCloseTo(Math.exp(-0.015 * 183), 5);
    expect(recentWeight).toBeGreaterThan(oldWeight);

    // Old 1-star rating vs recent 5-star rating still recovers above the neutral prior (3.5)
    const score = calculateAgedScoreFromRatings(
      [
        { score: 1, created_at: oldDate },
        { score: 5, created_at: recentDate },
      ],
      now
    );
    expect(score).toBeGreaterThan(3.85);
    expect(score).toBeLessThan(4.1);
  });

  test('maps boundary scores 1 and 5 to REP_FLOOR (0.8) and REP_CEILING (1.5)', () => {
    expect(computeReputationFactor(1)).toBe(0.8);
    expect(computeReputationFactor(5)).toBe(1.5);
    expect(computeReputationFactor(3)).toBe(1.15);
  });
});
