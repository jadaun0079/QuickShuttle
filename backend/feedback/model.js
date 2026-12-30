const mongoose = require('mongoose');
const { CATEGORIES, STATUSES, SENDERS, MAX_MESSAGES } = require('./constants');
const messageSchema = new mongoose.Schema({
  sender: { type: String, enum: Object.values(SENDERS), required: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, required: true },
  body: { type: String, required: true, trim: true, maxlength: 3000 },
  clientId: { type: String, required: true, maxlength: 100 },
  notificationPending: { type: Boolean, default: false },
  passengerReadAt: { type: Date, default: null },
  createdAt: { type: Date, default: Date.now },
});
const schema = new mongoose.Schema({
  passengerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Passenger', required: true },
  passenger: { name: String, phone: String, email: String, city: String },
  submissionKey: { type: String, required: true, maxlength: 100 },
  category: { type: String, enum: CATEGORIES, required: true },
  subject: { type: String, required: true, trim: true, maxlength: 120 },
  message: { type: String, required: true, trim: true, maxlength: 3000 },
  rating: { type: Number, min: 1, max: 5, validate: Number.isInteger },
  allowContact: { type: Boolean, default: false },
  status: { type: String, enum: Object.values(STATUSES), default: STATUSES.NEW },
  hasAttachment: { type: Boolean, default: false },
  attachmentMime: { type: String, select: false },
  attachmentData: { type: Buffer, select: false },
  messages: { type: [messageSchema], default: [], validate: (messages) => messages.length <= MAX_MESSAGES },
}, { timestamps: true });
schema.index({ passengerId: 1, submissionKey: 1 }, { unique: true });
schema.index({ passengerId: 1, createdAt: -1 });
schema.index({ status: 1, createdAt: -1 });
schema.index({ 'messages.notificationPending': 1 });
module.exports = mongoose.model('PassengerFeedback', schema);
