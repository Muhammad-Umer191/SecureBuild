// Middleware that loads a repo by :repoId, confirms the logged-in user owns it,
// and attaches it to req.repo.
const { Repo } = require('../models');
const ApiError = require('../utils/ApiError');

async function ownsRepo(req, _res, next) {
  try {
    const repo = await Repo.findOne({ _id: req.params.repoId, deletedAt: null }).populate('organization', 'members');
    if (!repo) {
      throw new ApiError(404, 'NOT_FOUND', 'Repository not found');
    }
    const orgMember = repo.organization?.members?.some((m) => m.user.toString() === req.user._id.toString());
    if (repo.organization) {
      if (!req.user.activeOrganization || String(repo.organization._id || repo.organization) !== String(req.user.activeOrganization) || !orgMember) {
        throw new ApiError(404, 'NOT_FOUND', 'Repository not found');
      }
    } else if (req.user.role !== 'admin' && repo.owner.toString() !== req.user._id.toString()) {
      throw new ApiError(404, 'NOT_FOUND', 'Repository not found');
    }
    req.repo = repo;
    return next();
  } catch (err) {
    if (err.name === 'CastError') {
      return next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid repository ID'));
    }
    return next(err);
  }
}

module.exports = ownsRepo;
