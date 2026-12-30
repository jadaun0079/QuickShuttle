const CHAT_REPORT_REASONS = Object.freeze({
  ABUSIVE_OR_HATEFUL: "abusive_or_hateful",
  SEXUAL_CONTENT: "sexual_content",
  THREAT_OR_VIOLENCE: "threat_or_violence",
  SPAM_OR_SCAM: "spam_or_scam",
  PERSONAL_INFORMATION: "personal_information",
  OTHER: "other",
});

const CHAT_REPORT_STATUS = Object.freeze({
  OPEN: "open",
  REVIEWED: "reviewed",
  ACTIONED: "actioned",
  DISMISSED: "dismissed",
});

module.exports = { CHAT_REPORT_REASONS, CHAT_REPORT_STATUS };
