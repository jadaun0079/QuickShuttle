const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const {
  createRequestCapacityGuard,
} = require("../middlewares/requestCapacity");

test("request capacity guard sheds excess work without terminating the server", async () => {
  const app = express();
  app.use(createRequestCapacityGuard({ maxInFlight: 1 }));
  app.get("/work", async (_req, res) => {
    await new Promise((resolve) => setTimeout(resolve, 80));
    res.status(200).json({ success: true });
  });

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
  });

  try {
    const { port } = server.address();
    const first = fetch(`http://127.0.0.1:${port}/work`);
    await new Promise((resolve) => setTimeout(resolve, 10));
    const overloaded = await fetch(`http://127.0.0.1:${port}/work`);
    const overloadedBody = await overloaded.json();

    assert.equal(overloaded.status, 503);
    assert.equal(overloadedBody.code, "SERVER_BUSY");
    assert.equal((await first).status, 200);

    const recovered = await fetch(`http://127.0.0.1:${port}/work`);
    assert.equal(recovered.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
