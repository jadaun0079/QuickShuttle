export const PRODUCT_STATUS = Object.freeze({ DRAFT: "DRAFT", PUBLISHED: "PUBLISHED", PAUSED: "PAUSED", ARCHIVED: "ARCHIVED" });
export const listItems = (value) => Array.isArray(value) ? value : value?.items || value?.products || [];
export const money = (paise, currency = "INR") => Number.isFinite(Number(paise))
  ? new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(Number(paise) / 100) : "—";
export const rupeesForInput = (paise) => paise == null ? "" : `${Math.trunc(paise / 100)}.${String(paise % 100).padStart(2, "0")}`;
export const dateLabel = (value) => value && Number.isFinite(new Date(value).getTime())
  ? new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
export const operationKey = () => globalThis.crypto?.randomUUID?.() || `admin-${Date.now()}-${Math.random().toString(36).slice(2)}`;
export const errorText = (error) => [error?.message || "Unable to complete request", error?.code, error?.correlationId && `Reference: ${error.correlationId}`].filter(Boolean).join(" · ");
export const hasPermission = (permissions, key) => Array.isArray(permissions)
  ? permissions.includes(key) || permissions.includes("*") : permissions?.[key] === true;
export const parseObject = (text, label) => {
  let value;
  try { value = JSON.parse(text); } catch { throw new Error(`${label} must contain valid JSON.`); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be a JSON object.`);
  return value;
};
export const pricePayload = (draft, productVersionId) => {
  const amountRupees = String(draft.amountRupees ?? "").trim(), rateBps = draft.taxConfigured === false && (draft.rateBps == null || draft.rateBps === '') ? undefined : Number(draft.rateBps);
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(amountRupees)) throw new Error("Enter a positive price in rupees with up to two decimal places.");
  const [rupees, fraction = ""] = amountRupees.split(".");
  const amountPaise = Number(`${rupees || "0"}${fraction.padEnd(2, "0")}`);
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) throw new Error("Enter a positive price in rupees within the supported range.");
  const discount = String(draft.discountPercent ?? '').trim();
  if (discount && !/^(?:\d+|\d*\.\d{1,2})$/.test(discount)) throw new Error('Discount must have at most two decimal places.');
  const discountBps = discount ? Math.round(Number(discount) * 100) : 0;
  if (!Number.isSafeInteger(discountBps) || discountBps < 0 || discountBps >= 10000 || !Number.isSafeInteger(Math.round(amountPaise * 10000 / (10000 - discountBps)))) throw new Error('Discount must be at least 0% and less than 100%.');
  if (rateBps != null && (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10000)) throw new Error("Tax rate must be 0–10000 basis points.");
  if (!Number.isSafeInteger(Number(draft.priority))) throw new Error("Price priority must be a whole number.");
  for (const key of ["effectiveFrom", "effectiveUntil"]) if (draft[key] && !Number.isFinite(new Date(draft[key]).getTime())) throw new Error("Enter a valid ISO price effective date.");
  if (draft.effectiveFrom && draft.effectiveUntil && new Date(draft.effectiveUntil) <= new Date(draft.effectiveFrom)) throw new Error("Price end must follow its start.");
  return { productVersionId, scope: parseObject(draft.scope, "Price scope"), amountPaise, discountBps, currency: "INR",
    priority: Number(draft.priority), tax: { configured: draft.taxConfigured, inclusive: draft.inclusive, ...(rateBps != null ? { rateBps } : {}), code: draft.taxCode.trim() },
    effectiveFrom: draft.effectiveFrom || null, effectiveUntil: draft.effectiveUntil || null };
};
