const Feedback = require('./model');
const Notification = require('../models/PassengerNotification');
const { SENDERS } = require('./constants');
const { NOTIFICATION_TYPES } = require('../utils/passengerNotificationHelper');

async function unreadCount(passengerId) {
  const [result] = await Feedback.aggregate([
    { $match: { passengerId } },
    { $project: { count: { $size: { $filter: { input: '$messages', as: 'message', cond: {
      $and: [{ $eq: ['$$message.sender', SENDERS.ADMIN] }, { $eq: [{ $ifNull: ['$$message.passengerReadAt', null] }, null] }],
    } } } } } },
    { $group: { _id: null, count: { $sum: '$count' } } },
  ]);
  return result?.count || 0;
}

async function markRead(record, messageIds) {
  const requested = new Set(messageIds);
  const ids = record.messages.filter((message) => message.sender === SENDERS.ADMIN && requested.has(String(message._id))).map((message) => message._id);
  if (!ids.length) return;
  const readAt = new Date();
  await Feedback.updateOne({ _id: record._id, passengerId: record.passengerId }, {
    $set: { 'messages.$[message].passengerReadAt': readAt },
  }, { arrayFilters: [{ 'message._id': { $in: ids }, 'message.passengerReadAt': null }] });
  await Notification.updateMany({ passengerId: record.passengerId, type: NOTIFICATION_TYPES.FEEDBACK_REPLY,
    'data.feedbackId': String(record._id), isRead: false, deletedAt: null,
    $or: [{ 'data.feedbackMessageId': { $in: ids.map(String) } }, { 'data.feedbackMessageId': { $exists: false } }],
  }, { $set: { isRead: true, readAt } });
}
module.exports = { unreadCount, markRead };
