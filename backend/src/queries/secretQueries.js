const { SecretFinding, Repo, Scan } = require('../models');

const SEV_RANK = { critical: 4, high: 3, medium: 2, low: 1 };

async function listSecrets(repoId, params = {}) {
  const { status = 'open', severity, q } = params;
  const filter = { repo: repoId };

  if (status && status !== 'all') {
    filter.status = status;
  }
  if (q) {
    const escaped = String(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ file: regex }, { ruleId: regex }, { ruleName: regex }];
  }

  const baseFilter = { ...filter };
  if (severity) {
    filter.severity = { $in: String(severity).split(',').map((s) => s.trim()).filter(Boolean) };
  }

  const [rawItems, aggCounts, latestScan] = await Promise.all([
    SecretFinding.find(filter).sort({ file: 1, line: 1 }).lean(),
    SecretFinding.aggregate([
      { $match: baseFilter },
      { $group: { _id: '$severity', count: { $sum: 1 } } },
    ]),
    Scan.findOne({ repo: repoId, status: 'completed' }).sort({ finishedAt: -1 }).lean(),
  ]);

  // Sort worst severity first, then file path and line number.
  const items = [...rawItems].sort(
    (a, b) =>
      (SEV_RANK[b.severity] || 0) - (SEV_RANK[a.severity] || 0) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line,
  );

  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  aggCounts.forEach(({ _id, count }) => {
    if (_id in counts) counts[_id] = count;
  });

  return {
    scan: latestScan
      ? { id: latestScan._id, finishedAt: latestScan.finishedAt, commitSha: latestScan.commitSha }
      : null,
    items,
    total: items.length,
    counts,
  };
}

async function findSecretByIdAndOwner(secretId, userId, isAdmin = false) {
  const secret = await SecretFinding.findById(secretId);
  if (!secret) return null;

  const repo = await Repo.findOne({ _id: secret.repo, deletedAt: null });
  if (!repo || (!isAdmin && repo.owner.toString() !== userId.toString())) return null;

  return secret;
}

async function updateSecretStatus(secret, { status, reason, userId }) {
  if (status === 'ignored') {
    secret.status = 'ignored';
    secret.ignore = {
      reason,
      by: userId,
      at: new Date(),
    };
  } else {
    secret.status = 'open';
    secret.ignore = null;
  }
  return secret.save();
}

module.exports = {
  listSecrets,
  findSecretByIdAndOwner,
  updateSecretStatus,
};
