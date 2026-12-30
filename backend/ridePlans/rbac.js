const { fail } = require('./errors');
const PERMISSIONS = ['ride_catalogue_read', 'ride_catalogue_edit', 'ride_catalogue_publish', 'ride_policy_publish', 'ride_finance_refund',
  'ride_credit_adjust', 'ride_fee_waive', 'ride_operations', 'ride_audit_read', 'ride_reports_read'];
const permissions = (user) => user?.adminRole === 'superadmin' ? PERMISSIONS : (user?.ridePlanPermissions || []).filter((p) => PERMISSIONS.includes(p));
const requirePermission = (permission) => (req, res, next) => {
  if (!permissions(req.user).includes(permission)) return res.status(403).json({ success: false, code: 'PERMISSION_DENIED', message: 'This action requires an authorized administrator.' });
  return next();
};
module.exports = { PERMISSIONS, permissions, requirePermission };
