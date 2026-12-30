/**
 * One-off helper: encode Firebase service account JSON to BASE64 for .env
 * Usage: node scripts/encode-firebase-key.js path/to/service-account.json
 */
const fs = require("fs");
const path = require("path");

const inputPath = process.argv[2];
if (!inputPath) {
  console.error("Usage: node scripts/encode-firebase-key.js <service-account.json>");
  process.exit(1);
}

const abs = path.resolve(inputPath);
const json = fs.readFileSync(abs, "utf8");
JSON.parse(json); // validate
const base64 = Buffer.from(json, "utf8").toString("base64");
console.log(base64);
