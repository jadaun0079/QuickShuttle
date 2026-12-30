const test = require("node:test");
const assert = require("node:assert/strict");
const { containsProhibitedChatContent } = require("../utils/chatSafety");

test("chat safety allows normal trip coordination", () => {
  assert.equal(
    containsProhibitedChatContent("I am waiting near gate 2 for the shuttle."),
    false,
  );
});

test("chat safety rejects prohibited abusive content after normalization", () => {
  assert.equal(containsProhibitedChatContent("You are a chutiya"), true);
  assert.equal(containsProhibitedChatContent("I will k1ll yourself"), true);
});
