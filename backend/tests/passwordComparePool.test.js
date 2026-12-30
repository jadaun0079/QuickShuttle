const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");

process.env.AUTH_HASH_WORKERS = "1";
process.env.AUTH_HASH_QUEUE_LIMIT = "5";

const {
  closePasswordComparePool,
  comparePassword,
} = require("../utils/passwordComparePool");

test("password comparisons run in the bounded worker pool", async () => {
  const hash = await bcrypt.hash("ValidPassword@1", 4);
  assert.equal(await comparePassword("ValidPassword@1", hash), true);
  assert.equal(await comparePassword("WrongPassword@1", hash), false);
});

test("password comparison queue rejects excess login work safely", async () => {
  const hash = await bcrypt.hash("ValidPassword@1", 8);
  const results = await Promise.allSettled(
    Array.from({ length: 7 }, () => comparePassword("ValidPassword@1", hash)),
  );
  const rejected = results.filter((result) => result.status === "rejected");

  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "AUTH_BUSY");
});

test.after(async () => {
  await closePasswordComparePool();
});
