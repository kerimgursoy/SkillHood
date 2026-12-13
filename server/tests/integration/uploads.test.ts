import request from 'supertest';
import fs from 'fs';
import path from 'path';
import { createApp } from '../../src/app';
import { ServiceRequest, SkillCategory, SkillListing } from '../../src/models';
import { AVATARS_DIR, DELIVERABLES_DIR } from '../../src/controllers/UploadController';
import { FirebaseService } from '../../src/services/FirebaseService';
import { clearTestDb, mockFirebaseService, setupTestDb, teardownTestDb } from './setup';

const app = createApp();

// Valid 1x1 transparent PNG in base64
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('Integration: Avatar & Deliverable File Uploads', () => {
  const createdFiles: string[] = [];

  beforeAll(async () => {
    await setupTestDb();
  });

  beforeEach(async () => {
    await clearTestDb();
    mockFirebaseService();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    for (const f of createdFiles.splice(0)) {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  afterAll(async () => {
    await teardownTestDb();
  });

  test('User can upload and replace a profile picture; unsupported types are rejected', async () => {
    const reg = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_avatar', email: 'alice@skillhood.app' });
    expect(reg.status).toBe(201);

    const bad = await request(app)
      .post('/api/uploads/avatar')
      .set('Authorization', 'Bearer token-alice')
      .send({
        filename: 'evil.svg',
        mime_type: 'image/svg+xml',
        data_base64: Buffer.from('<svg></svg>').toString('base64'),
      });
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .post('/api/uploads/avatar')
      .set('Authorization', 'Bearer token-alice')
      .send({
        filename: 'me.png',
        mime_type: 'image/png',
        data_base64: TINY_PNG_BASE64,
      });
    expect(ok.status).toBe(200);
    expect(ok.body.avatar_url).toMatch(/\/uploads\/avatars\/.+\.png$/);
    const savedName = path.basename(ok.body.avatar_url);
    createdFiles.push(path.join(AVATARS_DIR, savedName));

    // Static file is served with cross-origin resource policy header
    const fetchRes = await request(app).get(`/uploads/avatars/${savedName}`);
    expect(fetchRes.status).toBe(200);
    expect(fetchRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  test('Only the service provider can upload deliverable files, and requester sees it', async () => {
    const aliceRes = await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-alice')
      .send({ username: 'alice_prov', email: 'alice@skillhood.app' });
    await request(app)
      .post('/api/auth/register')
      .set('Authorization', 'Bearer token-bob')
      .send({ username: 'bob_req', email: 'bob@skillhood.app' });

    const cat = await SkillCategory.create({ name: 'Design', base_skill_value: 1.4 });
    const listing = await SkillListing.create({
      user_id: aliceRes.body.user._id,
      category_id: cat._id,
      title: 'UI Review',
      description: 'Detailed review of screens and layout.',
      exchange_type: 'SERVICE',
      tier_level: 'BEGINNER',
      is_active: true,
    });

    const srRes = await request(app)
      .post('/api/serviceexchanges')
      .set('Authorization', 'Bearer token-bob')
      .send({
        skill_id: listing._id.toString(),
        description: 'Please review my onboarding flow screens.',
        duration_minutes: 60,
      });
    expect(srRes.status).toBe(201);
    const serviceId = srRes.body.service_request._id;

    // Cannot upload while still REQUESTED
    const tooEarly = await request(app)
      .post(`/api/uploads/deliverable/${serviceId}`)
      .set('Authorization', 'Bearer token-alice')
      .send({
        filename: 'notes.txt',
        mime_type: 'text/plain',
        data_base64: Buffer.from('hello').toString('base64'),
      });
    expect(tooEarly.status).toBe(409);

    // Accept and start work
    await request(app)
      .put(`/api/serviceexchanges/${serviceId}/status`)
      .set('Authorization', 'Bearer token-alice')
      .send({ status: 'ACCEPTED' });
    await request(app)
      .put(`/api/serviceexchanges/${serviceId}/status`)
      .set('Authorization', 'Bearer token-alice')
      .send({ status: 'IN_PROGRESS' });

    // Requester cannot upload deliverable
    const asReq = await request(app)
      .post(`/api/uploads/deliverable/${serviceId}`)
      .set('Authorization', 'Bearer token-bob')
      .send({
        filename: 'notes.txt',
        mime_type: 'text/plain',
        data_base64: Buffer.from('hello').toString('base64'),
      });
    expect(asReq.status).toBe(403);

    // Provider uploads a text deliverable -> attached to deliverable_urls
    const up = await request(app)
      .post(`/api/uploads/deliverable/${serviceId}`)
      .set('Authorization', 'Bearer token-alice')
      .send({
        filename: 'review notes.txt',
        mime_type: 'text/plain',
        data_base64: Buffer.from('Accessibility notes').toString('base64'),
      });
    expect(up.status).toBe(201);
    expect(up.body.url).toMatch(/\/uploads\/deliverables\/review-notes--[a-f0-9]+\.txt$/);
    createdFiles.push(path.join(DELIVERABLES_DIR, path.basename(up.body.url)));

    const saved = await ServiceRequest.findById(serviceId).lean();
    expect(saved?.deliverable_urls).toContain(up.body.url);
  });

  test('Uses Firebase Storage when enabled and removes previous cloud avatar on replace', async () => {
    process.env.FORCE_FIREBASE_STORAGE = 'true';
    try {
      const uploadSpy = jest
        .spyOn(FirebaseService, 'uploadFile')
        .mockResolvedValueOnce(
          'https://firebasestorage.googleapis.com/v0/b/skillhood-test.firebasestorage.app/o/avatars%2Fu1%2Ffirst.png?alt=media&token=tok1'
        )
        .mockResolvedValueOnce(
          'https://firebasestorage.googleapis.com/v0/b/skillhood-test.firebasestorage.app/o/avatars%2Fu1%2Fsecond.png?alt=media&token=tok2'
        );
      const deleteSpy = jest.spyOn(FirebaseService, 'deleteFileByUrl').mockResolvedValue(undefined);

      await request(app)
        .post('/api/auth/register')
        .set('Authorization', 'Bearer token-alice')
        .send({ username: 'alice_cloud', email: 'alice_cloud@skillhood.app' });

      const first = await request(app)
        .post('/api/uploads/avatar')
        .set('Authorization', 'Bearer token-alice')
        .send({ filename: 'a.png', mime_type: 'image/png', data_base64: TINY_PNG_BASE64 });
      expect(first.status).toBe(200);
      expect(first.body.avatar_url).toContain('firebasestorage.googleapis.com');
      expect(uploadSpy).toHaveBeenCalledTimes(1);

      const second = await request(app)
        .post('/api/uploads/avatar')
        .set('Authorization', 'Bearer token-alice')
        .send({ filename: 'b.png', mime_type: 'image/png', data_base64: TINY_PNG_BASE64 });
      expect(second.status).toBe(200);
      expect(second.body.avatar_url).toContain('second.png');
      expect(deleteSpy).toHaveBeenCalledWith(first.body.avatar_url);
    } finally {
      delete process.env.FORCE_FIREBASE_STORAGE;
    }
  });
});
