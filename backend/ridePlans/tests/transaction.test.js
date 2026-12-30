const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { supportsTransactions, strictTransaction } = require('../transaction');
const { ProductVersion } = require('../models');
const { readiness } = require('../services/reports');

const primary = { type: 'RSPrimary', setName: 'testReplica', maxWireVersion: 25, logicalSessionTimeoutMinutes: 30 };
const client = (type, servers = []) => ({ topology: { description: { type, servers: new Map(servers.map((server, index) => [index, server])) } } });
const connection = (type, servers) => ({ getClient: () => client(type, servers) });

test('direct replica-set primary supports transactions despite Single topology', () => {
  assert.equal(supportsTransactions(connection('Single', [primary])), true);
});

test('discovered replica-set, sharded and load-balanced topologies retain support', () => {
  for (const type of ['ReplicaSetWithPrimary', 'Sharded', 'LoadBalanced']) {
    assert.equal(supportsTransactions(connection(type)), true);
  }
});

test('standalone, secondary and incomplete Single handshakes remain unsupported', () => {
  for (const server of [
    { ...primary, type: 'Standalone' },
    { ...primary, type: 'RSSecondary' },
    { ...primary, type: 'Unknown' },
    { ...primary, setName: null },
    { ...primary, setName: '' },
    { ...primary, maxWireVersion: 6 },
    { ...primary, maxWireVersion: undefined },
    { ...primary, logicalSessionTimeoutMinutes: null },
    { ...primary, logicalSessionTimeoutMinutes: undefined },
  ]) assert.equal(supportsTransactions(connection('Single', [server])), false);
  assert.equal(supportsTransactions(connection('Single')), false);
  assert.equal(supportsTransactions({ getClient: () => undefined }), false);
  assert.equal(supportsTransactions({}), false);
  for (const type of ['Unknown', 'ReplicaSetNoPrimary']) {
    assert.equal(supportsTransactions(connection(type, [primary])), false);
  }
});

test('direct primary still runs snapshot/majority transaction and closes its session', async (t) => {
  t.mock.method(mongoose.connection, 'getClient', () => client('Single', [primary]));
  let ended = false;
  const session = {
    withTransaction: async (work, options) => {
      assert.deepEqual(options, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' });
      await work();
    },
    endSession: async () => { ended = true; },
  };
  t.mock.method(mongoose, 'startSession', async () => session);
  const result = await strictTransaction(async (actual) => {
    assert.equal(actual, session);
    return 'committed';
  });
  assert.equal(result, 'committed');
  assert.equal(ended, true);
});

test('unsupported deployment rejects before creating session or invoking work', async (t) => {
  t.mock.method(mongoose.connection, 'getClient', () => client('Single', [{ type: 'Standalone' }]));
  const start = t.mock.method(mongoose, 'startSession', async () => { throw new Error('Unexpected session'); });
  let called = false;
  await assert.rejects(strictTransaction(async () => { called = true; }), {
    code: 'TRANSACTIONS_REQUIRED', status: 503, nextAction: 'CONTACT_SUPPORT',
  });
  assert.equal(start.mock.callCount(), 0);
  assert.equal(called, false);
});

test('transaction work failure propagates and still ends its session', async (t) => {
  t.mock.method(mongoose.connection, 'getClient', () => client('Single', [primary]));
  let ended = false;
  const session = {
    withTransaction: async (work) => work(),
    endSession: async () => { ended = true; },
  };
  t.mock.method(mongoose, 'startSession', async () => session);
  const failure = new Error('Transaction aborted');
  await assert.rejects(strictTransaction(async () => { throw failure; }), (error) => error === failure);
  assert.equal(ended, true);
});

test('readiness uses the same replica-set check for direct and standalone connections', async (t) => {
  let server = primary;
  t.mock.method(mongoose.connection, 'getClient', () => client('Single', [server]));
  t.mock.method(ProductVersion, 'exists', async () => true);
  const missing = 'MongoDB replica-set transactions are unavailable.';
  assert.equal((await readiness()).missing.includes(missing), false);
  server = { type: 'Standalone' };
  assert.equal((await readiness()).missing.includes(missing), true);
});
