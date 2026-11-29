const ApiError = require('../utils/ApiError');
const scanQueries = require('../queries/scanQueries');
const { dispatchScanJob } = require('../worker');
const { appendAuditLog } = require('../services/auditLog');
const { Organization } = require('../models');

/**
 * POST /api/scan/addRepo
 * Saves a GitHub repo for the user and spawns a background process to fetch & scan it.
 */
exports.addRepo = async (req, res, next) => {
  try {
    const normalizedUrl = req.body.url.replace(/\/+$/, '');
    const parts = new URL(normalizedUrl).pathname.replace(/^\/|\/$/g, '').split('/');
    const name = `${parts[0]}/${parts[1]}`;
    if (!req.user.activeOrganization || String(req.body.organizationId) !== String(req.user.activeOrganization)) {
      throw new ApiError(403, 'ORG_CONTEXT_MISMATCH', 'Select this organization before adding its repository');
    }
    const organization = await Organization.findOne({ _id: req.user.activeOrganization, 'members.user': req.user._id });
    if (!organization) throw new ApiError(403, 'ORG_ACCESS_DENIED', 'Join an organization before adding a repository');
    const membership = organization.members.find((member) => member.user.toString() === req.user._id.toString());
    if (!membership || !['admin', 'analyst'].includes(membership.role)) {
      throw new ApiError(403, 'ROLE_FORBIDDEN', 'An organization analyst or admin is required to add a repository');
    }

    const existing = await scanQueries.findRepoByOwnerAndUrl(req.user._id, normalizedUrl);
    if (existing) {
      throw new ApiError(409, 'DUPLICATE', 'Repository already added');
    }

    const repo = await scanQueries.createRepo({
      owner: req.user._id,
      organization: organization._id,
      url: normalizedUrl,
      name,
      status: 'scanning',
    });
    const scan = await scanQueries.createScan({
      repo: repo._id,
      status: 'queued',
    });

    repo.lastScan = scan._id;
    await repo.save();
    await appendAuditLog({
      actor: req.user._id,
      actorRole: membership.role,
      organization: organization._id,
      action: 'repo.create',
      resourceType: 'repo',
      resourceId: repo._id.toString(),
      details: { name: repo.name },
    });

    dispatchScanJob({
      mode: 'scan',
      repoId: repo._id.toString(),
      scanId: scan._id.toString(),
      repoUrl: repo.url,
    });

    return res.status(201).json({ repo, scan });
  } catch (err) {
    return next(err);
  }
};

/**
 * DELETE /api/scan/:repoId
 * Soft-deletes a repository while retaining its scan history for auditing.
 */
exports.removeRepo = async (req, res, next) => {
  try {
    const repo = await scanQueries.softDeleteRepo(req.repo);
    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.repo.organization?.members?.find((member) => String(member.user) === String(req.user._id))?.role || req.user.role,
      organization: req.repo.organization?._id || req.repo.organization,
      action: 'repo.soft_delete',
      resourceType: 'repo',
      resourceId: repo._id.toString(),
      details: { name: repo.name },
    });
    return res.json({ message: 'Repository removed', repo: { id: repo._id, deletedAt: repo.deletedAt } });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/scan/fetchRepos
 * Gets all repositories from the DB for the authenticated user.
 */
exports.fetchRepos = async (req, res, next) => {
  try {
    const repos = req.user.activeOrganization
      ? await scanQueries.findReposByOrganization(req.user.activeOrganization)
      : [];
    return res.json({ items: repos });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /api/scan/refreshRepo/:repoId
 * Spawns a background process that runs a full scan again and saves the results, so new
 * commits and newly published advisories are both picked up.
 */
exports.refreshRepo = async (req, res, next) => {
  try {
    if (req.repo.status === 'scanning') {
      throw new ApiError(409, 'SCAN_IN_PROGRESS', 'A scan is already running for this repository');
    }

    const scan = await scanQueries.createScan({
      repo: req.repo._id,
      status: 'queued',
    });

    req.repo.status = 'scanning';
    req.repo.lastScan = scan._id;
    await req.repo.save();
    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.repo.organization?.members?.find((member) => String(member.user) === String(req.user._id))?.role || req.user.role,
      organization: req.repo.organization?._id || req.repo.organization,
      action: 'repo.refresh',
      resourceType: 'repo',
      resourceId: req.repo._id.toString(),
    });

    dispatchScanJob({
      mode: 'refresh',
      repoId: req.repo._id.toString(),
      scanId: scan._id.toString(),
      repoUrl: req.repo.url,
    });

    return res.status(202).json({
      message: 'Repository refresh started in background',
      repo: req.repo,
      scan,
    });
  } catch (err) {
    return next(err);
  }
};
