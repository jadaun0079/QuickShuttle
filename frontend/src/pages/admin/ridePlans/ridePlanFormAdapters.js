export const toLocalDateTime = (value) => {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(new Date(value)).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
};
export const fromLocalDateTime = (value) => {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/.test(value)) throw new Error("Choose a valid date and time (IST).");
  const date = new Date(`${value}+05:30`);
  if (!Number.isFinite(date.getTime()) || toLocalDateTime(date).slice(0, 16) !== value.slice(0, 16)) throw new Error("Choose a valid date and time (IST).");
  return date.toISOString();
};
export const percentToBps = (value) => {
  const text = String(value ?? "").trim();
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(text)) throw new Error("Enter a tax percentage with up to two decimal places.");
  const [whole, fraction = ""] = text.split(".");
  const bps = Number(`${whole || "0"}${fraction.padEnd(2, "0")}`);
  if (!Number.isSafeInteger(bps) || bps < 0 || bps > 10000) throw new Error("Tax percentage must be between 0 and 100.");
  return bps;
};
export const preservedDateTime = (input, original) => input === toLocalDateTime(original) ? original || null : fromLocalDateTime(input);
export const fieldError = (field, message) => Object.assign(new Error(message), { field });
export const focusField = (field) => requestAnimationFrame(() => document.getElementById(field)?.focus());
