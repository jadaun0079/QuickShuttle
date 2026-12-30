const TICKET_BOOKING_STATUSES = new Set(['Confirmed', 'Boarded']);
const TICKET_SEAT_STATUSES = new Set(['Confirmed', 'Boarded']);

const toPlainObject = (value) => {
    if (value && typeof value.toObject === 'function') return value.toObject();
    return value && typeof value === 'object' ? { ...value } : {};
};

const isPassengerTicketIssued = (booking) =>
    booking?.paymentStatus === 'Completed' &&
    TICKET_BOOKING_STATUSES.has(String(booking?.bookingStatus || ''));

const isPassengerSeatTicketIssued = (seat) =>
    TICKET_SEAT_STATUSES.has(String(seat?.status || ''));

const presentPassengerBooking = (booking) => {
    const plain = toPlainObject(booking);
    const ticketIssued = isPassengerTicketIssued(plain);
    const validUntilMs = plain.validUntil ? new Date(plain.validUntil).getTime() : Number.NaN;
    const monthlyExpired =
        plain.planType === 'MONTHLY' &&
        Number.isFinite(validUntilMs) &&
        validUntilMs < Date.now();
    const seatNumbers = (Array.isArray(plain.seatNumbers) ? plain.seatNumbers : []).map(
        (seat) => {
            const plainSeat = toPlainObject(seat);
            const seatTicketIssued = ticketIssued && isPassengerSeatTicketIssued(plainSeat);
            return {
                ...plainSeat,
                pnr: seatTicketIssued ? plainSeat.pnr || null : null,
                qrCodeHash: seatTicketIssued ? plainSeat.qrCodeHash || null : null,
            };
        },
    );

    return {
        ...plain,
        entitlementVersion: plain.entitlementVersion || 1,
        sourceType: plain.entitlementVersion === 2 ? 'RIDE_RESERVATION' : plain.planType === 'MONTHLY' ? 'LEGACY_MONTHLY' : 'LEGACY_BOOKING',
        reservationId: plain.rideReservationId || null,
        productLabel: plain.productLabel || (plain.planType === 'MONTHLY' ? 'Legacy Monthly' : ''),
        ticketStatus: monthlyExpired ? 'Expired' : plain.ticketStatus,
        ticketIssued,
        qrCodeHash: ticketIssued ? plain.qrCodeHash || null : null,
        seatNumbers,
    };
};

module.exports = {
    isPassengerSeatTicketIssued,
    isPassengerTicketIssued,
    presentPassengerBooking,
};
