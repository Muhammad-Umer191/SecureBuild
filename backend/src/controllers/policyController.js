const ApiError = require('../utils/ApiError');
const policyQueries = require('../queries/policyQueries');
const { appendAuditLog } = require('../services/auditLog');

function toPolicyDto(doc) {
  return {
    id: doc._id ? doc._id.toString() : null,
    policyVersion: doc.policyVersion,
    maxCritical: doc.maxCritical,
    maxHigh: doc.maxHigh,
    blockOnSecrets: doc.blockOnSecrets,
    updatedAt: doc.updatedAt || null,
  };
}

/** GET /api/policy — returns current organization's policy gate rules. */
exports.getPolicy = async (req, res, next) => {
  try {
    const policy = await policyQueries.getOrCreatePolicy(req.user.organization);
    return res.json(toPolicyDto(policy));
  } catch (err) {
    return next(err);
  }
};

/** PUT /api/policy — admin updates policy thresholds and records an audit event. */
exports.updatePolicy = async (req, res, next) => {
  try {
    if (!req.user.organization) {
      throw new ApiError(400, 'VALIDATION_ERROR', 'User does not belong to an organization');
    }

    const { maxCritical, maxHigh, blockOnSecrets } = req.body;
    const { policy, before } = await policyQueries.updatePolicy(req.user.organization, {
      maxCritical,
      maxHigh,
      blockOnSecrets,
      userId: req.user._id,
    });

    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.user.role,
      action: 'policy.update',
      resourceType: 'policy',
      resourceId: policy._id.toString(),
      details: {
        policyVersion: policy.policyVersion,
        before,
        after: {
          maxCritical: policy.maxCritical,
          maxHigh: policy.maxHigh,
          blockOnSecrets: policy.blockOnSecrets,
        },
      },
    });

    return res.json(toPolicyDto(policy));
  } catch (err) {
    return next(err);
  }
};

/** POST /api/policy/evaluate/:repoId — evaluates the latest scan against current policy. */
exports.evaluateRepoPolicy = async (req, res, next) => {
  try {
    if (!req.repo.lastScan) {
      throw new ApiError(404, 'NO_SCAN', 'This repository has not been scanned yet');
    }

    const policyResult = await policyQueries.evaluateAndSaveRepoPolicy(
      req.repo._id,
      req.repo.lastScan,
      req.user.organization,
    );

    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.user.role,
      action: 'policy.evaluate',
      resourceType: 'repo',
      resourceId: req.repo._id.toString(),
      details: {
        name: req.repo.name,
        decision: policyResult.decision,
        policyVersion: policyResult.policyVersion,
      },
    });

    return res.json({
      scanId: req.repo.lastScan.toString(),
      policyResult,
    });
  } catch (err) {
    return next(err);
  }
};
