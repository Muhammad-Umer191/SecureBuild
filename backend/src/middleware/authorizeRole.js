const ApiError = require('../utils/ApiError');

function authorizeRole(...allowedRoles) {
  return function roleAuthorization(req, _res, next) {
    const activeOrg = req.repo?.organization || req.organization;
    const membership = activeOrg && activeOrg.members?.find?.((m) =>
      String(m.user?._id || m.user) === String(req.user?._id));
    const effectiveRole = membership?.role || (!activeOrg ? req.user?.role : null);
    if (!req.user || !allowedRoles.includes(effectiveRole)) {
      return next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
    }
    return next();
  };
}

module.exports = authorizeRole;
