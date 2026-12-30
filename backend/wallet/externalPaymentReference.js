const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  reference: { type: String, required: true, unique: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true },
  source: { type: String, enum: ['WALLET', 'PLAN'], required: true },
}, { timestamps: true });
module.exports = mongoose.models.ExternalPaymentReference || mongoose.model('ExternalPaymentReference', schema);
