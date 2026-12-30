const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('network failures and temporary server errors keep the admin session; invalid sessions still redirect', async (t) => {
  const saved = { fetch: global.fetch, localStorage: global.localStorage, window: global.window, error: console.error };
  t.after(() => { global.fetch = saved.fetch; global.localStorage = saved.localStorage; global.window = saved.window; console.error = saved.error; });
  const store = new Map([['token', 'valid-token'], ['user', 'admin']]);
  const redirects = [];
  global.localStorage = { getItem: (key) => store.get(key), removeItem: (key) => store.delete(key) };
  global.window = { location: { pathname: '/dashboard', replace: (url) => redirects.push(url) } };
  console.error = () => {};
  const source = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/api.js'), 'utf8').replace('import.meta.env.VITE_API_BASE_URL', 'undefined');
  const { adminApi } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
  global.fetch = async () => { throw new TypeError('Network request failed'); };
  await assert.rejects(adminApi.getAllBuses());
  assert.equal(store.get('token'), 'valid-token');
  global.fetch = async () => ({ ok: false, status: 503, json: async () => ({ message: 'Unable to verify admin session. Please try again.' }) });
  await assert.rejects(adminApi.getAllBuses());
  assert.equal(store.get('token'), 'valid-token');
  assert.deepEqual(redirects, []);
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Invalid or expired token.' }) });
  await assert.rejects(adminApi.getAllBuses());
  assert.equal(store.has('token'), false);
  assert.deepEqual(redirects, ['/login?session=expired']);
});
