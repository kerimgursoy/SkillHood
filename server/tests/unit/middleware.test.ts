import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { createApp } from '../../src/app';
import { errorHandler } from '../../src/middleware/errorHandler';
import { objectIdSchema, validateRequest } from '../../src/middleware/validateRequest';

describe('Middleware: validateRequest & errorHandler (API-001, API-003)', () => {
  const app = express();
  app.use(express.json());

  app.post(
    '/test/:id',
    validateRequest({
      params: z.object({ id: objectIdSchema }),
      body: z.object({
        title: z.string().min(4),
        rating: z.number().int().min(1).max(5),
      }),
    }),
    (_req, res) => {
      res.status(200).json({ ok: true });
    }
  );

  app.get('/boom', () => {
    throw new Error('Sensitive internal DB connection string leaked here');
  });

  app.use(errorHandler);

  test('API-001: rejects invalid ObjectId and out-of-range fields with 400 and field errors', async () => {
    const res = await request(app)
      .post('/test/not-an-object-id')
      .send({ title: 'ab', rating: 99 });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(3);
  });

  test('Security: blocks MongoDB operator injection ($ne, $gt) before controller runs', async () => {
    const res = await request(app)
      .post('/test/507f1f77bcf86cd799439011')
      .send({ title: { $ne: '' }, rating: 5 });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('Disallowed query operator');
  });

  test('API-003: errorHandler hides internal stack traces and messages on unhandled 500 errors', async () => {
    const res = await request(app).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(JSON.stringify(res.body)).not.toContain('Sensitive internal DB');
  });

  test('API-003: app enforces CORS whitelist, serves /health, and returns 404 JSON on unknown routes', async () => {
    const fullApp = createApp();

    const health = await request(fullApp).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const notFound = await request(fullApp).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('NOT_FOUND');

    const allowedCors = await request(fullApp)
      .get('/health')
      .set('Origin', 'http://localhost:8081');
    expect(allowedCors.status).toBe(200);
    expect(allowedCors.headers['access-control-allow-origin']).toBe('http://localhost:8081');

    const blockedCors = await request(fullApp)
      .get('/health')
      .set('Origin', 'https://evil-site.example');
    expect(blockedCors.status).toBe(403);
  });
});
