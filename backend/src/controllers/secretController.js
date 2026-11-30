const ApiError = require('../utils/ApiError');
const secretQueries = require('../queries/secretQueries');
const { appendAuditLog } = require('../services/auditLog');

function toSecretDto(doc) {
  return {
    id: doc._id,
    ruleId: doc.ruleId,
    ruleName: doc.ruleName,
    severity: doc.severity,
    file: doc.file,
    line: doc.line,
    redactedMatch: doc.redactedMatch,
    reason: doc.reason,
    recommendedAction: doc.recommendedAction,
    status: doc.status,
    ignore: doc.ignore || null,
    firstSeenAt: doc.firstSeenAt,
  };
}

/**
 * GET /api/secrets/show/:repoId
 * Returns redacted secret-pattern findings for a repository.
 */
exports.showSecrets = async (req, res, next) => {
  try {
    const result = await secretQueries.listSecrets(req.repo._id, req.query);
    return res.json({
      ...result,
      items: result.items.map(toSecretDto),
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * PATCH /api/secrets/:secretId
 * Updates secret finding status ('open' or 'ignored') and records an audit event.
 */
exports.updateSecret = async (req, res, next) => {
  try {
    const secret = await secretQueries.findSecretByIdAndOwner(
      req.params.secretId,
      req.user._id,
      req.user.role === 'admin',
    );
    if (!secret) throw new ApiError(404, 'NOT_FOUND', 'Secret finding not found');

    const updated = await secretQueries.updateSecretStatus(secret, {
      status: req.body.status,
      reason: req.body.reason,
      userId: req.user._id,
    });

    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.user.role,
      action: 'secret.status_change',
      resourceType: 'secret',
      resourceId: secret._id.toString(),
      details: { repoId: secret.repo.toString(), ruleId: secret.ruleId, status: updated.status },
    });

    return res.json(toSecretDto(updated));
  } catch (err) {
    if (err.name === 'CastError') {
      return next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid secret ID'));
    }
    return next(err);
  }
};
