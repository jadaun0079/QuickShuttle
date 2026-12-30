import { fieldError, preservedDateTime, toLocalDateTime } from "./ridePlanFormAdapters.js";

export const initialProduct = (product) => ({ ...(product || {}), code: product?.code || '', name: product?.name || '', description: product?.description || '', productFamily: product?.productFamily || 'RIDE_PACK', journeyMode: product?.journeyMode || 'ONE_WAY', creditCap: product?.creditCap ?? '', validityDays: product?.validityDays ?? 30,
  operatingDateCount: product?.operatingDateCount ?? '', refundable: product?.refundable === true, scope: product?.scope || { type: 'ALL_ELIGIBLE', includeReverse: true }, rules: { ...(product?.rules || {}) }, policyIds: (product?.policyIds || []).map((item) => String(item?._id || item)), saleFromInput: toLocalDateTime(product?.saleFrom), saleUntilInput: toLocalDateTime(product?.saleUntil), displayOrder: product?.displayOrder ?? 0, reason: '' });
export const expectedKind = (family) => family === 'FLEXI' ? 'SCHEDULED_FLEXI' : 'FLEXIBLE_PACK';
export const productPayload = (draft) => {
  if (!draft.name.trim()) throw fieldError('name', 'Enter a customer-facing plan name.');
  if (!draft.code.trim()) throw fieldError('code', 'Enter a stable product code.');
  if (!['RIDE_PACK', 'FLEXI'].includes(draft.productFamily)) throw fieldError('productFamily', 'This catalogue type is inspectable only; choose a supported plan type for a new draft.');
  if (!Number.isSafeInteger(Number(draft.validityDays)) || Number(draft.validityDays) <= 0) throw fieldError('validityDays', 'Enter positive whole calendar days.');
  const scheduled = draft.productFamily === 'FLEXI', count = Number(draft.operatingDateCount);
  if (scheduled && (!Number.isInteger(count) || count < 1 || count > 35)) throw fieldError('operatingDateCount', 'Select a valid number of operating dates.');
  const cap = scheduled ? count * (draft.journeyMode === 'ROUND_TRIP' ? 2 : 1) : Number(draft.creditCap);
  if (!Number.isSafeInteger(cap) || cap <= 0) throw fieldError('creditCap', 'Enter a positive whole number of rides.');
  const horizon = Number(draft.rules.bookingHorizonDays ?? 5);
  if (!scheduled && (!Number.isSafeInteger(horizon) || horizon <= 0)) throw fieldError('bookingHorizonDays', 'Enter positive whole advance-booking days.');
  if (draft.reason.trim().length < 4) throw fieldError('reason', 'Explain this change in at least 4 characters.');
  const saleFrom = preservedDateTime(draft.saleFromInput, draft.saleFrom), saleUntil = preservedDateTime(draft.saleUntilInput, draft.saleUntil);
  if (saleFrom && saleUntil && new Date(saleUntil) <= new Date(saleFrom)) throw fieldError('saleUntilInput', 'Sale end must follow sale start.');
  if (!Number.isSafeInteger(Number(draft.displayOrder))) throw fieldError('displayOrder', 'Enter a whole display-order number.');
  for (const key of ['extensionDays', 'lowBalanceThreshold']) if (draft.rules[key] != null && (!Number.isSafeInteger(Number(draft.rules[key])) || Number(draft.rules[key]) < (key === 'extensionDays' ? 1 : 0))) throw fieldError(key, 'Enter a valid whole number.');
  return { code: draft.code.trim(), name: draft.name.trim(), description: draft.description, productFamily: draft.productFamily, entitlementKind: expectedKind(draft.productFamily), journeyMode: draft.journeyMode, creditCap: cap, validityDays: Number(draft.validityDays),
    scope: draft.scope, rules: { ...draft.rules, ...(draft.rules.extensionDays != null ? { extensionDays: Number(draft.rules.extensionDays) } : {}), ...(draft.rules.lowBalanceThreshold != null ? { lowBalanceThreshold: Number(draft.rules.lowBalanceThreshold) } : {}), ...(!scheduled ? { bookingHorizonDays: horizon } : {}) }, policyIds: draft.policyIds,
    ...(scheduled ? { operatingDateCount: count } : draft.operatingDateCount !== '' ? { operatingDateCount: count } : {}), refundable: draft.refundable, localizations: draft.localizations, marketing: draft.marketing, saleFrom, saleUntil, displayOrder: Number(draft.displayOrder), reason: draft.reason.trim() };
};
