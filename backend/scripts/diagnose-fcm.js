/**
 * Full FCM credential diagnostic — run on production to find the exact failure.
 * Usage: cd backend && node scripts/diagnose-fcm.js
 */
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");

require("dotenv").config({ path: path.join(__dirname, "..", ".env"), override: true });

const EXPECTED_MD5 = "1e5e7c09679be8969c240e4644731b1f";
const EXPECTED_KEY_ID = "998c85d4166f6f08a1d90ce28846032bdcbba7d5";

const envPath = path.join(__dirname, "..", ".env");
const rawBase64 = String(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64 || "").trim();
const rawJson = String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || "").trim();
const googleAppCreds = process.env.GOOGLE_APPLICATION_CREDENTIALS || "";

console.log("═══════════════════════════════════════════════════");
console.log("  FCM CREDENTIAL DIAGNOSTIC");
console.log("═══════════════════════════════════════════════════");
console.log("Node version:     ", process.version);
console.log("Server time (UTC):", new Date().toISOString());
console.log("CWD:              ", process.cwd());
console.log(".env file exists: ", fs.existsSync(envPath), envPath);
console.log("GOOGLE_APPLICATION_CREDENTIALS:", googleAppCreds || "(not set)");
console.log("");

console.log("─── Step 1: Which env vars are set? ───");
console.log("FIREBASE_SERVICE_ACCOUNT_BASE64:", rawBase64 ? `yes (len=${rawBase64.length})` : "NO");
console.log("FIREBASE_SERVICE_ACCOUNT_JSON:  ", rawJson ? `yes (len=${rawJson.length})` : "no");
if (rawBase64 && rawJson) {
    console.log("⚠️  BOTH set — fcmService uses BASE64 only. Delete JSON line.");
}
console.log("");

if (!rawBase64 && !rawJson) {
    console.error("❌ FAIL: No Firebase credential in .env");
    console.error("   Fix: add FIREBASE_SERVICE_ACCOUNT_BASE64 to", envPath);
    process.exit(1);
}

console.log("─── Step 2: BASE64 integrity (paste corruption check) ───");
if (rawBase64) {
    const md5 = crypto.createHash("md5").update(rawBase64).digest("hex");
    const md5Match = md5 === EXPECTED_MD5;
    console.log("BASE64 md5:       ", md5);
    console.log("Expected md5:     ", EXPECTED_MD5);
    console.log("MD5 match:        ", md5Match ? "✅ YES" : "❌ NO — .env BASE64 was corrupted during copy-paste");
    if (!md5Match) {
        console.log("");
        console.log(">>> FIX: Upload firebase JSON via scp, then on server run:");
        console.log(">>>   node scripts/encode-firebase-key.js firebase-key.json");
        console.log(">>> Paste output into .env as FIREBASE_SERVICE_ACCOUNT_BASE64=...");
    }
}
console.log("");

console.log("─── Step 3: Decode service account JSON ───");
let source = "none";
let serviceAccount = null;
try {
    if (rawBase64) {
        source = "BASE64";
        serviceAccount = JSON.parse(Buffer.from(rawBase64, "base64").toString("utf8"));
    } else {
        source = "JSON";
        serviceAccount = JSON.parse(rawJson);
    }
} catch (err) {
    console.error("❌ FAIL: Cannot parse credential:", err.message);
    process.exit(1);
}

console.log("Active source:    ", source);
console.log("project_id:       ", serviceAccount.project_id);
console.log("private_key_id:   ", serviceAccount.private_key_id);
console.log("expected key_id:  ", EXPECTED_KEY_ID);
console.log("key_id match:     ", serviceAccount.private_key_id === EXPECTED_KEY_ID ? "✅" : "❌ different key");
console.log("client_email:     ", serviceAccount.client_email);
console.log("");

console.log("─── Step 4: Private key RSA sign test (local crypto) ───");
try {
    crypto.createSign("RSA-SHA256").update("quickshuttle-fcm-test").sign(serviceAccount.private_key);
    console.log("Private key sign: ✅ OK");
} catch (err) {
    console.error("Private key sign: ❌ BROKEN —", err.message);
    console.error(">>> FIX: Re-encode from original JSON file (see Step 2 fix)");
}
console.log("");

console.log("─── Step 5: Google OAuth token (this is where FCM fails) ───");
const { cert, deleteApp, getApps } = require("firebase-admin/app");
const pkg = require("../package.json");
console.log("firebase-admin:   ", (pkg.dependencies || {})["firebase-admin"] || "unknown");

(async () => {
    try {
        await Promise.all(getApps().map((app) => deleteApp(app)));
        const credential = cert(serviceAccount);
        const token = await credential.getAccessToken();
        console.log("OAuth token:      ✅ PASS (expires", token.expirationTime, ")");
        console.log("");
        console.log("═══════════════════════════════════════════════════");
        console.log("  ✅ ALL CHECKS PASSED — credential is valid on this server");
        console.log("  If pm2 still fails: pm2 delete quickshuttle && pm2 start server.js --cwd .../backend");
        console.log("═══════════════════════════════════════════════════");
        process.exit(0);
    } catch (err) {
        const msg = String(err.message || err);
        console.error("OAuth token:      ❌ FAIL");
        console.error("Error:            ", msg);
        console.log("");
        console.log("─── ROOT CAUSE GUIDE ───");
        if (msg.includes("Invalid JWT Signature") || msg.includes("invalid_grant")) {
            if (rawBase64 && crypto.createHash("md5").update(rawBase64).digest("hex") !== EXPECTED_MD5) {
                console.log("CAUSE: .env BASE64 does not match your local machine (corrupted paste).");
                console.log("FIX:   scp JSON file → node scripts/encode-firebase-key.js → update .env");
            } else {
                console.log("CAUSE: Firebase key may be REVOKED in Google Console.");
                console.log("FIX:   Firebase Console → Project Settings → Service Accounts");
                console.log("       → Generate NEW private key → encode on server → update .env");
                console.log("       https://console.firebase.google.com/project/quickshutle/settings/serviceaccounts/adminsdk");
            }
        } else {
            console.log("CAUSE: Unknown — share this full output for help.");
        }
        console.log("");
        console.log("Error happens in: utils/fcmService.js → messaging.send() → Google OAuth");
        process.exit(1);
    }
})();
