import { isValidServiceTransition } from '../../src/controllers/ServiceExchangeController';

describe('Service Exchange Status Transitions (SERV-002)', () => {
  test('allows valid forward progression REQUESTED -> ACCEPTED -> IN_PROGRESS -> COMPLETED', () => {
    expect(isValidServiceTransition('REQUESTED', 'ACCEPTED')).toBe(true);
    expect(isValidServiceTransition('ACCEPTED', 'IN_PROGRESS')).toBe(true);
    expect(isValidServiceTransition('IN_PROGRESS', 'COMPLETED')).toBe(true);
  });

  test('rejects invalid state jumps and backward transitions', () => {
    expect(isValidServiceTransition('REQUESTED', 'COMPLETED')).toBe(false);
    expect(isValidServiceTransition('REQUESTED', 'IN_PROGRESS')).toBe(false);
    expect(isValidServiceTransition('ACCEPTED', 'COMPLETED')).toBe(false);
    expect(isValidServiceTransition('COMPLETED', 'IN_PROGRESS')).toBe(false);
    expect(isValidServiceTransition('DISPUTED', 'COMPLETED')).toBe(false);
    // CANCELLED is final, and cannot be reached through a plain status update
    expect(isValidServiceTransition('CANCELLED', 'ACCEPTED')).toBe(false);
    expect(isValidServiceTransition('REQUESTED', 'CANCELLED')).toBe(false);
  });
});
