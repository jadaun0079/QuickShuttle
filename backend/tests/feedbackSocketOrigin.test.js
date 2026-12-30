const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../../frontend/src/lib/socket.js'), 'utf8')
  .replace("import { io } from 'socket.io-client';", '')
  .replaceAll('import.meta.env', 'env').replace('export default socket;', 'result.url = url;');
const resolve = (env) => {
  const result = {};
  const code = source.replace('const socket = io(SOCKET_URL, {', 'const url = SOCKET_URL; const socket = io(SOCKET_URL, {');
  vm.runInNewContext(code, { env, result, io: () => ({ connect() {}, io: { on() {} } }), localStorage: { getItem() {} }, window: { location: { origin: 'http://localhost:5174' } } });
  return result.url;
};

test('local feedback chat uses the same backend as its API even when a stale production socket URL is configured', () => {
  assert.equal(resolve({ DEV: true, VITE_API_BASE_URL: 'http://localhost:5001/api', VITE_SOCKET_URL: 'https://api.quickshuttle.in' }), 'http://localhost:5001');
});

test('production and non-local deployments retain the explicitly configured socket endpoint', () => {
  assert.equal(resolve({ DEV: false, VITE_API_BASE_URL: 'https://api.quickshuttle.in/api', VITE_SOCKET_URL: 'https://socket.quickshuttle.in' }), 'https://socket.quickshuttle.in');
});
