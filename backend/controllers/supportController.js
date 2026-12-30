const mongoose = require("mongoose");
const SupportRequest = require("../models/SupportRequest");
const Transaction = require("../models/Transaction");
const JourneyInstance = require("../models/JourneyInstance");
const { getIO } = require("../utils/socketService");
const {
  SUPPORT_REQUEST_STATUS,
  SUPPORT_REQUEST_SOURCE,
} = require("../constants/supportConstants");

const normalizeText = (value) => String(value || "").trim();

const escapeRegex = (value) =>
  normalizeText(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toPlain = (doc) => {
  if (!doc) return null;
  return typeof doc.toObject === "function" ? doc.toObject() : doc;
};

const pickPassenger = (passenger) => {
  const plain = toPlain(passenger) || {};
  return {
    passengerId: plain._id ? String(plain._id) : "",
    name: plain.name || "",
    phone: plain.phone || "",
    email: plain.email || "",
    gender: plain.gender || "",
    city: plain.city || "",
  };
};

const pickBus = (bus) => {
  const plain = toPlain(bus) || {};
  return {
    busId: plain._id ? String(plain._id) : "",
    busName: plain.busName || "",
    busNumber: plain.busNumber || "",
    busType: plain.busType || "",
    totalCapacity: plain.totalCapacity || 0,
  };
};

const pickDriver = (driver) => {
  const plain = toPlain(driver) || {};
  return {
    driverId: plain._id ? String(plain._id) : "",
    name: plain.name || "",
    phone: plain.phone || "",
    email: plain.email || "",
    isOnline: Boolean(plain.isOnline),
  };
};

const loadTransactionContext = (transactionId) =>
  Transaction.findById(transactionId)
    .populate("userId", "name phone email gender city")
    .populate({
      path: "bookingId",
      populate: [
        { path: "customerId", select: "name phone email gender city" },
        {
          path: "scheduleId",
          populate: [
            {
              path: "routeId",
              select: "routeName source destination stops baseFare totalTime",
            },
            {
              path: "busId",
              select: "busName busNumber busType totalCapacity amenities",
            },
            { path: "driverId", select: "name phone email isOnline" },
          ],
        },
      ],
    });

const loadJourneyForSchedule = async (schedule) => {
  const scheduleId = schedule?._id || schedule;
  if (!scheduleId) return null;

  const query = { scheduleId };
  const departure = schedule?.departureDate;
  if (departure instanceof Date && !Number.isNaN(departure.getTime())) {
    const dayStart = new Date(departure);
    dayStart.setHours(0, 0, 0, 0);
    const dayEnd = new Date(departure);
    dayEnd.setHours(23, 59, 59, 999);
    query.date = { $gte: dayStart, $lte: dayEnd };
  }

  return JourneyInstance.findOne(query)
    .sort({ plannedDepartureTime: 1 })
    .populate("routeId", "routeName source destination stops baseFare totalTime")
    .populate("busId", "busName busNumber busType totalCapacity amenities")
    .populate("driverId", "name phone email isOnline");
};

const buildSnapshot = async (transaction) => {
  const tx = toPlain(transaction);
  const booking = tx?.bookingId || {};
  const schedule = booking?.scheduleId || {};
  const journey = await loadJourneyForSchedule(schedule);
  const trip = journey || schedule;
  const route = trip?.routeId || schedule?.routeId || {};
  const bus = trip?.busId || schedule?.busId || {};
  const driver = trip?.driverId || schedule?.driverId || {};
  const passenger = tx?.userId || booking?.customerId || {};

  return {
    passengerId: passenger?._id,
    transactionId: tx?._id,
    bookingId: booking?._id,
    passengerSnapshot: pickPassenger(passenger),
    paymentSnapshot: {
      transactionId: tx?._id ? String(tx._id) : "",
      providerTransactionId: tx?.phonePeTransactionId || "",
      merchantTransactionId: tx?.phonePeMerchantTransactionId || "",
      amount: Number(tx?.amount || 0),
      currency: tx?.currency || "INR",
      status: tx?.status || "",
      method: tx?.method || booking?.paymentMethod || "",
      createdAt: tx?.createdAt,
    },
    bookingSnapshot: {
      bookingId: booking?._id ? String(booking._id) : "",
      pnrNumber: booking?.pnrNumber || "",
      totalAmount: Number(booking?.totalAmount || 0),
      paymentStatus: booking?.paymentStatus || "",
      bookingStatus: booking?.bookingStatus || "",
      paymentMethod: booking?.paymentMethod || "",
      seatNumbers: booking?.seatNumbers || [],
      boardingStop: booking?.boardingStop || null,
      dropStop: booking?.dropStop || null,
      createdAt: booking?.createdAt,
    },
    tripSnapshot: {
      scheduleId: schedule?._id ? String(schedule._id) : "",
      journeyInstanceId: journey?._id ? String(journey._id) : "",
      routeName: route?.routeName || "",
      source: route?.source || null,
      destination: route?.destination || null,
      departureDate: schedule?.departureDate,
      arrivalDate: schedule?.arrivalDate,
      plannedDepartureTime: trip?.plannedDepartureTime || schedule?.departureDate,
      plannedArrivalTime: trip?.plannedArrivalTime || schedule?.arrivalDate,
      bus: pickBus(bus),
      driver: pickDriver(driver),
    },
  };
};

const createSupportRequest = async (req, res) => {
  try {
    if (req.userType !== "passenger") {
      return res.status(403).json({
        success: false,
        message: "Passenger account is required to submit support requests.",
      });
    }

    const transactionId = normalizeText(req.body?.transactionId);
    const message = normalizeText(req.body?.message);
    const subject = normalizeText(req.body?.subject) || "Payment help request";

    if (!transactionId || !message) {
      return res.status(400).json({
        success: false,
        message: "transactionId and message are required.",
      });
    }

    const transaction = await loadTransactionContext(transactionId);
    if (!transaction) {
      return res.status(404).json({
        success: false,
        message: "Transaction not found.",
      });
    }

    const ownerId = transaction.userId?._id || transaction.userId;
    if (String(ownerId) !== String(req.user._id)) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to raise support for this payment.",
      });
    }

    const snapshot = await buildSnapshot(transaction);
    if (!snapshot.bookingId) {
      return res.status(400).json({
        success: false,
        message: "Payment does not have a linked booking.",
      });
    }

    const supportRequest = await SupportRequest.create({
      passengerId: req.user._id,
      transactionId: snapshot.transactionId,
      bookingId: snapshot.bookingId,
      source: SUPPORT_REQUEST_SOURCE.PAYMENT_DETAIL,
      subject,
      message,
      ...snapshot,
    });

    try {
      getIO().to("admin_room").emit("admin:notification", {
        type: "SUPPORT_REQUEST",
        data: supportRequest.toObject(),
      });
    } catch (_) {
      // The request is persisted even when the live socket is unavailable.
    }

    return res.status(201).json({
      success: true,
      message: "Support request submitted successfully.",
      data: supportRequest,
    });
  } catch (error) {
    if (error.name === "CastError" || error.name === "ValidationError") {
      return res.status(400).json({ success: false, message: error.message });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to submit support request.",
      error: error.message,
    });
  }
};

const getSupportRequests = async (req, res) => {
  try {
    const pageRaw = Number.parseInt(req.query.page, 10);
    const limitRaw = Number.parseInt(req.query.limit, 10);
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 50) : 10;
    const search = escapeRegex(req.query.search);
    const status = normalizeText(req.query.status);
    const query = {};

    if (req.userType !== "admin") {
      query.passengerId = req.user._id;
    }

    if (status) {
      if (!Object.values(SUPPORT_REQUEST_STATUS).includes(status)) {
        return res.status(400).json({
          success: false,
          message: "Invalid support request status.",
        });
      }
      query.status = status;
    }

    if (search) {
      const regex = new RegExp(search, "i");
      const or = [
        { subject: regex },
        { message: regex },
        { "passengerSnapshot.name": regex },
        { "passengerSnapshot.phone": regex },
        { "passengerSnapshot.email": regex },
        { "paymentSnapshot.providerTransactionId": regex },
        { "paymentSnapshot.merchantTransactionId": regex },
        { "paymentSnapshot.transactionId": regex },
        { "bookingSnapshot.pnrNumber": regex },
        { "tripSnapshot.routeName": regex },
        { "tripSnapshot.driver.name": regex },
      ];
      if (mongoose.Types.ObjectId.isValid(search)) {
        or.push({ _id: search });
        or.push({ transactionId: search });
        or.push({ bookingId: search });
      }
      query.$or = or;
    }

    const total = await SupportRequest.countDocuments(query);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const requests = await SupportRequest.find(query)
      .sort({ createdAt: -1 })
      .skip((safePage - 1) * limit)
      .limit(limit)
      .lean();

    return res.status(200).json({
      success: true,
      count: requests.length,
      data: requests,
      pagination: {
        page: safePage,
        limit,
        total,
        totalPages,
      },
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Failed to fetch support requests.",
      error: error.message,
    });
  }
};

const updateSupportRequestStatus = async (req, res) => {
  try {
    const raw = req.body?.status;
    const status = normalizeText(raw);
    if (!status || !Object.values(SUPPORT_REQUEST_STATUS).includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid support request status.",
      });
    }

    const doc = await SupportRequest.findByIdAndUpdate(
      req.params.id,
      { $set: { status } },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!doc) {
      return res.status(404).json({
        success: false,
        message: "Support request not found.",
      });
    }

    return res.status(200).json({
      success: true,
      data: doc,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      return res.status(400).json({
        success: false,
        message: "Invalid support request id.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to update support request.",
      error: error.message,
    });
  }
};

const getSupportRequestById = async (req, res) => {
  try {
    const supportRequest = await SupportRequest.findById(req.params.id).lean();

    if (!supportRequest) {
      return res.status(404).json({
        success: false,
        message: "Support request not found.",
      });
    }

    if (
      req.userType !== "admin" &&
      String(supportRequest.passengerId) !== String(req.user._id)
    ) {
      return res.status(403).json({
        success: false,
        message: "You are not authorized to view this support request.",
      });
    }

    return res.status(200).json({
      success: true,
      data: supportRequest,
    });
  } catch (error) {
    if (error instanceof mongoose.Error.CastError) {
      return res.status(400).json({
        success: false,
        message: "Invalid support request id.",
      });
    }

    return res.status(500).json({
      success: false,
      message: "Failed to fetch support request.",
      error: error.message,
    });
  }
};

module.exports = {
  createSupportRequest,
  getSupportRequests,
  getSupportRequestById,
  updateSupportRequestStatus,
};
