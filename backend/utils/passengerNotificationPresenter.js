const {
    isPassengerTicketIssued,
    presentPassengerBooking,
} = require('./passengerBookingPresenter');

const toPlainObject = (value) => {
    if (value && typeof value.toObject === 'function') return value.toObject();
    return value && typeof value === 'object' ? { ...value } : {};
};

const isBookingNotificationData = (notification) => {
    const type = String(notification?.type || notification?.data?.type || '').toLowerCase();
    const data = notification?.data || {};
    return Boolean(
        type.includes('booking') ||
        type.includes('payment') ||
        data.bookingId ||
        data.pnr ||
        data.pnrNumber
    );
};

const presentPassengerNotification = (notification, currentBooking = undefined) => {
    const plain = toPlainObject(notification);
    if (!isBookingNotificationData(plain)) return plain;

    const data = toPlainObject(plain.data);
    const embeddedBooking = data.booking && typeof data.booking === 'object'
        ? data.booking
        : null;
    const currentBookingWasChecked = currentBooking !== undefined;
    const booking = currentBookingWasChecked
        ? currentBooking || { bookingStatus: '', paymentStatus: '', seatNumbers: [] }
        : (embeddedBooking || {
            bookingStatus: data.bookingStatus,
            paymentStatus: data.paymentStatus,
            qrCodeHash: data.qrCodeHash,
            seatNumbers: [],
        });
    const presentedBooking = presentPassengerBooking(booking);
    const ticketIssued = isPassengerTicketIssued(presentedBooking);
    const presentEmbeddedTicket = (value) => {
        if (!value || typeof value !== 'object') return null;
        if (!ticketIssued) return null;
        return presentPassengerBooking({
            ...value,
            bookingStatus: presentedBooking.bookingStatus,
            paymentStatus: presentedBooking.paymentStatus,
        });
    };

    return {
        ...plain,
        data: {
            ...data,
            bookingStatus: presentedBooking.bookingStatus || data.bookingStatus || '',
            paymentStatus: presentedBooking.paymentStatus || data.paymentStatus || '',
            ticketIssued,
            qrCodeHash: ticketIssued
                ? presentedBooking.qrCodeHash || data.qrCodeHash || null
                : null,
            ...(embeddedBooking || currentBookingWasChecked
                ? { booking: presentedBooking }
                : {}),
            ...(Object.prototype.hasOwnProperty.call(data, 'ticket')
                ? { ticket: presentEmbeddedTicket(data.ticket) }
                : {}),
            ...(Object.prototype.hasOwnProperty.call(data, 'bookingSnapshot')
                ? { bookingSnapshot: presentEmbeddedTicket(data.bookingSnapshot) }
                : {}),
        },
    };
};

module.exports = {
    isBookingNotificationData,
    presentPassengerNotification,
};
