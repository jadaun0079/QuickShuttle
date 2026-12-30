const Feedback = require('./model');
const { createPassengerNotification, NOTIFICATION_TYPES } = require('../utils/passengerNotificationHelper');
const { SENDERS } = require('./constants');
let processing = false;
async function deliverReplies(feedback) {
  for (const reply of feedback.messages.filter((item) => item.sender === SENDERS.ADMIN && item.notificationPending)) {
    try {
      await createPassengerNotification({ passengerId: feedback.passengerId, type: NOTIFICATION_TYPES.FEEDBACK_REPLY,
        title: 'QuickShuttle replied to your feedback', message: reply.body,
        data: { feedbackId: String(feedback._id), feedbackSubject: feedback.subject, feedbackMessageId: String(reply._id) },
        dedupeKey: `feedback:${feedback._id}:${reply._id}` });
      await Feedback.updateOne({ _id: feedback._id, 'messages._id': reply._id }, { $set: { 'messages.$.notificationPending': false } });
    } catch { /* The saved reply remains pending for the delivery worker. */ }
  }
}
async function retryReplies() {
  if (processing) return;
  processing = true;
  try {
    const records = await Feedback.find({ 'messages.notificationPending': true }).sort({ updatedAt: 1 }).limit(20);
    for (const feedback of records) await deliverReplies(feedback);
  } catch { /* Retry after database recovery. */ }
  finally { processing = false; }
}
function startFeedbackNotifications() {
  void retryReplies();
  const timer = setInterval(() => { void retryReplies(); }, 60000);
  timer.unref();
  return () => clearInterval(timer);
}
module.exports = { deliverReplies, retryReplies, startFeedbackNotifications };
