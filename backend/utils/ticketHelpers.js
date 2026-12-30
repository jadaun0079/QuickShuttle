const crypto = require('crypto');

/**
 * Generates a unique PNR for the booking.
 * Format: QS-XXXXXX (Capital letters and numbers)
 */
const generatePNR = () => {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let result = 'QS-';
    for (let i = 0; i < 6; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
};

/**
 * Generates a secure QR Hash based on PNR and a secret.
 * This prevents users from manually generating QR codes.
 */
const generateQRHash = (pnr) => {
    const secret = process.env.TICKET_SECRET || 'QuickShuttle_default_secret_2026';
    return crypto.createHmac('sha256', secret).update(pnr).digest('hex');
};

/**
 * Formats notification messages for simulated alerts.
 */
const formatTicketNotification = (booking, schedule, bus, driver) => {
    // To User
    const userMessage = `Your ticket PNR is ${booking.pnrNumber}. Bus ${bus.busNumber}. Driver: ${driver.name}, Ph: ${driver.phone}.`;
    
    // To Driver
    const driverMessage = `New booking! ${booking.customerId?.name || 'Passenger'} (+91-${booking.customerId?.phone || 'N/A'}) boarding at ${schedule.routeId?.source || 'Source'}, Seats: ${booking.seatNumbers.map(s => s.seatNumber).join(', ')}.`;

    return {
        user: userMessage,
        driver: driverMessage
    };
};

module.exports = {
    generatePNR,
    generateQRHash,
    formatTicketNotification
};
