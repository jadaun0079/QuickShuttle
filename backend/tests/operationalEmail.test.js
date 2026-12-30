const test = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const {
    sendBookingConfirmation,
    sendCancellationAlert,
    sendEmergencyAlert,
    sendTripStatusAlert,
} = require('../utils/emailService');

test('operational notifications use Nodemailer SMTP and user email addresses', async () => {
    const originalCreateTransport = nodemailer.createTransport;
    const keys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'FROM_NAME', 'FROM_EMAIL'];
    const originalEnv = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    const messages = [];

    Object.assign(process.env, {
        SMTP_HOST: 'smtp.example.com',
        SMTP_PORT: '587',
        SMTP_USER: 'mailer@example.com',
        SMTP_PASS: 'test-password',
        FROM_NAME: 'QuickShuttle',
        FROM_EMAIL: 'noreply@example.com',
    });
    nodemailer.createTransport = () => ({
        sendMail: async (message) => {
            messages.push(message);
            return { messageId: `mail-${messages.length}` };
        },
    });

    try {
        assert.equal((await sendBookingConfirmation('user@example.com', {
            pnrNumber: 'QS123',
            route: 'Sukhrali to Pari Chowk',
            date: '29 Jul 2026',
            seats: 'U3, U6',
            amount: '140',
        })).success, true);
        assert.equal((await sendCancellationAlert('user@example.com', 'QS123')).success, true);
        assert.equal((await sendTripStatusAlert('user@example.com', {
            pnrNumber: 'QS123',
            status: 'Delayed',
            extraInfo: 'Departure moved by 20 minutes.',
        })).success, true);
        assert.equal((await sendEmergencyAlert('user@example.com', {
            passengerName: 'Passenger',
            routeName: 'Sukhrali to Pari Chowk',
            shareUrl: 'https://api.example.com/api/app/share/token',
        })).success, true);

        assert.equal(messages.length, 4);
        assert.ok(messages.every((message) => message.to === 'user@example.com'));
        assert.match(messages[0].subject, /Booking confirmed/);
        assert.match(messages[2].text, /Delayed/);
        assert.match(messages[3].html, /Open live trip/);
    } finally {
        nodemailer.createTransport = originalCreateTransport;
        for (const key of keys) {
            if (typeof originalEnv[key] === 'undefined') delete process.env[key];
            else process.env[key] = originalEnv[key];
        }
    }
});
