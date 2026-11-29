const { Organization } = require('../models');
const ApiError = require('../utils/ApiError');

async function activeOrganization(req, _res, next) {
  try {
    if (!req.user.activeOrganization) {
      throw new ApiError(403, 'ORG_REQUIRED', 'Select an organization to access this resource');
    }
    const organization = await Organization.findOne({
      _id: req.user.activeOrganization,
      'members.user': req.user._id,
    });
    if (!organization) throw new ApiError(404, 'NOT_FOUND', 'Organization not found');
    req.organization = organization;
    return next();
  } catch (err) {
    if (err.name === 'CastError') return next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid organization ID'));
    return next(err);
  }
}

module.exports = activeOrganization;
