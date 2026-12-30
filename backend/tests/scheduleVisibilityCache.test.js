const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { cacheJsonResponse, clearJsonResponseCache } = require('../middlewares/jsonResponseCache');

const response = () => Object.assign(new EventEmitter(), {
  statusCode: 200, headers: {},
  set(key, value) { this.headers[key] = value; return this; },
  status(code) { this.statusCode = code; return this; },
  json(body) { this.body = body; return this; },
});

test('turning a trip Off invalidates an older in-flight snapshot without replacing a newer cache entry', async () => {
  clearJsonResponseCache();
  const middleware = cacheJsonResponse({ ttlMs: 5000, sharedCache: false });
  const request = { originalUrl: '/scheduled-trips' };
  const old = response();
  await middleware(request, old, () => {});
  clearJsonResponseCache();
  const fresh = response();
  await middleware(request, fresh, () => {});
  old.json({ trips: ['trip-now-off'] });
  const follower = response();
  const waiting = middleware(request, follower, () => assert.fail('The newer request should still be coalesced.'));
  fresh.json({ trips: [] });
  await waiting;
  assert.deepEqual(follower.body, { trips: [] });
  const cached = response();
  await middleware(request, cached, () => assert.fail('The new cache entry should be reused.'));
  assert.deepEqual(cached.body, { trips: [] });
  assert.equal(cached.headers['Cache-Control'], 'no-store');
  assert.equal(old.headers['Cache-Control'], 'no-store');
  clearJsonResponseCache();
});
