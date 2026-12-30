const { parentPort } = require("worker_threads");
const bcrypt = require("bcryptjs");

parentPort.on("message", async ({ id, password, hash }) => {
  try {
    const matches = await bcrypt.compare(password, hash);
    parentPort.postMessage({ id, matches });
  } catch (error) {
    parentPort.postMessage({ id, error: error.message || "Password comparison failed." });
  }
});
