const { Finding, Policy, Scan, SecretFinding } = require('../models');
const { DEFAULT_POLICY, evaluatePolicy } = require('../services/policyGate');

async function getOrCreatePolicy(organizationId) {
  if (!organizationId) {
    return { ...DEFAULT_POLICY, updatedAt: null };
  }
  let policy = await Policy.findOne({ organization: organizationId });
  if (!policy) {
    policy = await Policy.create({ organization: organizationId, ...DEFAULT_POLICY });
  }
  return policy;
}

async function updatePolicy(organizationId, { maxCritical, maxHigh, blockOnSecrets, userId }) {
  const existing = await getOrCreatePolicy(organizationId);
  const before = {
    policyVersion: existing.policyVersion,
    maxCritical: existing.maxCritical,
    maxHigh: existing.maxHigh,
    blockOnSecrets: existing.blockOnSecrets,
  };

  existing.maxCritical = maxCritical;
  existing.maxHigh = maxHigh;
  existing.blockOnSecrets = blockOnSecrets;
  existing.policyVersion += 1;
  existing.updatedBy = userId;
  await existing.save();

  return { policy: existing, before };
}

/** Counts current open findings/secrets for `repoId`, evaluates policy, and saves onto `scanId`. */
async function evaluateAndSaveRepoPolicy(repoId, scanId, organizationId) {
  const [criticalCount, highCount, openSecretsCount, policy] = await Promise.all([
    Finding.countDocuments({ repo: repoId, status: 'open', severity: 'critical' }),
    Finding.countDocuments({ repo: repoId, status: 'open', severity: 'high' }),
    SecretFinding.countDocuments({ repo: repoId, status: 'open' }),
    getOrCreatePolicy(organizationId),
  ]);

  const policyResult = evaluatePolicy({ criticalCount, highCount, openSecretsCount }, policy);
  if (scanId) {
    await Scan.updateOne({ _id: scanId }, { $set: { policyResult } });
  }
  return policyResult;
}

module.exports = {
  getOrCreatePolicy,
  updatePolicy,
  evaluateAndSaveRepoPolicy,
};
