const test = require('node:test');
const assert = require('node:assert/strict');
const {
    isPassengerTicketIssued,
    presentPassengerBooking,
} = require('../utils/passengerBookingPresenter');

test('cancelled or failed booking never exposes ticket QR credentials', () => {
    const result = presentPassengerBooking({
        bookingStatus: 'Cancelled',
        paymentStatus: 'Failed',
        qrCodeHash: 'booking-qr',
        seatNumbers: [
            { seatNumber: 'U4', status: 'Pending', pnr: 'SEAT-PNR', qrCodeHash: 'seat-qr' },
        ],
    });

    assert.equal(result.ticketIssued, false);
    assert.equal(result.qrCodeHash, null);
    assert.equal(result.seatNumbers[0].pnr, null);
    assert.equal(result.seatNumbers[0].qrCodeHash, null);
});

test('completed confirmed booking keeps valid ticket credentials', () => {
    const booking = {
        bookingStatus: 'Confirmed',
        paymentStatus: 'Completed',
        qrCodeHash: 'booking-qr',
        seatNumbers: [
            { seatNumber: 'U4', status: 'Confirmed', pnr: 'SEAT-PNR', qrCodeHash: 'seat-qr' },
        ],
    };
    const result = presentPassengerBooking(booking);

    assert.equal(isPassengerTicketIssued(booking), true);
    assert.equal(result.ticketIssued, true);
    assert.equal(result.qrCodeHash, 'booking-qr');
    assert.equal(result.seatNumbers[0].pnr, 'SEAT-PNR');
    assert.equal(result.seatNumbers[0].qrCodeHash, 'seat-qr');
});

test('cancelled seat credentials are hidden in an otherwise confirmed booking', () => {
    const result = presentPassengerBooking({
        bookingStatus: 'Confirmed',
        paymentStatus: 'Completed',
        qrCodeHash: 'booking-qr',
        seatNumbers: [
            { seatNumber: 'U4', status: 'Cancelled', pnr: 'OLD-PNR', qrCodeHash: 'old-qr' },
            { seatNumber: 'U1', status: 'Confirmed', pnr: 'LIVE-PNR', qrCodeHash: 'live-qr' },
        ],
    });

    assert.equal(result.seatNumbers[0].pnr, null);
    assert.equal(result.seatNumbers[0].qrCodeHash, null);
    assert.equal(result.seatNumbers[1].pnr, 'LIVE-PNR');
    assert.equal(result.seatNumbers[1].qrCodeHash, 'live-qr');
});

test('expired monthly pass is presented with an expired ticket status', () => {
    const result = presentPassengerBooking({
        bookingStatus: 'Confirmed',
        paymentStatus: 'Completed',
        planType: 'MONTHLY',
        validUntil: '2020-01-31T18:29:59.999Z',
        seatNumbers: [],
    });

    assert.equal(result.ticketIssued, true);
    assert.equal(result.ticketStatus, 'Expired');
});
