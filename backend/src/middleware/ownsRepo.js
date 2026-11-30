// Middleware that loads a repo by :repoId, confirms the logged-in user owns it,
// and attaches it to req.repo.
const { Repo, User } = require('../models');
const ApiError = require('../utils/ApiError');

async function ownsRepo(req, _res, next) {
  try {
    const repo = await Repo.findOne({ _id: req.params.repoId, deletedAt: null });
    if (!repo) {
      throw new ApiError(404, 'NOT_FOUND', 'Repository not found');
    }
    const owner = await User.findById(repo.owner).select('organization');
    if (!owner || !req.user.organization || owner.organization?.toString() !== req.user.organization.toString()) {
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
