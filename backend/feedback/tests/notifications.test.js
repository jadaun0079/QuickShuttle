const test = require('node:test');
const assert = require('node:assert/strict');
const Feedback = require('../model');
const helper = require('../../utils/passengerNotificationHelper');

test('a saved admin reply survives notification failure and retries with one stable dedupe key', async (t) => {
  let unavailable = true;
  const calls = [], updates = [];
  t.mock.method(helper, 'createPassengerNotification', async (input) => {
    calls.push(input);
    if (unavailable) throw new Error('Temporary notification database failure');
    return { _id: 'notification-id' };
  });
  t.mock.method(Feedback, 'updateOne', async (filter, update) => updates.push({ filter, update }));
  const { deliverReplies, retryReplies } = require('../notifications');
  const record = { _id: 'feedback-id', passengerId: 'passenger-id', subject: 'A helpful idea', messages: [
    { _id: 'reply-id', sender: 'ADMIN', body: 'Thank you. We will look into this.', notificationPending: true },
    { _id: 'user-message', sender: 'PASSENGER', body: 'More details', notificationPending: false },
  ] };
  await deliverReplies(record);
  assert.equal(calls.length, 1); assert.equal(updates.length, 0); assert.equal(record.messages[0].notificationPending, true);
  unavailable = false;
  t.mock.method(Feedback, 'find', (filter) => {
    assert.deepEqual(filter, { 'messages.notificationPending': true });
    return { sort() { return this; }, limit: async (size) => { assert.equal(size, 20); return [record]; } };
  });
  await retryReplies();
  assert.equal(calls.length, 2); assert.equal(calls[0].dedupeKey, calls[1].dedupeKey);
  assert.equal(calls[1].type, helper.NOTIFICATION_TYPES.FEEDBACK_REPLY);
  assert.equal(calls[1].passengerId, record.passengerId); assert.equal(calls[1].data.feedbackId, record._id);
  assert.deepEqual(updates[0].update, { $set: { 'messages.$.notificationPending': false } });
});
