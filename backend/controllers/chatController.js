const mongoose = require('mongoose');
const Message = require('../models/Message');
const Announcement = require('../models/Announcement');
const Booking = require('../models/Booking');
const Schedule = require('../models/Schedule');
const JourneyInstance = require('../models/JourneyInstance');
const { CHAT_BOOKING_FIELDS, getBookingChatDrivers } = require('../utils/bookingChatAccess');
const { buildJourneyEntitlementScope } = require('../utils/bookingEntitlementScope');
const { bookingJourneyDirection, canUseBookingJourney } = require('../utils/bookingJourneyEligibility');
const ChatBlock = require('../models/ChatBlock');
const ChatReport = require('../models/ChatReport');
const { CHAT_REPORT_REASONS, CHAT_REPORT_STATUS } = require('../constants/chatSafety');
const { PUBLIC_BUSINESS_SETTING_DEFAULTS } = require('../constants/publicBusinessSettings');
const { sendEmail } = require('../utils/emailService');

const loadChatParticipant = async (bookingId, req) => {
    if (!mongoose.Types.ObjectId.isValid(bookingId)) return { error: 'Invalid booking id.', status: 400 };
    const booking = await Booking.findById(bookingId)
        .select(CHAT_BOOKING_FIELDS)
        .lean();
    if (!booking) return { error: 'Booking not found.', status: 404 };

    const isPassenger = req.userType === 'passenger' && String(booking.customerId) === String(req.user._id);
    booking.chatDriverIds = await getBookingChatDrivers(booking);
    booking.chatDriverId = req.userType === 'driver' ? String(req.user._id) : booking.chatDriverIds[0];
    const isDriver = req.userType === 'driver' && booking.chatDriverIds.includes(String(req.user._id));
    if (!isPassenger && !isDriver) return { error: 'Not a participant of this chat.', status: 403 };
    return { booking };
};

const getChatPair = (booking) => ({
    passengerId: booking.customerId,
    driverId: booking.chatDriverId,
});

const getPairBlockQuery = (booking) => {
    const { passengerId, driverId } = getChatPair(booking);
    if (!driverId) return { _id: null };
    return {
        $or: [
            { blockerId: passengerId, blockerType: 'passenger', blockedId: driverId, blockedType: 'driver' },
            { blockerId: driverId, blockerType: 'driver', blockedId: passengerId, blockedType: 'passenger' },
        ],
    };
};

const getCounterpart = (booking, userType) => {
    const pair = getChatPair(booking);
    return userType === 'passenger'
        ? { blockedId: pair.driverId, blockedType: 'driver' }
        : { blockedId: pair.passengerId, blockedType: 'passenger' };
};

const getChatSafetyStatus = async (req, res) => {
    const access = await loadChatParticipant(req.params.bookingId, req);
    if (access.error) return res.status(access.status).json({ success: false, message: access.error });

    const blocks = await ChatBlock.find(getPairBlockQuery(access.booking)).select('blockerId blockerType').lean();
    const blockedByMe = blocks.some(
        (item) => item.blockerType === req.userType && String(item.blockerId) === String(req.user._id),
    );
    return res.status(200).json({ success: true, data: { blocked: blocks.length > 0, blockedByMe } });
};

const blockChatParticipant = async (req, res) => {
    const access = await loadChatParticipant(req.params.bookingId, req);
    if (access.error) return res.status(access.status).json({ success: false, message: access.error });

    const counterpart = getCounterpart(access.booking, req.userType);
    if (!counterpart.blockedId) return res.status(409).json({ success: false, message: 'No driver is assigned to the current journey.' });
    await ChatBlock.findOneAndUpdate(
        { blockerId: req.user._id, blockerType: req.userType, ...counterpart },
        { $set: { bookingId: req.params.bookingId } },
        { upsert: true, returnDocument: 'after' },
    );
    return res.status(200).json({ success: true, message: 'Chat blocked.', data: { blocked: true, blockedByMe: true } });
};

const unblockChatParticipant = async (req, res) => {
    const access = await loadChatParticipant(req.params.bookingId, req);
    if (access.error) return res.status(access.status).json({ success: false, message: access.error });

    const counterpart = getCounterpart(access.booking, req.userType);
    if (!counterpart.blockedId) return res.status(409).json({ success: false, message: 'No driver is assigned to the current journey.' });
    await ChatBlock.deleteOne({ blockerId: req.user._id, blockerType: req.userType, ...counterpart });
    const blocked = Boolean(await ChatBlock.exists(getPairBlockQuery(access.booking)));
    return res.status(200).json({ success: true, message: 'Chat unblocked.', data: { blocked, blockedByMe: false } });
};

const reportChatMessage = async (req, res) => {
    const { bookingId, messageId } = req.params;
    const access = await loadChatParticipant(bookingId, req);
    if (access.error) return res.status(access.status).json({ success: false, message: access.error });
    if (!mongoose.Types.ObjectId.isValid(messageId)) {
        return res.status(400).json({ success: false, message: 'Invalid message id.' });
    }

    const message = await Message.findOne({ _id: messageId, bookingId }).lean();
    if (!message) return res.status(404).json({ success: false, message: 'Message not found.' });
    if (message.senderType === req.userType && String(message.senderId) === String(req.user._id)) {
        return res.status(400).json({ success: false, message: 'You cannot report your own message.' });
    }

    const allowedReasons = Object.values(CHAT_REPORT_REASONS);
    const reason = allowedReasons.includes(req.body?.reason) ? req.body.reason : CHAT_REPORT_REASONS.OTHER;
    const details = String(req.body?.details || '').trim().slice(0, 500);
    const report = await ChatReport.findOneAndUpdate(
        { messageId, reporterId: req.user._id, reporterType: req.userType },
        {
            $set: { reason, details, status: CHAT_REPORT_STATUS.OPEN },
            $setOnInsert: {
                bookingId,
                messageId,
                reporterId: req.user._id,
                reporterType: req.userType,
                reportedId: message.senderId,
                reportedType: message.senderType,
            },
        },
        { upsert: true, returnDocument: 'after' },
    );

    const supportEmail = process.env.SUPPORT_EMAIL || PUBLIC_BUSINESS_SETTING_DEFAULTS.supportEmail;
    sendEmail({
        email: supportEmail,
        subject: `Chat safety report ${report._id}`,
        message: [
            `Report: ${report._id}`,
            `Booking: ${bookingId}`,
            `PNR: ${access.booking.pnrNumber || ''}`,
            `Reason: ${reason}`,
            `Details: ${details || 'Not provided'}`,
            `Reported message: ${String(message.text || '').slice(0, 1000)}`,
        ].join('\n'),
    }).catch((error) => console.warn('[CHAT] Failed to email safety report:', error.message));

    return res.status(201).json({ success: true, message: 'Message reported for review.' });
};

// GET /api/chat/:bookingId/messages
const getChatMessages = async (req, res) => {
    try {
        const { bookingId } = req.params;
        if (req.userType !== 'admin') {
            const access = await loadChatParticipant(bookingId, req);
            if (access.error) return res.status(access.status).json({ success: false, message: access.error });
        } else if (!mongoose.Types.ObjectId.isValid(bookingId)) {
            return res.status(400).json({ success: false, message: 'Invalid booking id.' });
        } else if (!await Booking.exists({ _id: bookingId })) {
            return res.status(404).json({ success: false, message: 'Booking not found.' });
        }

        const messages = await Message.find({ bookingId })
            .sort({ createdAt: 1 })
            .limit(200)
            .lean();

        return res.status(200).json({ success: true, data: messages });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Failed to fetch messages.', error: error.message });
    }
};

// GET /api/chat/announcements/:tripId
const getAnnouncements = async (req, res) => {
    try {
        const { tripId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(tripId)) {
            return res.status(400).json({ success: false, message: 'Invalid trip id.' });
        }

        const announcements = await Announcement.find({ tripId })
            .sort({ sentAt: -1 })
            .limit(50)
            .lean();

        return res.status(200).json({ success: true, data: announcements });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Failed to fetch announcements.', error: error.message });
    }
};

// GET /api/chat/passengers/:scheduleId
const getChatPassengers = async (req, res) => {
    try {
        const { scheduleId } = req.params;
        if (!mongoose.Types.ObjectId.isValid(scheduleId)) {
            return res.status(400).json({ success: false, message: 'Invalid schedule id.' });
        }

        const instance = await JourneyInstance.findById(scheduleId).lean();
        const schedule = await Schedule.findById(instance?.scheduleId || scheduleId)
            .select('driverId routeId isRecurring departureDate')
            .populate('routeId', 'routeName source destination stops')
            .lean();

        if (!schedule) {
            return res.status(404).json({ success: false, message: 'Schedule not found.' });
        }

        if (schedule.isRecurring && !instance) {
            return res.status(400).json({ success: false, message: 'Select the exact dated journey for passenger chat.' });
        }
        if (String(instance?.driverId || schedule.driverId) !== String(req.user._id)) {
            return res.status(403).json({ success: false, message: 'Not the driver for this schedule.' });
        }

        const bookings = await Booking.find({
            ...buildJourneyEntitlementScope({ scheduleId: schedule._id, journeyInstanceId: instance?._id,
                entitlementDate: instance?.plannedDepartureTime || schedule.departureDate }),
            paymentStatus: 'Completed',
            bookingStatus: { $in: ['Confirmed', 'Boarded'] },
        })
            .populate('customerId', 'name phone profilePhoto')
            .lean();

        const passengers = bookings.filter((booking) => canUseBookingJourney(booking, schedule._id,
            instance?.plannedDepartureTime || schedule.departureDate)).map((b) => ({
            bookingId: String(b._id),
            pnr: b.pnrNumber,
            passenger: b.customerId,
            boardingStop: (bookingJourneyDirection(b, schedule._id) === 'RETURN' ? b.dropStop : b.boardingStop)?.name || '',
            dropStop: (bookingJourneyDirection(b, schedule._id) === 'RETURN' ? b.boardingStop : b.dropStop)?.name || '',
            seatCount: b.seatNumbers?.length || 0,
            bookingStatus: b.bookingStatus,
        }));

        return res.status(200).json({
            success: true,
            data: {
                passengers,
                route: schedule.routeId,
            },
        });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Failed to fetch passengers.', error: error.message });
    }
};

module.exports = {
    getChatMessages,
    getAnnouncements,
    getChatPassengers,
    getChatSafetyStatus,
    blockChatParticipant,
    unblockChatParticipant,
    reportChatMessage,
};
