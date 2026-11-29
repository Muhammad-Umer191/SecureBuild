const { Finding, Repo } = require('../models');
const ApiError = require('../utils/ApiError');

async function ownsFinding(req, _res, next) {
  try {
    const finding = await Finding.findById(req.params.findingId);
    if (!finding) throw new ApiError(404, 'NOT_FOUND', 'Vulnerability not found');
    const repo = await Repo.findOne({ _id: finding.repo, deletedAt: null }).populate('organization', 'members');
    const isMember = repo?.organization?.members?.some((member) => String(member.user) === String(req.user._id));
    const inActiveOrganization = repo?.organization && req.user.activeOrganization &&
      String(repo.organization._id || repo.organization) === String(req.user.activeOrganization) && isMember;
    const legacyOwner = repo && !repo.organization && (req.user.role === 'admin' || String(repo.owner) === String(req.user._id));
    if (!repo || (!inActiveOrganization && !legacyOwner)) {
      throw new ApiError(404, 'NOT_FOUND', 'Vulnerability not found');
    }
    req.finding = finding;
    req.repo = repo;
    return next();
  } catch (err) {
    if (err.name === 'CastError') return next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid vulnerability ID'));
    return next(err);
  }
}

module.exports = ownsFinding;
