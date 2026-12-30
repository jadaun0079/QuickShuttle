const mongoose = require("mongoose");
const {
  SUPPORT_REQUEST_STATUS,
  SUPPORT_REQUEST_SOURCE,
} = require("../constants/supportConstants");

const supportRequestSchema = new mongoose.Schema(
  {
    passengerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Passenger",
      required: true,
      index: true,
    },
    transactionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Transaction",
      required: true,
      index: true,
    },
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
      required: true,
      index: true,
    },
    source: {
      type: String,
      enum: Object.values(SUPPORT_REQUEST_SOURCE),
      default: SUPPORT_REQUEST_SOURCE.PAYMENT_DETAIL,
    },
    subject: {
      type: String,
      trim: true,
      maxlength: 180,
      default: "Payment help request",
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 3000,
    },
    status: {
      type: String,
      enum: Object.values(SUPPORT_REQUEST_STATUS),
      default: SUPPORT_REQUEST_STATUS.OPEN,
      index: true,
    },
    passengerSnapshot: {
      passengerId: String,
      name: String,
      phone: String,
      email: String,
      gender: String,
      city: String,
    },
    paymentSnapshot: {
      transactionId: String,
      providerTransactionId: String,
      merchantTransactionId: String,
      amount: Number,
      currency: String,
      status: String,
      method: String,
      createdAt: Date,
    },
    bookingSnapshot: {
      bookingId: String,
      pnrNumber: String,
      totalAmount: Number,
      paymentStatus: String,
      bookingStatus: String,
      paymentMethod: String,
      seatNumbers: [mongoose.Schema.Types.Mixed],
      boardingStop: mongoose.Schema.Types.Mixed,
      dropStop: mongoose.Schema.Types.Mixed,
      createdAt: Date,
    },
    tripSnapshot: {
      scheduleId: String,
      journeyInstanceId: String,
      routeName: String,
      source: mongoose.Schema.Types.Mixed,
      destination: mongoose.Schema.Types.Mixed,
      departureDate: Date,
      arrivalDate: Date,
      plannedDepartureTime: Date,
      plannedArrivalTime: Date,
      bus: mongoose.Schema.Types.Mixed,
      driver: mongoose.Schema.Types.Mixed,
    },
  },
  { timestamps: true },
);

supportRequestSchema.index({ createdAt: -1 });
supportRequestSchema.index({
  "passengerSnapshot.phone": 1,
  "paymentSnapshot.providerTransactionId": 1,
  "bookingSnapshot.pnrNumber": 1,
});

module.exports = mongoose.model("SupportRequest", supportRequestSchema);
