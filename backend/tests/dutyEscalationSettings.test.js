const test = require('node:test');
const assert = require('node:assert/strict');

const SystemSetting = require('../models/SystemSetting');
const JourneyInstance = require('../models/JourneyInstance');
const {
  DUTY_ESCALATION_CHANNEL,
  isDutyEscalationChannel,
} = require('../constants/dutyEscalation');

test('duty escalation settings default to the existing call flow', () => {
  const settings = new SystemSetting();

  assert.equal(settings.dutyEscalationChannel, DUTY_ESCALATION_CHANNEL.CALL);
  assert.equal(isDutyEscalationChannel('call'), true);
  assert.equal(isDutyEscalationChannel('WHATSAPP'), true);
  assert.equal(isDutyEscalationChannel('SMS'), false);
});

test('journey escalation audit accepts call or WhatsApp channels', () => {
  const allowedChannels = JourneyInstance.schema.path('escalationChannel').enumValues;

  assert.equal(allowedChannels.includes('CALL'), true);
  assert.equal(allowedChannels.includes('WHATSAPP'), true);
});
