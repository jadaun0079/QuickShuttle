const mongoose = require('mongoose');
const { fail } = require('./errors');
const { Command, Account } = require('./models');
const crypto = require('crypto');
const normalize = (value) => value instanceof Date ? value.toISOString() : value?.toHexString ? value.toHexString() : Array.isArray(value) ? value.map(normalize)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key])])) : value;
const fingerprint = (value) => crypto.createHash('sha256').update(JSON.stringify(normalize(value))).digest('hex');
const supportsTransactions = (connection = mongoose.connection) => {
  const topology = connection.getClient?.()?.topology?.description;
  if (['ReplicaSetWithPrimary', 'Sharded', 'LoadBalanced'].includes(topology?.type)) return true;
  return topology?.type === 'Single' && Array.from(topology.servers?.values?.() || []).some((server) =>
    server.type === 'RSPrimary' && typeof server.setName === 'string' && server.setName.length > 0 &&
    server.maxWireVersion >= 7 && server.logicalSessionTimeoutMinutes != null);
};
const strictTransaction = async (work) => {
  if (!supportsTransactions()) fail('TRANSACTIONS_REQUIRED', 'Ride plans require an available MongoDB replica set.', 503, 'CONTACT_SUPPORT');
  const session = await mongoose.startSession();
  try { let result; await session.withTransaction(async () => { result = await work(session); },
    { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' }); return result; }
  finally { await session.endSession(); }
};
const lockAccount = (ownerId, session) => Account.findOneAndUpdate({ ownerId }, { $inc: { version: 1 } }, { upsert: true, returnDocument: 'after', session });
const command = async (actorId, operation, key, payload, work) => {
  if (typeof key !== 'string' || !/^[\w:.-]{8,120}$/.test(key)) fail('IDEMPOTENCY_KEY_REQUIRED', 'A stable operation key is required.', 400);
  const digest = fingerprint(payload);
  await Account.updateOne({ ownerId: actorId }, { $setOnInsert: { ownerId: actorId, version: 0 } }, { upsert: true });
  return strictTransaction(async (session) => {
    await lockAccount(actorId, session);
    const prior = await Command.findOne({ actorId, operation, key }).session(session).lean();
    if (prior) { if (prior.fingerprint !== digest) fail('IDEMPOTENCY_CONFLICT', 'This operation key was already used for another request.'); return prior.result; }
    const result = await work(session);
    await Command.create([{ actorId, operation, key, fingerprint: digest, result: JSON.parse(JSON.stringify(result)) }], { session });
    return result;
  });
};
module.exports = { strictTransaction, command, fingerprint, lockAccount, supportsTransactions };
