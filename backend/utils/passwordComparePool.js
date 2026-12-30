const path = require("path");
const os = require("os");
const { Worker } = require("worker_threads");

const parsePositiveInt = (value, fallback, max) => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
};

const cpuCount = os.availableParallelism?.() || os.cpus().length || 1;
const DEFAULT_WORKERS = Math.max(1, Math.min(cpuCount - 1 || 1, 8));
const WORKER_COUNT = parsePositiveInt(
  process.env.AUTH_HASH_WORKERS,
  DEFAULT_WORKERS,
  32,
);
const QUEUE_LIMIT = parsePositiveInt(process.env.AUTH_HASH_QUEUE_LIMIT, 250, 5000);
const QUEUE_TIMEOUT_MS = parsePositiveInt(
  process.env.AUTH_HASH_QUEUE_TIMEOUT_MS,
  12_000,
  60_000,
);

class AuthCapacityError extends Error {
  constructor(message = "Login service is busy. Please retry shortly.") {
    super(message);
    this.name = "AuthCapacityError";
    this.code = "AUTH_BUSY";
    this.statusCode = 503;
    this.retryAfterSeconds = 2;
  }
}

class PasswordComparePool {
  constructor() {
    this.workers = [];
    this.queue = [];
    this.nextTaskId = 1;
    this.started = false;
    this.closing = false;
  }

  start() {
    if (this.started || this.closing) return;
    this.started = true;
    for (let index = 0; index < WORKER_COUNT; index += 1) {
      this.spawnWorker();
    }
  }

  spawnWorker() {
    if (this.closing) return;
    const worker = new Worker(path.join(__dirname, "passwordCompareWorker.js"));
    const slot = { worker, task: null };
    worker.unref();
    worker.on("message", (message) => this.finishTask(slot, message));
    worker.on("error", (error) => this.replaceWorker(slot, error));
    worker.on("exit", () => {
      if (!this.closing) {
        this.replaceWorker(slot, new Error("Password worker stopped unexpectedly."));
      }
    });
    this.workers.push(slot);
    this.dispatch();
  }

  replaceWorker(slot, error) {
    const index = this.workers.indexOf(slot);
    if (index === -1) return;
    this.workers.splice(index, 1);
    if (slot.task) {
      slot.task.reject(error);
      slot.task = null;
    }
    try {
      void slot.worker.terminate();
    } catch {
      // Worker has already stopped.
    }
    this.spawnWorker();
  }

  finishTask(slot, message) {
    const task = slot.task;
    if (!task || task.id !== message?.id) return;
    slot.task = null;
    slot.worker.unref();
    if (message.error) task.reject(new Error(message.error));
    else task.resolve(Boolean(message.matches));
    this.dispatch();
  }

  dispatch() {
    if (this.closing) return;
    for (const slot of this.workers) {
      if (slot.task) continue;
      let task = this.queue.shift();
      while (task && task.deadline <= Date.now()) {
        task.reject(new AuthCapacityError());
        task = this.queue.shift();
      }
      if (!task) return;
      slot.task = task;
      slot.worker.ref();
      slot.worker.postMessage({
        id: task.id,
        password: task.password,
        hash: task.hash,
      });
    }
  }

  compare(password, hash) {
    if (this.closing) return Promise.reject(new AuthCapacityError());
    this.start();
    const idleSlot = this.workers.some((slot) => !slot.task);
    if (!idleSlot && this.queue.length >= QUEUE_LIMIT) {
      return Promise.reject(new AuthCapacityError());
    }

    return new Promise((resolve, reject) => {
      this.queue.push({
        id: this.nextTaskId++,
        password: String(password),
        hash: String(hash),
        deadline: Date.now() + QUEUE_TIMEOUT_MS,
        resolve,
        reject,
      });
      this.dispatch();
    });
  }

  async close() {
    this.closing = true;
    const error = new AuthCapacityError("Login service is shutting down.");
    this.queue.splice(0).forEach((task) => task.reject(error));
    const workers = this.workers.splice(0);
    workers.forEach((slot) => slot.task?.reject(error));
    await Promise.allSettled(workers.map((slot) => slot.worker.terminate()));
  }
}

const pool = new PasswordComparePool();

const comparePassword = (password, hash) => pool.compare(password, hash);
const closePasswordComparePool = () => pool.close();
const isAuthCapacityError = (error) => error?.code === "AUTH_BUSY";

module.exports = {
  AuthCapacityError,
  closePasswordComparePool,
  comparePassword,
  isAuthCapacityError,
};
