const maskPhoneNumber = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";

  if (digits.length <= 4) {
    return "*".repeat(digits.length);
  }

  const prefix = digits.length > 10 ? `+${digits.slice(0, digits.length - 10)} ` : "+91 ";
  const visibleTail = digits.slice(-3);
  const hiddenLength = Math.max(0, digits.length - 3);
  const hidden = "*".repeat(hiddenLength);

  return `${prefix}${hidden}${visibleTail}`;
};

module.exports = { maskPhoneNumber };
