// ─── Super Admin Check (use after verifyAdmin) ───
// Allows only admins with adminRole === 'superadmin'
const isSuperAdmin = (req, res, next) => {
    if (req.user && req.userType === 'admin' && req.user.adminRole === 'superadmin') {
        return next();
    }
    return res.status(403).json({
        success: false,
        message: 'Access denied. Super Admin privileges required.',
    });
};

module.exports = { isSuperAdmin };
