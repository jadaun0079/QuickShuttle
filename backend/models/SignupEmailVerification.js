const mongoose = require('mongoose');

const schema = new mongoose.Schema({
    email: { type: String, required: true },
    phone: { type: String, required: true },
    otpDigest: { type: String, select: false },
    attempts: { type: Number, default: 0 },
    proofDigest: { type: String, select: false },
    verifiedAt: Date,
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, { timestamps: true });
schema.index({ email: 1, phone: 1 }, { unique: true });

module.exports = mongoose.model('SignupEmailVerification', schema);
