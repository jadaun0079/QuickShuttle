const jwt = require('jsonwebtoken');
const Admin = require('../models/Admin');
const Driver = require('../models/Driver');
const Passenger = require('../models/Passenger');

// ─── Extract Bearer token from request ───
const extractToken = (req) => {
    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
        return req.headers.authorization.split(' ')[1];
    }
    return null;
};

// ─── Decode JWT safely ───
const decodeToken = (token) => {
    return jwt.verify(token, process.env.JWT_SECRET);
};

// ─── Verify Admin JWT (type: 'admin') ───
const verifyAdmin = async (req, res, next) => {
    const token = extractToken(req);
    if (!token) {
        return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
    }
    let decoded;
    try {
        decoded = decodeToken(token);
    } catch (error) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
    }
    try {
        if (decoded.type !== 'admin') {
            return res.status(403).json({ success: false, message: 'Access denied. Admin token required.' });
        }

        const admin = await Admin.findById(decoded.id).select('+sessionVersion');
        if (!admin) {
            return res.status(401).json({ success: false, message: 'Admin not found. Token is invalid.' });
        }
        if (!admin.isActive) {
            return res.status(403).json({ success: false, message: 'Admin account has been deactivated.' });
        }

        const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
        const adminSessionVersion = Number(admin.sessionVersion) || 0;
        if (tokenSessionVersion !== adminSessionVersion) {
            return res.status(401).json({ success: false, message: 'Session expired. Please login again.' });
        }

        req.user = admin;
        req.userType = 'admin';
        req.sessionVersion = adminSessionVersion;
        next();
    } catch (error) {
        return res.status(503).json({ success: false, message: 'Unable to verify admin session. Please try again.' });
    }
};

// ─── Verify Driver JWT (type: 'driver') ───
const verifyDriver = async (req, res, next) => {
    try {
        const token = extractToken(req);
        if (!token) {
            return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
        }

        const decoded = decodeToken(token);
        if (decoded.type !== 'driver') {
            return res.status(403).json({ success: false, message: 'Access denied. Driver token required.' });
        }

        const driver = await Driver.findById(decoded.id).select('+sessionVersion');
        if (!driver) {
            return res.status(401).json({ success: false, message: 'Driver not found. Token is invalid.' });
        }
        if (!driver.isActive) {
            return res.status(403).json({ success: false, message: 'Driver account has been deactivated.' });
        }

        const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
        const driverSessionVersion = Number(driver.sessionVersion) || 0;
        if (tokenSessionVersion !== driverSessionVersion) {
            return res.status(401).json({ success: false, message: 'Session expired. Please login again.' });
        }

        req.user = driver;
        req.userType = 'driver';
        req.sessionVersion = driverSessionVersion;
        next();
    } catch (error) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
    }
};

// ─── Verify Passenger JWT (type: 'passenger') ───
const verifyPassenger = async (req, res, next) => {
    try {
        const token = extractToken(req);
        if (!token) {
            return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
        }

        const decoded = decodeToken(token);
        if (decoded.type !== 'passenger') {
            return res.status(403).json({ success: false, message: 'Access denied. Passenger token required.' });
        }

        const passenger = await Passenger.findById(decoded.id).select('+sessionVersion');
        if (!passenger) {
            return res.status(401).json({ success: false, message: 'Passenger not found. Token is invalid.' });
        }
        if (!passenger.isActive) {
            return res.status(403).json({ success: false, message: 'Passenger account has been deactivated.' });
        }

        const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
        const passengerSessionVersion = Number(passenger.sessionVersion) || 0;
        if (tokenSessionVersion !== passengerSessionVersion) {
            return res.status(401).json({ success: false, message: 'Session expired. Please login again.' });
        }

        req.user = passenger;
        req.userType = 'passenger';
        req.sessionVersion = passengerSessionVersion;
        next();
    } catch (error) {
        return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
    }
};

// For logout, stale tokens should still allow the client to clear its session.
const tryVerifyPassengerForLogout = async (req, _res, next) => {
    try {
        const token = extractToken(req);
        if (!token) {
            return next();
        }

        const decoded = decodeToken(token);
        if (decoded.type !== 'passenger') {
            return next();
        }

        const passenger = await Passenger.findById(decoded.id).select('+sessionVersion');
        if (!passenger || !passenger.isActive) {
            return next();
        }

        const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
        const passengerSessionVersion = Number(passenger.sessionVersion) || 0;
        if (tokenSessionVersion !== passengerSessionVersion) {
            return next();
        }

        req.user = passenger;
        req.userType = 'passenger';
        req.sessionVersion = passengerSessionVersion;
        return next();
    } catch {
        return next();
    }
};

// ─── Verify Any Authenticated User (Admin, Driver, or Passenger) ───
// Used for mixed-auth routes (e.g. payment history accessible by both admin and passenger)
const verifyAny = async (req, res, next) => {
    let decoded;
    try {
        const token = extractToken(req);
        if (!token) {
            return res.status(401).json({ success: false, message: 'Access denied. No token provided.' });
        }

        decoded = decodeToken(token);

        if (decoded.type === 'admin') {
            const admin = await Admin.findById(decoded.id).select('+sessionVersion');
            if (!admin || !admin.isActive) {
                return res.status(401).json({ success: false, message: 'Admin account not found or deactivated.' });
            }

            const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
            const adminSessionVersion = Number(admin.sessionVersion) || 0;
            if (tokenSessionVersion !== adminSessionVersion) {
                return res.status(401).json({ success: false, message: 'Session expired. Please login again.' });
            }

            req.user = admin;
            req.userType = 'admin';
            req.sessionVersion = adminSessionVersion;
            return next();
        }

        if (decoded.type === 'driver') {
            const driver = await Driver.findById(decoded.id).select('+sessionVersion');
            if (!driver || !driver.isActive) {
                return res.status(401).json({ success: false, message: 'Driver account not found or deactivated.' });
            }

            const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
            const driverSessionVersion = Number(driver.sessionVersion) || 0;
            if (tokenSessionVersion !== driverSessionVersion) {
                return res.status(401).json({ success: false, message: 'Session expired. Please login again.' });
            }

            req.user = driver;
            req.userType = 'driver';
            req.sessionVersion = driverSessionVersion;
            return next();
        }

        if (decoded.type === 'passenger') {
            const passenger = await Passenger.findById(decoded.id).select('+sessionVersion');
            if (!passenger || !passenger.isActive) {
                return res.status(401).json({ success: false, message: 'Passenger account not found or deactivated.' });
            }

            const tokenSessionVersion = Number.isFinite(Number(decoded.sv)) ? Number(decoded.sv) : 0;
            const passengerSessionVersion = Number(passenger.sessionVersion) || 0;
            if (tokenSessionVersion !== passengerSessionVersion) {
                return res.status(401).json({ success: false, message: 'Session expired. Please login again.' });
            }

            req.user = passenger;
            req.userType = 'passenger';
            req.sessionVersion = passengerSessionVersion;
            return next();
        }

        return res.status(403).json({ success: false, message: 'Invalid token type.' });
    } catch (error) {
        if (decoded?.type === 'admin') {
            return res.status(503).json({ success: false, message: 'Unable to verify admin session. Please try again.' });
        }
        return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
    }
};

module.exports = { verifyAdmin, verifyDriver, verifyPassenger, tryVerifyPassengerForLogout, verifyAny };
