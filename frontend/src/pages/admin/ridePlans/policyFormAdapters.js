import { preservedDateTime, toLocalDateTime } from "./ridePlanFormAdapters.js";

export const POLICY_OPTIONS = [
  { value: "ride-pack", label: "Ride Pack terms" }, { value: "flexi", label: "Flexi Pass terms" },
  { value: "cancellation", label: "Cancellation and refunds" }, { value: "privacy", label: "Privacy policy" },
  { value: "general-terms", label: "General terms" }, { value: "faq", label: "Frequently asked questions" },
];
export const policyTypeLabel = (type) => POLICY_OPTIONS.find((option) => option.value === type)?.label || type;
const invalid = (field, message) => { throw Object.assign(new Error(message), { field }); };
const reasonValue = (reason) => {
  const value = String(reason || "").trim();
  if (value.length < 4 || value.length > 1000) invalid("reason", "Enter an audit reason between 4 and 1,000 characters.");
  return value;
};
export const policyDraft = (record = {}) => ({ type: record.type || "ride-pack", title: record.title || "", version: record.version || "",
  locale: record.locale || "en", effectiveAt: toLocalDateTime(record.effectiveAt), body: record.body || "", legalConfigured: record.legalConfigured === true, reason: "" });
export const policyPayload = (draft, original = {}) => {
  if (!draft.type) invalid("type", "Choose the document type.");
  if (!String(draft.version).trim()) invalid("version", "Enter a unique policy version.");
  if (!draft.locale) invalid("locale", "Choose the document language.");
  if (!draft.body.trim() || draft.body.length > 150000) invalid("body", "Enter complete policy text, up to 150,000 characters.");
  let effectiveAt;
  try { effectiveAt = preservedDateTime(draft.effectiveAt, original.effectiveAt); }
  catch (error) { invalid("effectiveAt", error.message); }
  return { type: draft.type, title: draft.title.trim(), version: String(draft.version).trim(), locale: draft.locale,
    effectiveAt, body: draft.body, legalConfigured: draft.legalConfigured, reason: reasonValue(draft.reason),
    rules: { ...(original.rules || {}), ...(draft.type === "cancellation" ? { feePaise: 5900, cutoffMinutes: 30 } : {}) } };
};
export const calendarDraft = (record = {}) => ({ code: record.code || "", version: record.version ?? 1, timezone: record.timezone || "Asia/Kolkata",
  shifts: (record.shifts?.length ? record.shifts : [{ key: "", startTime: "", endTime: "" }]).map((shift) => ({ ...shift })),
  holidays: [...(record.holidays || [])], reason: "" });
export const calendarPayload = (draft, status = "DRAFT") => {
  if (!draft.code.trim()) invalid("code", "Enter a stable calendar code, for example GURUGRAM_COMMUTE.");
  const version = Number(draft.version);
  if (!Number.isSafeInteger(version) || version < 1) invalid("version", "Enter a positive whole-number revision.");
  if (draft.timezone !== "Asia/Kolkata") invalid("timezone", "The supported service timezone is India Standard Time.");
  if (!draft.shifts.length) invalid("shifts", "Add at least one named service shift.");
  const names = new Set();
  const shifts = draft.shifts.map((shift, index) => {
    const key = String(shift.key || "").trim();
    if (!key) invalid(`shift-${index}-key`, "Enter a name for this service shift.");
    if (names.has(key)) invalid(`shift-${index}-key`, "Use a different name for each shift.");
    names.add(key);
    for (const field of ["startTime", "endTime"]) if (shift[field] && !/^([01]\d|2[0-3]):[0-5]\d$/.test(shift[field])) invalid(`shift-${index}-${field}`, "Choose a valid shift time.");
    return { ...shift, key };
  });
  const holidays = draft.holidays.map((value, index) => {
    const date = new Date(`${value}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) invalid(`holiday-${index}`, "Choose a valid holiday date.");
    return value;
  });
  return { code: draft.code.trim(), version, timezone: draft.timezone, shifts, holidays: [...new Set(holidays)], status, reason: reasonValue(draft.reason) };
};
