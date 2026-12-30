const mongoose = require('mongoose');
const { BUCKETS, PRODUCT } = require('./constants');
const { Schema } = mongoose, id = Schema.Types.ObjectId, mixed = Schema.Types.Mixed;
const integer = { type: Number, min: 0, validate: Number.isSafeInteger };
const model = (name, fields, indexes = []) => {
  const schema = new Schema(fields, { timestamps: true, minimize: false });
  indexes.forEach(([keys, options]) => schema.index(keys, options));
  return mongoose.models[`RidePlan${name}`] || mongoose.model(`RidePlan${name}`, schema);
};
const ProductVersion = model('ProductVersion', {
  code: { type: String, required: true }, version: { type: Number, required: true, min: 1 },
  name: { type: String, required: true }, description: String, localizations: mixed, productFamily: { type: String, enum: ['RIDE_PACK', 'FLEXI', 'PAY_PER_TRIP'], required: true },
  entitlementKind: { type: String, enum: ['FLEXIBLE_PACK', 'SCHEDULED_FLEXI', 'COMPENSATION'] }, journeyMode: { type: String, enum: ['ONE_WAY', 'ROUND_TRIP'], default: 'ONE_WAY' },
  status: { type: String, enum: Object.values(PRODUCT), default: PRODUCT.DRAFT }, deletedAt: Date,
  creditCap: integer, validityDays: integer, operatingDateCount: integer, refundable: { type: Boolean, default: false },
  scope: mixed, rules: mixed, policyIds: [{ type: id, ref: 'RidePlanPolicy' }], marketing: mixed,
  saleFrom: Date, saleUntil: Date, displayOrder: Number, sample: { type: Boolean, default: false }, publishedAt: Date,
  createdBy: id, publishedBy: id, reason: String,
}, [[{ code: 1, version: 1 }, { unique: true }], [{ status: 1, displayOrder: 1 }, {}]]);
const PriceVersion = model('PriceVersion', {
  productVersionId: { type: id, ref: 'RidePlanProductVersion', required: true }, scope: mixed, priority: { type: Number, default: 0 },
  amountPaise: { ...integer, required: true }, discountBps: { type: Number, min: 0, max: 9999, validate: Number.isSafeInteger }, currency: { type: String, enum: ['INR'], default: 'INR' }, tax: mixed,
  effectiveFrom: Date, effectiveUntil: Date, status: { type: String, enum: ['DRAFT', 'PUBLISHED', 'PAUSED'], default: 'DRAFT' }, createdBy: id,
}, [[{ productVersionId: 1, status: 1, priority: -1 }, {}]]);
const Purchase = model('Purchase', {
  ownerId: { type: id, ref: 'Passenger', required: true }, productVersionId: { type: id, ref: 'RidePlanProductVersion' },
  kind: { type: String, enum: ['PRODUCT_PURCHASE', 'RIDE_ORDER', 'CANCELLATION_FEE', 'RESCHEDULE'], required: true },
  state: { type: String, enum: ['CREATED', 'PAYMENT_PENDING', 'PAID', 'FULFILLING', 'FULFILLED', 'FAILED', 'EXPIRED', 'FULFILMENT_FAILED', 'REFUND_PENDING', 'REFUNDED', 'PARTIALLY_REFUNDED', 'CHARGEBACK_REVIEW'], default: 'CREATED' },
  amountPaise: { ...integer, required: true }, currency: { type: String, default: 'INR' }, snapshot: mixed,
  quoteId: { type: id, ref: 'RidePlanQuote' }, providerOrderId: { type: String, required: true }, providerTransactionId: String,
  allocations: [mixed], payment: mixed, transactionId: { type: id, ref: 'Transaction' },
  entitlementId: { type: id, ref: 'RidePlanEntitlement' }, reservationIds: [{ type: id, ref: 'RidePlanReservation' }],
  groupId: id, feeId: id, rescheduleId: id, holdExpiresAt: Date, paidAt: Date, fulfilledAt: Date,
  sourceChannel: String, capturedPaise: integer, refundPaise: { ...integer, default: 0 }, attribution: { type: String, default: 'UNALLOCATED' }, lastError: String,
  nextReconcileAt: { type: Date, default: Date.now }, reconcileUntil: Date, reconcileToken: String, reconcileAttempts: { type: Number, default: 0 },
}, [[{ providerOrderId: 1 }, { unique: true }], [{ ownerId: 1, state: 1, createdAt: -1 }, {}]]);
const Entitlement = model('Entitlement', {
  ownerId: { type: id, ref: 'Passenger', required: true }, purchaseId: { type: id, ref: 'RidePlanPurchase' },
  kind: { type: String, enum: ['FLEXIBLE_PACK', 'SCHEDULED_FLEXI', 'COMPENSATION'], required: true },
  status: { type: String, enum: ['PENDING_ACTIVATION', 'QUEUED', 'ACTIVE', 'EXHAUSTED', 'EXPIRED', 'SUSPENDED', 'CANCELLED', 'CLOSED'], required: true },
  productSnapshot: mixed, rules: mixed, scope: mixed, creditCap: integer,
  balances: Object.fromEntries(BUCKETS.map((bucket) => [bucket, { ...integer, default: 0 }])),
  granted: { ...integer, default: 0 }, netAdjustments: { type: Number, default: 0, validate: Number.isSafeInteger },
  validFrom: Date, expiresAt: Date, timezone: { type: String, default: 'Asia/Kolkata' },
  predecessorId: { type: id, ref: 'RidePlanEntitlement' }, sourceEntitlementId: id, sourceReservationId: id,
  version: { type: Number, default: 0 }, autoGenerationClosed: { type: Boolean, default: false }, suspensionReason: String,
  nextMaintenanceAt: Date, maintenanceError: String, expiryWarningFor: Date,
}, [[{ ownerId: 1, status: 1, expiresAt: 1 }, {}], [{ purchaseId: 1 }, { unique: true, partialFilterExpression: { purchaseId: { $type: 'objectId' } } }],
[{ sourceReservationId: 1 }, { unique: true, partialFilterExpression: { sourceReservationId: { $type: 'objectId' } } }]]);
const Ledger = model('Ledger', {
  ownerId: { type: id, required: true }, entitlementId: { type: id, required: true }, reservationId: id,
  businessKey: { type: String, required: true, unique: true }, event: { type: String, required: true },
  deltas: mixed, grantedDelta: { type: Number, default: 0 }, adjustmentDelta: { type: Number, default: 0 },
  actorId: id, actorType: String, reason: String, reversalId: id, effectiveAt: { type: Date, default: Date.now },
}, [[{ entitlementId: 1, createdAt: -1, _id: -1 }, {}]]);
const Reservation = model('Reservation', {
  ownerId: { type: id, required: true }, purchaseId: id, entitlementId: id, groupId: id,
  fundingType: { type: String, enum: ['CASH', 'ENTITLEMENT', 'FLEXI', 'COMPENSATION'], required: true },
  state: { type: String, enum: ['HELD', 'CONFIRMED', 'BOARDED', 'COMPLETED', 'HOLD_EXPIRED', 'CANCELLED_PASSENGER', 'CANCELLED_OPERATOR', 'NO_SHOW'], required: true },
  leg: { type: mixed, required: true }, amountPaise: { ...integer, default: 0 }, supplementPaise: { ...integer, default: 0 },
  sourceSnapshot: mixed, bookingId: { type: id, ref: 'Booking' }, policyIds: [id],
  paymentSources: [mixed],
  pnrNumber: { type: String, unique: true }, qrCodeHash: { type: String, select: false }, qrVersion: { type: Number, default: 2 },
  holdExpiresAt: Date, boardedAt: Date, completedAt: Date, cancelledAt: Date, cancellation: mixed,
  passengerRefundLockedAt: Date, refundLockReason: String, operatorRemedy: mixed,
  replacementForId: { type: id, default: null },
  nextMaintenanceAt: Date, maintenanceError: String,
  version: { type: Number, default: 0 }, reassignmentLineage: [mixed],
}, [[{ ownerId: 1, 'leg.serviceDateKey': 1, state: 1 }, {}], [{ 'leg.journeyInstanceId': 1, state: 1 }, {}], [{ entitlementId: 1, state: 1 }, {}]]);
const Group = model('Group', { ownerId: id, purchaseId: id, kind: String, state: String, reservationIds: [id], amountPaise: integer, allocations: [integer] });
const InventoryClaim = model('InventoryClaim', {
  reservationId: { type: id, required: true }, journeyInstanceId: id,
  inventoryKey: { type: String, required: true }, live: { type: Boolean, default: true }, expiresAt: Date,
}, [[{ inventoryKey: 1 }, { unique: true, partialFilterExpression: { live: true } }]]);
const SlotClaim = model('SlotClaim', {
  ownerId: { type: id, required: true }, serviceDateKey: String, shiftKey: String,
  reservationId: id, live: { type: Boolean, default: true }, terminalUse: { type: Boolean, default: false }, expiresAt: Date,
}, [[{ ownerId: 1, serviceDateKey: 1, shiftKey: 1 }, { unique: true, partialFilterExpression: { live: true } }]]);
const BoardingClaim = model('BoardingClaim', {
  reservationId: { type: id, unique: true, required: true }, journeyInstanceId: id,
  driverId: id, scannedAt: Date, offline: Boolean, operationKey: { type: String, unique: true, required: true }
});
const Fee = model('Fee', {
  ownerId: { type: id, required: true }, reservationId: id, businessKey: { type: String, unique: true, required: true },
  grossPaise: integer, basePaise: integer, taxPaise: integer, paidPaise: { ...integer, default: 0 },
  state: { type: String, enum: ['ASSESSED', 'PARTIALLY_PAID', 'PAID', 'WAIVED', 'REVERSED'], default: 'ASSESSED' },
  policyIds: [id], paymentPurchaseId: id, waiverReason: String, waivedBy: id,
}, [[{ ownerId: 1, state: 1 }, {}]]);
const RefundOperation = model('RefundOperation', {
  ownerId: id, purchaseId: id, reservationId: id, feeId: id,
  businessKey: { type: String, unique: true, required: true }, amountPaise: { ...integer, required: true }, allocations: [mixed],
  state: { type: String, enum: ['REQUESTED', 'PROCESSING', 'COMPLETED', 'FAILED', 'MANUAL_REVIEW'], default: 'REQUESTED' },
  providerRefundId: { type: String, unique: true, sparse: true }, attempts: { type: Number, default: 0 },
  lastError: String, nextAttemptAt: Date, processingUntil: Date, processingToken: String, completedAt: Date, reason: String,
}, [[{ state: 1, nextAttemptAt: 1 }, {}]]);
const Quote = model('Quote', {
  ownerId: { type: id, required: true }, kind: String, requestHash: String, request: mixed,
  snapshot: mixed, amountPaise: integer, currency: { type: String, default: 'INR' },
  productVersionId: id, reservationId: id, entitlementId: id, quoteExpiresAt: { type: Date, required: true }, consumedAt: Date,
}, [[{ ownerId: 1, createdAt: -1 }, {}]]);
const Policy = model('Policy', {
  type: { type: String, required: true }, version: { type: String, required: true }, locale: { type: String, default: 'en' },
  title: String, body: { type: String, required: true }, contentHash: String, rules: mixed, status: { type: String, default: 'DRAFT', enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'] },
  legalConfigured: { type: Boolean, default: false }, effectiveAt: Date, publishedBy: id, publishedAt: Date,
}, [[{ type: 1, version: 1, locale: 1 }, { unique: true }]]);
const Acceptance = model('Acceptance', { ownerId: id, purchaseId: id, quoteId: id, policyId: id, contentHash: String, channel: String, acceptedAt: { type: Date, default: Date.now } },
  [[{ purchaseId: 1, policyId: 1 }, { unique: true }]]);
const Command = model('Command', { actorId: id, operation: String, key: String, fingerprint: String, result: mixed }, [[{ actorId: 1, operation: 1, key: 1 }, { unique: true }]]);
const Account = model('Account', { ownerId: { type: id, unique: true }, version: { type: Number, default: 0 } });
const Outbox = model('Outbox', {
  businessKey: { type: String, required: true, unique: true }, type: String, ownerId: id, payload: mixed,
  state: { type: String, default: 'PENDING' }, attempts: { type: Number, default: 0 }, nextAttemptAt: { type: Date, default: Date.now }, leaseUntil: Date, lastError: String,
  claimToken: String, delivery: mixed
},
  [[{ state: 1, nextAttemptAt: 1, leaseUntil: 1 }, {}]]);
const Inbox = model('Inbox', { eventKey: { type: String, required: true, unique: true }, type: String, targetId: id, digest: String });
const Audit = model('Audit', { actorId: id, role: String, action: String, targetId: id, before: mixed, after: mixed, reason: String, correlationId: String });
const Lease = model('Lease', { key: { type: String, unique: true }, until: Date, owner: String });
const Calendar = model('Calendar', { code: String, version: Number, timezone: { type: String, default: 'Asia/Kolkata' }, shifts: [mixed], holidays: [String], status: { type: String, default: 'DRAFT' } },
  [[{ code: 1, version: 1 }, { unique: true }]]);
const FinancePolicy = model('FinancePolicy', {
  version: { type: Number, required: true, unique: true },
  mode: { type: String, enum: ['UNALLOCATED', 'PURCHASE_ATTRIBUTED', 'FULFILLED_RIDE'], required: true },
  status: { type: String, enum: ['DRAFT', 'PUBLISHED', 'ARCHIVED'], default: 'DRAFT' },
  rules: mixed, reason: String, createdBy: id, ownerConfigured: { type: Boolean, default: false },
  automatedPayouts: { type: Boolean, default: false }, effectiveAt: Date
});
module.exports = {
  ProductVersion, PriceVersion, Purchase, Entitlement, Ledger, Reservation, Group, InventoryClaim, SlotClaim, BoardingClaim,
  Fee, RefundOperation, Quote, Policy, Acceptance, Command, Account, Outbox, Inbox, Audit, Lease, Calendar, FinancePolicy
};
