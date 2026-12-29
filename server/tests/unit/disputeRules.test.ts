import { splitDisputedAmount } from '../../src/services/CreditEngineService';
import {
  DISPUTE_CONSTANTS,
  decideStaleSessionOutcome,
  liveSessionSettleDeadline,
} from '../../src/services/DisputeService';

describe('Unit: dispute settlement rules', () => {
  test('PAY_PROVIDER / REFUND_REQUESTER move the whole amount one way', () => {
    expect(splitDisputedAmount(37.5, 'PAY_PROVIDER')).toEqual({ provider_credits: 37.5, requester_credits: 0 });
    expect(splitDisputedAmount(37.5, 'REFUND_REQUESTER')).toEqual({ provider_credits: 0, requester_credits: 37.5 });
  });

  test('SPLIT always adds back up to the escrowed amount (no rounding leaks)', () => {
    for (const amount of [10, 16.25, 33.33, 0.01, 99.99]) {
      for (const pct of [1, 33, 50, 67, 99]) {
        const { provider_credits, requester_credits } = splitDisputedAmount(amount, 'SPLIT', pct);
        expect(Math.round((provider_credits + requester_credits) * 100)).toBe(Math.round(amount * 100));
        expect(provider_credits).toBeGreaterThanOrEqual(0);
        expect(requester_credits).toBeGreaterThanOrEqual(0);
      }
    }
    expect(splitDisputedAmount(33.33, 'SPLIT', 50)).toEqual({ provider_credits: 16.67, requester_credits: 16.66 });
  });

  test('SPLIT rejects missing or out-of-range percentages', () => {
    expect(() => splitDisputedAmount(10, 'SPLIT')).toThrow();
    expect(() => splitDisputedAmount(10, 'SPLIT', 0)).toThrow();
    expect(() => splitDisputedAmount(10, 'SPLIT', 100)).toThrow();
  });

  test('stale session: any confirmation pays the teacher, none refunds the learner', () => {
    expect(decideStaleSessionOutcome({ is_confirmed_by_teacher: true, is_confirmed_by_learner: false })).toBe('PAY_TEACHER');
    expect(decideStaleSessionOutcome({ is_confirmed_by_teacher: false, is_confirmed_by_learner: true })).toBe('PAY_TEACHER');
    expect(decideStaleSessionOutcome({ is_confirmed_by_teacher: false, is_confirmed_by_learner: false })).toBe('REFUND_LEARNER');
  });

  test('settle deadline = session end + grace period', () => {
    const start = new Date('2027-01-10T14:00:00Z');
    const deadline = liveSessionSettleDeadline({ scheduled_start: start, duration_minutes: 90 });
    const expected = start.getTime() + 90 * 60_000 + DISPUTE_CONSTANTS.LIVE_SETTLE_GRACE_HOURS * 3_600_000;
    expect(deadline.getTime()).toBe(expected);
  });
});
