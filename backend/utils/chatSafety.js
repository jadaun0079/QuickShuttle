const PROHIBITED_CHAT_PATTERNS = [
  /\b(?:porn|porno|nudes?|sexual\s+content)\b/i,
  /\b(?:kill\s+yourself|i\s+will\s+kill|rape|lynch)\b/i,
  /\b(?:madarchod|bhenchod|behenchod|chutiya|randi)\b/i,
  /\b(?:terrorist\s+attack|bomb\s+threat)\b/i,
];

const normalizeChatText = (value) =>
  String(value || "")
    .normalize("NFKC")
    .replace(/[4@]/g, "a")
    .replace(/[1!|]/g, "i")
    .replace(/[0]/g, "o")
    .replace(/[3]/g, "e")
    .replace(/\s+/g, " ")
    .trim();

const containsProhibitedChatContent = (value) => {
  const normalized = normalizeChatText(value);
  return PROHIBITED_CHAT_PATTERNS.some((pattern) => pattern.test(normalized));
};

module.exports = { containsProhibitedChatContent };
