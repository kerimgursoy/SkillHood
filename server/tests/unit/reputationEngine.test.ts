import {
  REPUTATION_CONSTANTS,
  calculateAgedScoreFromRatings,
  computeAgingWeight,
  computeReputationFactor,
} from '../../src/services/ReputationEngineService';

describe('ReputationEngineService (REPU-002)', () => {
  test('returns default score 4.0 and factor 1.33 when user has no ratings', () => {
    const score = calculateAgedScoreFromRatings([]);
    expect(score).toBe(REPUTATION_CONSTANTS.DEFAULT_SCORE);
    expect(computeReputationFactor(score)).toBe(1.33);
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

    // Old 1-star rating vs recent 5-star rating should skew strongly toward 5
    const score = calculateAgedScoreFromRatings(
      [
        { score: 1, created_at: oldDate },
        { score: 5, created_at: recentDate },
      ],
      now
    );
    expect(score).toBeGreaterThan(4.5);
  });

  test('maps boundary scores 1 and 5 to REP_FLOOR (0.8) and REP_CEILING (1.5)', () => {
    expect(computeReputationFactor(1)).toBe(0.8);
    expect(computeReputationFactor(5)).toBe(1.5);
    expect(computeReputationFactor(3)).toBe(1.15);
  });
});
