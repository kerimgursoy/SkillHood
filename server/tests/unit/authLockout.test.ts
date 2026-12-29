import { Request, Response } from 'express';
import { AuthController, resetFailedLoginTrackerForTests } from '../../src/controllers/AuthController';
import { AuditLog, User } from '../../src/models';

function mockReq(email: string, ip: string): Request {
  return {
    body: { email },
    ip,
    socket: { remoteAddress: ip },
  } as unknown as Request;
}

function mockRes() {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: Record<string, unknown> };
}

describe('AuthController.recordFailedLoginAttempt (source-scoped lockout)', () => {
  beforeEach(() => {
    resetFailedLoginTrackerForTests();
    jest.spyOn(User, 'findOne').mockReturnValue({
      select: () => ({ lean: async () => null }),
    } as never);
    jest.spyOn(AuditLog, 'create').mockResolvedValue({} as never);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('locks only the offending (ip, email) pair so strangers cannot lock out the real user', async () => {
    const next = jest.fn();

    for (let i = 0; i < 4; i++) {
      const res = mockRes();
      await AuthController.recordFailedLoginAttempt(mockReq('alice@skillhood.app', '10.0.0.1'), res, next);
      expect(res.statusCode).toBe(200);
      expect(res.body.locked).toBe(false);
    }

    const attackerBlocked = mockRes();
    await AuthController.recordFailedLoginAttempt(mockReq('alice@skillhood.app', '10.0.0.1'), attackerBlocked, next);
    expect(attackerBlocked.statusCode).toBe(423);

    // Legitimate user on another IP is NOT locked out
    const realUserAttempt = mockRes();
    await AuthController.recordFailedLoginAttempt(mockReq('alice@skillhood.app', '192.168.1.50'), realUserAttempt, next);
    expect(realUserAttempt.statusCode).toBe(200);
    expect(realUserAttempt.body.locked).toBe(false);
    expect(realUserAttempt.body.attempts_remaining).toBe(4);
    expect(next).not.toHaveBeenCalled();
  });

  test('returns identical responses for existing and nonexistent emails (no enumeration)', async () => {
    const next = jest.fn();

    // Existing email
    jest.spyOn(User, 'findOne').mockReturnValue({
      select: () => ({ lean: async () => ({ _id: 'u1' }) }),
    } as never);
    const existingRes = mockRes();
    await AuthController.recordFailedLoginAttempt(mockReq('real@skillhood.app', '10.0.0.2'), existingRes, next);

    // Nonexistent email
    jest.spyOn(User, 'findOne').mockReturnValue({
      select: () => ({ lean: async () => null }),
    } as never);
    const fakeRes = mockRes();
    await AuthController.recordFailedLoginAttempt(mockReq('nope@skillhood.app', '10.0.0.2'), fakeRes, next);

    expect(existingRes.statusCode).toBe(fakeRes.statusCode);
    expect(existingRes.body).toEqual(fakeRes.body);
  });
});
