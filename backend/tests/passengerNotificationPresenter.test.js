const test = require('node:test');
const assert = require('node:assert/strict');
const { presentPassengerNotification } = require('../utils/passengerNotificationPresenter');

test('failed payment notification never exposes a ticket or QR value', () => {
    const result = presentPassengerNotification({
        type: 'PAYMENT_FAILED',
        data: {
            bookingId: 'booking-1',
            pnr: 'QS-FAILED',
            bookingStatus: 'Confirmed',
            paymentStatus: 'Completed',
            ticketIssued: true,
            qrCodeHash: 'stale-qr',
            ticket: {
                bookingStatus: 'Confirmed',
                paymentStatus: 'Completed',
                qrCodeHash: 'nested-stale-qr',
            },
        },
    }, {
        _id: 'booking-1',
        pnrNumber: 'QS-FAILED',
        bookingStatus: 'Cancelled',
        paymentStatus: 'Failed',
        qrCodeHash: 'stale-qr',
        seatNumbers: [
            { seatNumber: 'U4', status: 'Cancelled', pnr: 'OLD-PNR', qrCodeHash: 'old-qr' },
        ],
    });

    assert.equal(result.data.bookingStatus, 'Cancelled');
    assert.equal(result.data.paymentStatus, 'Failed');
    assert.equal(result.data.ticketIssued, false);
    assert.equal(result.data.qrCodeHash, null);
    assert.equal(result.data.booking.qrCodeHash, null);
    assert.equal(result.data.booking.seatNumbers[0].pnr, null);
    assert.equal(result.data.ticket, null);
});

test('confirmed paid notification retains server-issued QR value', () => {
    const result = presentPassengerNotification({
        type: 'BOOKING_CONFIRMED',
        data: { bookingId: 'booking-2', pnr: 'QS-PAID' },
    }, {
        _id: 'booking-2',
        pnrNumber: 'QS-PAID',
        bookingStatus: 'Confirmed',
        paymentStatus: 'Completed',
        qrCodeHash: 'issued-qr',
        seatNumbers: [],
    });

    assert.equal(result.data.ticketIssued, true);
    assert.equal(result.data.qrCodeHash, 'issued-qr');
    assert.equal(result.data.booking.qrCodeHash, 'issued-qr');
});

test('missing current booking cannot expose credentials from stale notification data', () => {
    const result = presentPassengerNotification({
        type: 'BOOKING_CONFIRMED',
        data: {
            bookingId: 'deleted-booking',
            bookingStatus: 'Confirmed',
            paymentStatus: 'Completed',
            qrCodeHash: 'stale-qr',
        },
    }, null);

    assert.equal(result.data.ticketIssued, false);
    assert.equal(result.data.qrCodeHash, null);
});
