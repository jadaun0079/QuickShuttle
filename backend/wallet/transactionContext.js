const Booking = require('../models/Booking');
const Refund = require('../models/Refund');
const { Purchase, Reservation, RefundOperation, Fee } = require('../ridePlans/models');
const { REFUND_SOURCE } = require('../constants/paymentConstants');
const { RESERVATION } = require('../ridePlans/constants');

const KIND = Object.freeze({ BOOKING: 'BOOKING', RIDE: 'RIDE', PLAN: 'PLAN', PLAN_REFUND: 'PLAN_REFUND', REFUND: 'REFUND', FEE_REFUND: 'FEE_REFUND', RELEASE: 'RELEASE' });
const validId = value => /^[a-f\d]{24}$/i.test(String(value || ''));
const ids = values => [...new Set(values.filter(validId).map(String))];
const index = rows => new Map(rows.map(row => [String(row._id), row]));
const rupees = value => value != null && Number.isFinite(Number(value)) ? Number(value) / 100 : null;
const purchaseFields = 'kind state amountPaise snapshot.product.name snapshot.product.productFamily reservationIds';
const reservationFields = 'bookingId pnrNumber purchaseId state amountPaise supplementPaise cancellation.feePaise sourceSnapshot.name leg.pickupStop.name leg.dropStop.name leg.pickupAt leg.serviceDateKey';
const trip = (pickup, drop) => pickup && drop ? `${pickup} → ${drop}` : null;

async function attachWalletTransactionContexts(ownerId, transactions) {
    const references = ids(transactions.map(row => row.referenceId));
    const refundIds = ids(transactions.filter(row => /^rideplan-refund:[a-f\d]{24}:wallet$/i.test(row.operationId || '')).map(row => row.operationId.split(':')[1]));
    const legacyKeys = transactions.filter(row => row.reason === 'REFUND' && !String(row.operationId || '').startsWith('rideplan-')).map(row => row.operationId).filter(Boolean);
    const [bookings, directPurchases, refunds, legacyRefunds] = await Promise.all([
        references.length ? Booking.find({ customerId: ownerId, _id: { $in: references } })
            .select('pnrNumber bookingStatus totalAmount productLabel serviceDateKey passengerPickupAt boardingStop.name dropStop.name').lean() : [],
        references.length ? Purchase.find({ ownerId, _id: { $in: references } }).select(purchaseFields).lean() : [],
        refundIds.length ? RefundOperation.find({ ownerId, _id: { $in: refundIds } }).select('purchaseId reservationId feeId amountPaise state reason businessKey').lean() : [],
        legacyKeys.length ? Refund.find({ passengerId: ownerId, operationKey: { $in: legacyKeys } }).select('operationKey source reason amount').lean() : [],
    ]);
    const purchaseMap = index(directPurchases), bookingMap = index(bookings), refundMap = index(refunds);
    const missingPurchases = ids(refunds.map(row => row.purchaseId)).filter(id => !purchaseMap.has(id));
    const reservationIds = ids([...refunds.map(row => row.reservationId), ...directPurchases.filter(row => row.kind !== 'PRODUCT_PURCHASE').flatMap(row => row.reservationIds || [])]);
    const [extraPurchases, reservations, settledRefunds, fees] = await Promise.all([
        missingPurchases.length ? Purchase.find({ ownerId, _id: { $in: missingPurchases } }).select(purchaseFields).lean() : [],
        reservationIds.length ? Reservation.find({ ownerId, _id: { $in: reservationIds } }).select(reservationFields).lean() : [],
        reservationIds.length ? RefundOperation.find({ ownerId, reservationId: { $in: reservationIds }, state: 'COMPLETED' }).select('reservationId amountPaise').lean() : [],
        reservationIds.length ? Fee.find({ ownerId, reservationId: { $in: reservationIds } }).select('reservationId businessKey state paidPaise').lean() : [],
    ]);
    extraPurchases.forEach(row => purchaseMap.set(String(row._id), row));
    const reservationMap = index(reservations), totals = new Map(), feeMap = index(fees);
    const cancellationFees = new Map(fees.filter(row => row.businessKey?.startsWith('cancel:')).map(row => [String(row.reservationId), row]));
    settledRefunds.forEach(row => totals.set(String(row.reservationId), (totals.get(String(row.reservationId)) || 0) + row.amountPaise));
    const legacyMap = new Map(legacyRefunds.map(row => [row.operationKey, row]));
    return transactions.map(row => {
        const ref = String(row.referenceId || ''), operation = String(row.operationId || '');
        const refundId = /^rideplan-refund:[a-f\d]{24}:wallet$/i.test(operation) ? operation.split(':')[1] : null;
        const refund = refundMap.get(refundId), booking = bookingMap.get(ref);
        const purchase = purchaseMap.get(String(refund?.purchaseId || ref));
        const reservation = reservationMap.get(String(refund?.reservationId || (purchase?.kind !== 'PRODUCT_PURCHASE' && purchase?.reservationIds?.length === 1 ? purchase.reservationIds[0] : '')));
        const legacyRefund = legacyMap.get(operation), fee = refund?.feeId ? feeMap.get(String(refund.feeId)) : reservation && cancellationFees.get(String(reservation._id));
        let context = null;
        if (booking) {
            context = { kind: row.reason === 'REFUND' ? KIND.REFUND : KIND.BOOKING, bookingId: String(booking._id),
                pnrNumber: booking.pnrNumber, routeLabel: trip(booking.boardingStop?.name, booking.dropStop?.name),
                pickupAt: booking.passengerPickupAt || null, serviceDateKey: booking.serviceDateKey || null, bookingStatus: booking.bookingStatus, paidAmount: booking.totalAmount,
                planName: booking.productLabel || null, reason: legacyRefund?.source === REFUND_SOURCE.TRIP_CANCELLATION ? 'Operator cancelled this trip.' : legacyRefund?.reason || null,
                ...(legacyRefund?.source === REFUND_SOURCE.TRIP_CANCELLATION && { feeAmount: 0 }) };
        } else if (purchase || reservation) {
            const reversedFee = fee && ['REVERSED', 'WAIVED'].includes(fee.state);
            const feeRefund = refund && reversedFee && operation.startsWith('rideplan-refund:') &&
                refund.businessKey?.startsWith('operator-reclassify:') && refund.amountPaise === fee.paidPaise;
            const release = operation.startsWith('rideplan-release:');
            const kind = feeRefund ? KIND.FEE_REFUND : release ? KIND.RELEASE : row.reason === 'REFUND' ? (purchase?.kind === 'PRODUCT_PURCHASE' && !reservation ? KIND.PLAN_REFUND : KIND.REFUND)
                : purchase?.kind === 'PRODUCT_PURCHASE' ? KIND.PLAN : KIND.RIDE;
            context = { kind, purchaseId: purchase ? String(purchase._id) : null, refundId,
                reservationId: reservation ? String(reservation._id) : null, bookingId: reservation?.bookingId ? String(reservation.bookingId) : null,
                pnrNumber: reservation?.pnrNumber || null, planName: reservation?.sourceSnapshot?.name || purchase?.snapshot?.product?.name || null,
                routeLabel: trip(reservation?.leg?.pickupStop?.name, reservation?.leg?.dropStop?.name),
                pickupAt: reservation?.leg?.pickupAt || null, serviceDateKey: reservation?.leg?.serviceDateKey || null,
                bookingStatus: reservation?.state || null,
                paidAmount: reservation ? rupees(reservation.amountPaise + (reservation.supplementPaise || 0)) : rupees(purchase?.amountPaise),
                reason: feeRefund ? 'Cancellation fee returned after the operator cancelled this journey.'
                    : release ? 'Reserved wallet payment released because checkout did not complete.' : refund?.reason || null,
                ...(refund && reservation && { totalRefundedAmount: rupees(totals.get(String(reservation._id)) || 0),
                    feeAmount: reversedFee || reservation.state === RESERVATION.OPERATOR ? 0 : rupees(fee?.paidPaise ?? reservation.cancellation?.feePaise) }) };
        }
        return { ...row, context };
    });
}
module.exports = { attachWalletTransactionContexts, KIND };
