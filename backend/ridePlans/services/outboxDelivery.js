const crypto = require('crypto');
const { Outbox } = require('../models');
const Passenger = require('../../models/Passenger');
const PassengerNotification = require('../../models/PassengerNotification');
const notifications = require('../../utils/passengerNotificationHelper');
const pushService = require('../../utils/fcmService');
const { formatPassengerPushCopy } = require('../../utils/pushCopyFormatter');

const LEASE_MS = 120000;
const eventCopy = {
  PLAN_SETTLED_EXTERNALLY: ['Ride plan cancelled', 'Your administrator closed this plan and recorded any refund paid outside QuickShuttle. Its remaining tickets are cancelled; already-used rides stay in your history.'],
  TRIP_TIME_CHANGED: ['Trip timing updated', 'Your bus timing has changed. Open My rides for your updated pickup and drop times.'],
  PURCHASE_FULFILLED: ['Ride plan ready', 'Your payment is verified. Open your ride plans for current entitlement and booking status.'],
  PACK_ACTIVATED: ['Waiting pack activated', 'Your waiting ride pack is now active. Check its dates and available rides.'],
  LOW_BALANCE: ['Your ride balance is low', 'Your spendable ride balance is running low. Check reserved rides, remaining credits and expiry before buying another pack.'],
  EXPIRY_WARNING: ['Your ride plan expires soon', 'Your purchased ride plan is nearing its expiry. Check the exact date and eligible reserved rides in My Packs.'],
  FEE_PAID: ['Cancellation fee paid', 'Your cancellation fee payment is verified. Check your fee receipt and current booking eligibility.'],
  FEE_OUTSTANDING: ['Cancellation fee is payable', 'Your ride cancellation is complete. Pay the displayed outstanding fee before making new V2 bookings; existing confirmed rides remain valid.'],
  FLEXI_FULFILMENT_FAILED: ['Flexi calendar could not be confirmed', 'The accepted paid calendar could not be fully confirmed. No incomplete calendar is presented as booked; check your original-source refund status.'],
  RIDE_FULFILMENT_FAILED: ['Selected ride could not be confirmed', 'Your payment was verified, but the selected ride could not be confirmed. Check the purchase and original-source refund status.'],
  REFUND_FAILED: ['Refund needs attention', 'Your refund could not be confirmed as completed. Check its current status or contact support; a failed attempt is not a bank receipt.'],
  RIDES_HELD: ['Ride payment pending', 'Your seats are held temporarily. Complete payment before the hold expires to confirm your rides.'],
  RIDES_CONFIRMED: ['Ride reserved', 'Your dated ride reservation is confirmed. Open My Rides for the correct ticket.'],
  RIDE_BOARDED: ['Boarding confirmed', 'Your ticket was verified for this dated journey. Open My Rides for its current status.'],
  RIDE_CANCELLED: ['Ride cancelled', 'Your ride was cancelled. Check the restored ride, cancellation fee and refund details.'],
  OPERATOR_CANCELLATION: ['Journey cancelled by operator', 'Your operator-cancelled ride has been processed without a passenger cancellation fee.'],
  OPERATOR_CHANGED: ['Your journey changed', 'Your journey assignment or pickup changed. Open the ride for current details and any fee-free cancellation remedy.'],
  REFUND_REQUESTED: ['Refund requested', 'Your refund has been requested. A requested refund is not yet a completed bank receipt.'],
  REFUND_COMPLETED: ['Refund completed by provider', 'Your provider reports the refund completed. Check the refund reference for support.'],
};
const deliveryError = (code) => Object.assign(new Error(code), { deliveryCode: code });
const compact = (data) => Object.fromEntries(Object.entries(data).filter(([, value]) => value != null)
  .map(([key, value]) => [key, String(value)]));
const claimFilter = (event) => ({ _id: event._id, claimToken: event.claimToken, leaseUntil: { $gt: new Date() } });
const updateClaim = async (event, update) => {
  const result = await Outbox.updateOne(claimFilter(event), update);
  if (!result.matchedCount) throw deliveryError('DELIVERY_LEASE_LOST');
};
const requireClaim = async (event) => {
  if (!await Outbox.exists(claimFilter(event))) throw deliveryError('DELIVERY_LEASE_LOST');
};

const deliverPassenger = async (event) => {
  const copy = eventCopy[event.type];
  if (!copy || !event.ownerId) throw deliveryError('UNSUPPORTED_NOTIFICATION_EVENT');
  const dedupeKey = `rideplan:${event._id}`;
  let notification = await PassengerNotification.findOne({ dedupeKey });
  await requireClaim(event);
  if (!notification) notification = await notifications.createPassengerNotification({
    passengerId: event.ownerId, type: 'general', title: copy[0], message: copy[1],
    data: { ...event.payload, ridePlanEvent: event.type, ridePlanEventId: String(event._id) }, dedupeKey, push: false,
  });
  if (!notification) notification = await PassengerNotification.findOne({ dedupeKey });
  if (!notification) throw deliveryError('NOTIFICATION_INBOX_UNAVAILABLE');
  await updateClaim(event, { $set: { 'delivery.notificationId': notification._id,
    'delivery.inboxCreatedAt': notification.createdAt, 'delivery.pushState': 'PENDING' } });
  const passenger = await Passenger.findById(event.ownerId).select('+fcmToken +expoPushToken').lean();
  if (!passenger || passenger.isActive === false) return 'ACCOUNT_INACTIVE';
  if (!passenger.fcmToken && !passenger.expoPushToken) return 'NO_TOKEN';
  const copyForPush = formatPassengerPushCopy(notification);
  await requireClaim(event);
  const result = await pushService.sendPushToPassenger(passenger.fcmToken, {
    title: copyForPush.title, body: copyForPush.body, subtitle: copyForPush.subtitle,
    expoPushToken: passenger.expoPushToken || '', data: {
      ...compact(notification.data || {}), scope: 'passenger', channelId: 'passenger-notifications',
      notificationId: String(notification._id), deeplink: notification.deeplink || `/notifications/${notification._id}`, type: 'general',
    },
  });
  await requireClaim(event);
  if (result?.shouldDeleteToken && passenger.fcmToken) await Passenger.updateOne({ _id: event.ownerId,
    fcmToken: passenger.fcmToken }, { $unset: { fcmToken: '' } });
  if (result?.shouldDeleteExpoToken && passenger.expoPushToken) await Passenger.updateOne({ _id: event.ownerId,
    expoPushToken: passenger.expoPushToken }, { $unset: { expoPushToken: '' } });
  if (!result?.sent) throw deliveryError('PUSH_RETRY_REQUIRED');
  return 'ACCEPTED';
};

const deliverEvent = async (event) => {
  if (event.type !== 'JOURNEY_OPERATION_CHANGED') return deliverPassenger(event);
  const remedies = require('./remedies');
  await requireClaim(event);
  if (event.payload?.cancelled) await remedies.remedyJourney(event.payload);
  else if (event.payload?.materialChange) await remedies.flagMaterialChange(event.payload);
  return 'INTERNAL';
};

const deliverOutbox = async (limit = 40) => {
  let delivered = 0;
  const count = Math.min(100, Math.max(1, Number(limit) || 40));
  for (let index = 0; index < count; index += 1) {
    const now = new Date();
    const event = await Outbox.findOneAndUpdate({ state: { $in: ['PENDING', 'RETRY'] }, nextAttemptAt: { $lte: now },
      $or: [{ leaseUntil: null }, { leaseUntil: { $lte: now } }] },
    { $set: { claimToken: crypto.randomUUID(), leaseUntil: new Date(Date.now() + LEASE_MS) }, $inc: { attempts: 1 } },
    { returnDocument: 'after', sort: { nextAttemptAt: 1, _id: 1 } });
    if (!event) break;
    const heartbeat = setInterval(() => updateClaim(event, { $set: { leaseUntil: new Date(Date.now() + LEASE_MS) } })
      .catch(() => null), LEASE_MS / 4); heartbeat.unref();
    try {
      const pushState = await deliverEvent(event);
      await updateClaim(event, { $set: { state: 'DELIVERED', leaseUntil: null, claimToken: null, lastError: null,
        'delivery.pushState': pushState, 'delivery.completedAt': new Date() } });
      delivered += 1;
    } catch (error) {
      if (error.deliveryCode !== 'DELIVERY_LEASE_LOST') await Outbox.updateOne(claimFilter(event), { $set: {
        state: event.attempts >= 8 ? 'DEAD_LETTER' : 'RETRY', leaseUntil: null, claimToken: null,
        lastError: error.deliveryCode || 'NOTIFICATION_RETRY_REQUIRED', 'delivery.pushState': 'RETRY',
        nextAttemptAt: new Date(Date.now() + Math.min(3600000, 30000 * 2 ** Math.min(event.attempts, 6))),
      } });
    } finally { clearInterval(heartbeat); }
  }
  return delivered;
};

module.exports = { deliverOutbox };
