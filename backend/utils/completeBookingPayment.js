const Booking = require("../models/Booking");
const Transaction = require("../models/Transaction");
const Schedule = require("../models/Schedule");
const JourneyInstance = require("../models/JourneyInstance");
const { generatePNR, generateQRHash } = require("./ticketHelpers");
const { resolveBookingTripAvailability } = require("./bookingTripAvailability");
const { assertLegacyInventory, hasV2Inventory } = require('./ridePlanBridge');
const {
  buildJourneyEntitlementClauses,
  buildMonthlyScheduleEntitlementClauses,
} = require("./bookingEntitlementScope");

const getActiveSeatNumbers = (booking) =>
  (Array.isArray(booking?.seatNumbers) ? booking.seatNumbers : [])
    .filter((seat) => seat && seat.status !== "Cancelled")
    .map((seat) => String(seat.seatNumber || "").trim())
    .filter(Boolean);

const syncScheduleBookedSeats = async (booking, session) => {
  const seatNumbersArray = getActiveSeatNumbers(booking);
  if (!seatNumbersArray.length) return;
  const scheduleIds = [
    !(booking.cancelledDirections || []).includes('OUTBOUND') && booking.scheduleId,
    !(booking.cancelledDirections || []).includes('RETURN') && booking.returnScheduleId,
  ].filter(Boolean);
  await Promise.all(scheduleIds.map((scheduleId) =>
    Schedule.findByIdAndUpdate(
      scheduleId,
      {
        $addToSet: { bookedSeats: { $each: seatNumbersArray } },
      },
      session ? { session } : {},
    ),
  ));
};

const buildBookingEntitlementClauses = async (
  booking,
  tripAvailability = {},
  session = null,
) => {
  if (String(booking.planType || "").toUpperCase() === "MONTHLY") {
    const validFrom = new Date(Math.max(
      new Date(booking.validFrom || 0).getTime(),
      new Date(booking.createdAt || 0).getTime(),
    ));
    const validUntil = new Date(booking.validUntil || 0);
    const scheduleIds = [booking.scheduleId, booking.returnScheduleId].filter(Boolean);
    let instanceQuery = JourneyInstance.find({
      scheduleId: { $in: scheduleIds },
      plannedDepartureTime: { $gte: validFrom, $lte: validUntil },
      status: { $nin: ["CANCELLED", "COMPLETED"] },
    }).select("_id scheduleId");
    if (session) instanceQuery = instanceQuery.session(session);
    const instances = await instanceQuery.lean();
    return scheduleIds.flatMap((scheduleId) =>
      buildMonthlyScheduleEntitlementClauses({
        scheduleId,
        journeyInstanceIds: instances
          .filter((item) => String(item.scheduleId || "") === String(scheduleId))
          .map((item) => item._id),
        validFrom,
        validUntil,
      }),
    );
  }

  const outboundDate =
    tripAvailability?.outbound?.instance?.plannedDepartureTime ||
    tripAvailability?.outbound?.schedule?.departureDate ||
    null;
  const clauses = buildJourneyEntitlementClauses({
    scheduleId: booking.scheduleId,
    journeyInstanceId: booking.journeyInstanceId,
    entitlementDate: outboundDate,
  });
  if (booking.returnScheduleId) {
    const returnDate =
      tripAvailability?.returnTrip?.instance?.plannedDepartureTime ||
      tripAvailability?.returnTrip?.schedule?.departureDate ||
      null;
    clauses.push(...buildJourneyEntitlementClauses({
      scheduleId: booking.returnScheduleId,
      journeyInstanceId: booking.returnJourneyInstanceId,
      entitlementDate: returnDate,
    }));
  }
  return clauses;
};

/**
 * Marks booking paid, blocks seats, updates pending transaction (core gateway success path).
 * Does not send notifications — callers should trigger FCM/SMS after session commits.
 */
async function completeBookingAfterGatewayPayment(
  bookingId,
  phonePeTransactionId,
  options = {},
) {
  const {
    session,
    phonePeMerchantTransactionId,
    phonePeResponseCode,
    transactionId,
  } = options;

  const q = Booking.findById(bookingId);
  const booking = session ? await q.session(session) : await q;
  if (!booking) {
    throw new Error("Booking not found.");
  }
  if (
    booking.paymentStatus === "Refunded" ||
    (
      booking.bookingStatus === "Cancelled" &&
      booking.refundStatus &&
      booking.refundStatus !== "NONE"
    )
  ) {
    booking.lockedUntil = null;
    if (session) await booking.save({ session });
    else await booking.save();
    return { booking, alreadyPaid: true, refundProtected: true, seatConflict: false };
  }

  if (
    booking.paymentStatus === "Completed" &&
    ["Confirmed", "Boarded"].includes(String(booking.bookingStatus || ""))
  ) {
    booking.lockedUntil = null;
    if (session) {
      await booking.save({ session });
    } else {
      await booking.save();
    }
    await syncScheduleBookedSeats(booking, session);
    return { booking, alreadyPaid: true };
  }

  const tripAvailability = await resolveBookingTripAvailability(booking, session);

  if (!tripAvailability.available) {
    booking.paymentStatus = "Completed";
    booking.amountPaid = Number(booking.totalAmount) || 0;
    booking.phonePeTransactionId = phonePeTransactionId;
    if (phonePeMerchantTransactionId) {
      booking.phonePeMerchantTransactionId = phonePeMerchantTransactionId;
    }
    booking.bookingStatus = "Cancelled";
    booking.ticketStatus = "Expired";
    booking.lockedUntil = null;
    booking.seatNumbers.forEach((seat) => {
      seat.status = "Cancelled";
    });

    if (session) await booking.save({ session });
    else await booking.save();

    const txQuery = transactionId
      ? Transaction.findOne({ _id: transactionId, bookingId })
      : Transaction.findOne({ bookingId, status: { $in: ["pending", "failed", "success"] } });
    const transaction = session ? await txQuery.session(session) : await txQuery;
    if (transaction) {
      if (!["partial_refund", "refunded"].includes(transaction.status)) {
        transaction.status = "success";
      }
      transaction.phonePeTransactionId = phonePeTransactionId;
      transaction.errorDescription = "Payment captured after the trip became unavailable; automatic refund required.";
      if (phonePeResponseCode) transaction.phonePeResponseCode = phonePeResponseCode;
      if (session) await transaction.save({ session });
      else await transaction.save();
    }

    return {
      booking,
      alreadyPaid: false,
      transaction,
      seatConflict: false,
      tripUnavailable: true,
    };
  }

  const activeSeatNumbers = getActiveSeatNumbers(booking);
  let inventoryConflict = false;
  if (await hasV2Inventory()) {
    try {
      if (!booking.lockedUntil || booking.lockedUntil <= new Date()) inventoryConflict = true;
      else await assertLegacyInventory(booking, session);
    } catch (error) {
      if (error.code !== 'SEAT_UNAVAILABLE') throw error;
      inventoryConflict = true;
    }
  }

  const entitlementClauses = await buildBookingEntitlementClauses(
    booking,
    tripAvailability,
    session,
  );
  const conflictQuery = Booking.find({
    _id: { $ne: booking._id },
    $or: entitlementClauses,
    bookingStatus: { $in: ["Confirmed", "Boarded"] },
    seatNumbers: {
      $elemMatch: {
        seatNumber: { $in: activeSeatNumbers },
        status: { $ne: "Cancelled" },
      },
    },
  }).select("seatNumbers");
  const conflictingBookings = session
    ? await conflictQuery.session(session).lean()
    : await conflictQuery.lean();
  const conflictSeats = inventoryConflict ? activeSeatNumbers : [
    ...new Set(
      conflictingBookings.flatMap((conflict) =>
        (conflict.seatNumbers || [])
          .filter(
            (seat) =>
              activeSeatNumbers.includes(String(seat.seatNumber || "").trim()) &&
              seat.status !== "Cancelled",
          )
          .map((seat) => String(seat.seatNumber || "").trim()),
      ),
    ),
  ].filter(Boolean);

  if (conflictSeats.length > 0) {
    booking.paymentStatus = "Completed";
    booking.amountPaid = Number(booking.totalAmount) || 0;
    booking.bookingStatus = "Cancelled";
    booking.phonePeTransactionId = phonePeTransactionId;
    if (phonePeMerchantTransactionId) {
      booking.phonePeMerchantTransactionId = phonePeMerchantTransactionId;
    }
    booking.lockedUntil = null;
    booking.seatNumbers.forEach((seat) => {
      if (conflictSeats.includes(String(seat.seatNumber || "").trim())) {
        seat.status = "Cancelled";
      }
    });

    if (session) {
      await booking.save({ session });
    } else {
      await booking.save();
    }

    const txQuery = transactionId
      ? Transaction.findOne({ _id: transactionId, bookingId })
      : Transaction.findOne({ bookingId, status: { $in: ["pending", "failed"] } });
    const transaction = session ? await txQuery.session(session) : await txQuery;
    if (transaction) {
      if (!["partial_refund", "refunded"].includes(transaction.status)) {
        transaction.status = "success";
      }
      transaction.phonePeTransactionId = phonePeTransactionId;
      transaction.errorDescription = `Payment captured, but seats already booked: ${conflictSeats.join(", ")}`;
      if (phonePeResponseCode) {
        transaction.phonePeResponseCode = phonePeResponseCode;
      }
      if (session) {
        await transaction.save({ session });
      } else {
        await transaction.save();
      }
    }

    return {
      booking,
      alreadyPaid: false,
      transaction,
      seatConflict: true,
      conflictSeats,
    };
  }

  const pnr = booking.pnrNumber || generatePNR();
  const qrHash = generateQRHash(pnr);

  booking.paymentStatus = "Completed";
  booking.earningRecognizedAt = booking.earningRecognizedAt || new Date();
  booking.amountPaid = Number(booking.totalAmount) || 0;
  booking.phonePeTransactionId = phonePeTransactionId;
  if (phonePeMerchantTransactionId) {
    booking.phonePeMerchantTransactionId = phonePeMerchantTransactionId;
  }
  booking.pnrNumber = pnr;
  booking.qrCodeHash = qrHash;
  booking.bookingStatus = "Confirmed";
  booking.lockedUntil = null;
  booking.seatNumbers.forEach((seat) => {
    if (seat.status === "Cancelled") return;
    seat.status = "Confirmed";
    seat.pnr = generatePNR();
    seat.qrCodeHash = generateQRHash(seat.pnr);
  });

  if (session) {
    await booking.save({ session });
  } else {
    await booking.save();
  }

  await syncScheduleBookedSeats(booking, session);

  const txQuery = transactionId
    ? Transaction.findOne({ _id: transactionId, bookingId })
    : Transaction.findOne({
        bookingId,
        status: { $in: ["pending", "failed"] },
      });
  const transaction = session ? await txQuery.session(session) : await txQuery;

  if (transaction) {
    if (!["partial_refund", "refunded"].includes(transaction.status)) {
      transaction.status = "success";
    }
    transaction.phonePeTransactionId = phonePeTransactionId;
    transaction.errorDescription = undefined;
    if (phonePeResponseCode) {
      transaction.phonePeResponseCode = phonePeResponseCode;
    }
    if (session) {
      await transaction.save({ session });
    } else {
      await transaction.save();
    }
  }

  return { booking, alreadyPaid: false, transaction, seatConflict: false };
}

module.exports = { completeBookingAfterGatewayPayment };
