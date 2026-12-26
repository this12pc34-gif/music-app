import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';

let app;

test.before(async () => {
  process.env.NODE_ENV = 'test';
  app = await createApp({ dbPath: ':memory:' });
});

test('GET /health and /ready return 200', async () => {
  const h = await request(app).get('/health');
  assert.equal(h.status, 200);
  assert.equal(h.body.status, 'ok');

  const r = await request(app).get('/ready');
  assert.equal(r.status, 200);
  assert.equal(r.body.status, 'ready');
});

test('GET /api/songs paginates results and uses cache (MISS -> HIT)', async () => {
  const first = await request(app).get('/api/songs?page=1&limit=6');
  assert.equal(first.status, 200);
  assert.equal(first.headers['x-cache'], 'MISS');
  assert.equal(first.body.data.length, 6);
  assert.ok(first.body.pagination.total >= 120);
  assert.ok(first.body.pagination.totalPages >= 20);
  assert.equal(first.body.pagination.hasNext, true);

  const second = await request(app).get('/api/songs?page=1&limit=6');
  assert.equal(second.status, 200);
  assert.equal(second.headers['x-cache'], 'HIT');

  const searchRes = await request(app).get('/api/songs?q=Golmaal');
  assert.equal(searchRes.status, 200);
  assert.ok(searchRes.body.data.some((s) => s.title.includes('Golmaal 5 Title Track')));
});

test('Brotli compression is enabled when Accept-Encoding includes br', async () => {
  const res = await request(app)
    .get('/api/songs?page=2&limit=6')
    .set('Accept-Encoding', 'br');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-encoding'], 'br');
});

test('SQL injection payload is safely parameterized', async () => {
  const res = await request(app).get("/api/songs?q=' OR 1=1 --");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 0);
});

test('Argon2id login issues httpOnly cookie and enforces RBAC', async () => {
  const listenerAgent = request.agent(app);
  const loginRes = await listenerAgent
    .post('/api/auth/login')
    .send({ email: 'listener@livemusicmoment.app', password: 'ListenerPass123!' });

  assert.equal(loginRes.status, 200);
  assert.equal(loginRes.body.user.role, 'listener');
  const cookies = loginRes.headers['set-cookie'];
  assert.ok(cookies && cookies.some((c) => c.includes('HttpOnly') && c.includes('SameSite=Lax')));

  // Listener cannot access admin metrics
  const forbidden = await listenerAgent.get('/api/admin/metrics');
  assert.equal(forbidden.status, 403);

  // Admin can access p95 metrics
  const adminAgent = request.agent(app);
  const adminLogin = await adminAgent
    .post('/api/auth/login')
    .send({ email: 'admin@livemusicmoment.app', password: 'AdminPass123!' });
  assert.equal(adminLogin.status, 200);

  const metricsRes = await adminAgent.get('/api/admin/metrics');
  assert.equal(metricsRes.status, 200);
  assert.equal(typeof metricsRes.body.latency.p95Ms, 'number');
});

test('Idempotency-Key prevents duplicate playlist creation', async () => {
  const agent = request.agent(app);
  await agent
    .post('/api/auth/login')
    .send({ email: 'listener@livemusicmoment.app', password: 'ListenerPass123!' });

  const key = 'test-idem-key-12345';
  const first = await agent
    .post('/api/playlists')
    .set('Idempotency-Key', key)
    .send({ name: 'Monsoon Drive' });
  assert.equal(first.status, 201);

  const replay = await agent
    .post('/api/playlists')
    .set('Idempotency-Key', key)
    .send({ name: 'Monsoon Drive' });
  assert.equal(replay.status, 201);
  assert.equal(replay.headers['x-idempotency-replayed'], 'true');
  assert.equal(replay.body.playlist.id, first.body.playlist.id);
});

test('Downloads enqueue background job and return 202', async () => {
  const agent = request.agent(app);
  await agent
    .post('/api/auth/login')
    .send({ email: 'listener@livemusicmoment.app', password: 'ListenerPass123!' });

  const res = await agent.post('/api/downloads').send({ songId: 1 });
  assert.equal(res.status, 202);
  assert.equal(res.body.queued, true);
  assert.ok(res.body.jobId);
});

test('Circuit breaker opens on repeated upstream failures and serves fallback', async () => {
  for (let i = 0; i < 3; i += 1) {
    const res = await request(app).get('/api/songs/1/lyrics?simulateFailure=1');
    assert.equal(res.status, 200);
    assert.equal(res.body.degraded, true);
  }
  const openRes = await request(app).get('/api/songs/1/lyrics');
  assert.equal(openRes.status, 200);
  assert.equal(openRes.body.circuitState, 'OPEN');
});

test('Prometheus /metrics exposes p95 latency gauge', async () => {
  const res = await request(app).get('/metrics');
  assert.equal(res.status, 200);
  assert.match(res.text, /http_request_duration_p95_ms/);
});

test('GET /api/songs/:id/stream supports full and 206 Partial Content Range requests', async () => {
  const full = await request(app).get('/api/songs/1/stream');
  assert.equal(full.status, 200);
  assert.equal(full.headers['accept-ranges'], 'bytes');
  assert.match(full.headers['content-type'], /^audio\/(wav|mpeg)/);

  const partial = await request(app)
    .get('/api/songs/1/stream')
    .set('Range', 'bytes=0-1023');
  assert.equal(partial.status, 206);
  assert.match(partial.headers['content-range'], /^bytes 0-1023\//);
  assert.equal(partial.headers['content-length'], '1024');
});
