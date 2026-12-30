const DUTY_ESCALATION_CHANNEL = Object.freeze({
  CALL: 'CALL',
  WHATSAPP: 'WHATSAPP',
});

const DUTY_ESCALATION_CHANNELS = Object.freeze(
  Object.values(DUTY_ESCALATION_CHANNEL),
);

const isDutyEscalationChannel = (value) =>
  DUTY_ESCALATION_CHANNELS.includes(String(value || '').trim().toUpperCase());

module.exports = {
  DUTY_ESCALATION_CHANNEL,
  DUTY_ESCALATION_CHANNELS,
  isDutyEscalationChannel,
};
