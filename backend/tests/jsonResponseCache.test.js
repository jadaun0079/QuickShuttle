const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {
  cacheJsonResponse,
  clearJsonResponseCache,
} = require("../middlewares/jsonResponseCache");

test("identical concurrent public requests share one controller execution", async () => {
  clearJsonResponseCache();
  const app = express();
  let executions = 0;

  app.get(
    "/public-data",
    cacheJsonResponse({ ttlMs: 1000, maxEntries: 10 }),
    async (_req, res) => {
      executions += 1;
      await new Promise((resolve) => setTimeout(resolve, 50));
      res.status(200).json({ success: true, execution: executions });
    },
  );

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });

  try {
    const { port } = server.address();
    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        fetch(`http://127.0.0.1:${port}/public-data`),
      ),
    );
    const bodies = await Promise.all(responses.map((response) => response.json()));
    assert.equal(executions, 1);
    assert.equal(bodies.every((body) => body.execution === 1), true);

    const cached = await fetch(`http://127.0.0.1:${port}/public-data`);
    assert.equal(cached.headers.get("x-quickshuttle-cache"), "HIT");
    assert.equal(executions, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    clearJsonResponseCache();
  }
});
