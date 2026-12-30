const test = require("node:test");
const assert = require("node:assert/strict");

const {
  OTP_LIMIT_CODE,
  OTP_LIMIT_WINDOW_MS,
  OTP_MAX_SENDS_PER_24_HOURS,
  OTP_RESEND_COOLDOWN_SECONDS,
} = require("../constants/otpConstants");
const { evaluateOtpSendState } = require("../utils/otpSendThrottle");

const NOW = new Date("2026-07-31T12:00:00.000Z");

test("first OTP send starts a 60-second cooldown and leaves nine sends", () => {
  const result = evaluateOtpSendState([], NOW);

  assert.equal(result.clientData.retryAfterSeconds, OTP_RESEND_COOLDOWN_SECONDS);
  assert.equal(
    result.clientData.remainingSends,
    OTP_MAX_SENDS_PER_24_HOURS - 1,
  );
  assert.equal(result.clientData.dailyLimitReached, false);
});

test("OTP resend is rejected until the full 60-second cooldown has elapsed", () => {
  const fiftyNineSecondsAgo = new Date(NOW.getTime() - 59_000);

  assert.throws(
    () => evaluateOtpSendState([fiftyNineSecondsAgo], NOW),
    (error) => {
      assert.equal(error.code, OTP_LIMIT_CODE.COOLDOWN_ACTIVE);
      assert.equal(error.statusCode, 429);
      assert.equal(error.data.retryAfterSeconds, 1);
      return true;
    },
  );

  assert.doesNotThrow(() =>
    evaluateOtpSendState(
      [new Date(NOW.getTime() - OTP_RESEND_COOLDOWN_SECONDS * 1000)],
      NOW,
    ),
  );
});

test("rolling 24-hour limit rejects the eleventh OTP send", () => {
  const timestamps = Array.from(
    { length: OTP_MAX_SENDS_PER_24_HOURS },
    (_, index) => new Date(NOW.getTime() - (index + 1) * 61_000),
  );

  assert.throws(
    () => evaluateOtpSendState(timestamps, NOW),
    (error) => {
      assert.equal(error.code, OTP_LIMIT_CODE.DAILY_LIMIT_EXCEEDED);
      assert.equal(error.data.remainingSends, 0);
      assert.equal(error.data.dailyLimitReached, true);
      return true;
    },
  );
});

test("timestamps older than 24 hours no longer consume the daily allowance", () => {
  const expiredTimestamp = new Date(
    NOW.getTime() - OTP_LIMIT_WINDOW_MS - 1_000,
  );
  const result = evaluateOtpSendState([expiredTimestamp], NOW);

  assert.equal(result.nextTimestamps.length, 1);
  assert.equal(result.clientData.remainingSends, 9);
});
