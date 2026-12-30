/**
 * Diagnose Firebase Admin credentials on this machine / production server.
 * Usage: node scripts/verify-firebase-credential.js
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env"), override: true });

const { cert, deleteApp, getApps, initializeApp } = require("firebase-admin/app");
const { getMessaging } = require("firebase-admin/messaging");

const rawBase64 = String(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || "").trim();
const rawJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();

console.log("=== Firebase credential check ===");
console.log("Server time (UTC):", new Date().toISOString());
console.log("FIREBASE_SERVICE_ACCOUNT_BASE64 set:", Boolean(rawBase64), rawBase64 ? `(len=${rawBase64.length})` : "");
console.log("FIREBASE_SERVICE_ACCOUNT_JSON set:", Boolean(rawJson), rawJson ? `(len=${rawJson.length})` : "");

let source = "none";
let serviceAccount = null;

try {
    if (rawBase64) {
        source = "BASE64";
        serviceAccount = JSON.parse(Buffer.from(rawBase64, "base64").toString("utf8"));
    } else if (rawJson) {
        source = "JSON";
        serviceAccount = JSON.parse(rawJson);
    }
} catch (err) {
    console.error("FAIL: Could not parse credential:", err.message);
    process.exit(1);
}

if (!serviceAccount) {
    console.error("FAIL: No Firebase credential env var found.");
    process.exit(1);
}

console.log("Active source (fcmService prefers BASE64):", source);
console.log("project_id:", serviceAccount.project_id);
console.log("private_key_id:", serviceAccount.private_key_id);
console.log("client_email:", serviceAccount.client_email);
console.log(
    "private_key looks valid:",
    typeof serviceAccount.private_key === "string" &&
        serviceAccount.private_key.includes("BEGIN PRIVATE KEY"),
);

const deleteApps = async () => {
    await Promise.all(getApps().map((app) => deleteApp(app)));
};

(async () => {
    try {
        await deleteApps();
        const credential = cert(serviceAccount);
        await credential.getAccessToken();
        console.log("PASS: OAuth access token fetched successfully.");

        await deleteApps();
        initializeApp({ credential });
        await getMessaging().send(
            {
                token: "invalid-test-token",
                notification: { title: "x", body: "x" },
            },
            true,
        );
        console.log("Unexpected: invalid token should fail.");
    } catch (err) {
        const msg = String(err.message || err);
        if (msg.includes("Invalid JWT Signature") || msg.includes("invalid_grant")) {
            console.error("FAIL: Invalid JWT — wrong/revoked key or corrupted .env paste.");
            console.error("       Expected key_id: 998c85d4166f6f08a1d90ce28846032bdcbba7d5");
            process.exit(1);
        }
        if (err.code === "messaging/invalid-argument" || err.code === "messaging/registration-token-not-registered") {
            console.log("PASS: Firebase auth works (only test token rejected).");
            process.exit(0);
        }
        if (msg.includes("cloudmessaging.messages.create")) {
            console.log("PASS: JWT auth works. Enable Firebase Cloud Messaging API in GCP if pushes fail.");
            process.exit(0);
        }
        console.error("FAIL:", err.code || "unknown", msg);
        process.exit(1);
    }
})();
