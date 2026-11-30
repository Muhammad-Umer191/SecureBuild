// Pure FR-5 Policy Gate evaluator.
// Evaluates open vulnerability and secret counts against organization thresholds
// and returns an explainable PASS/FAIL decision with rule names and reasons.

const DEFAULT_POLICY = {
  policyVersion: 1,
  maxCritical: 0,
  maxHigh: 5,
  blockOnSecrets: true,
};

/**
 * Evaluates scan counts against a policy configuration.
 *
 * @param {{ criticalCount: number, highCount: number, openSecretsCount: number }} counts
 * @param {{ policyVersion?: number, maxCritical?: number, maxHigh?: number, blockOnSecrets?: boolean }} policy
 */
function evaluatePolicy(counts = {}, policy = {}) {
  const critical = Number(counts.criticalCount || 0);
  const high = Number(counts.highCount || 0);
  const openSecrets = Number(counts.openSecretsCount || 0);

  const policyVersion = Number(policy.policyVersion ?? DEFAULT_POLICY.policyVersion);
  const maxCritical = Number(policy.maxCritical ?? DEFAULT_POLICY.maxCritical);
  const maxHigh = Number(policy.maxHigh ?? DEFAULT_POLICY.maxHigh);
  const blockOnSecrets = policy.blockOnSecrets ?? DEFAULT_POLICY.blockOnSecrets;

  const checks = [
    {
      ruleName: 'MAX_CRITICAL_VULNS',
      passed: critical <= maxCritical,
      actual: critical,
      threshold: `<= ${maxCritical}`,
      reason:
        critical <= maxCritical
          ? `${critical} open critical vulnerabilities within limit (${maxCritical}).`
          : `${critical} open critical vulnerabilities exceed allowed threshold of ${maxCritical}.`,
    },
    {
      ruleName: 'MAX_HIGH_VULNS',
      passed: high <= maxHigh,
      actual: high,
      threshold: `<= ${maxHigh}`,
      reason:
        high <= maxHigh
          ? `${high} open high vulnerabilities within limit (${maxHigh}).`
          : `${high} open high vulnerabilities exceed allowed threshold of ${maxHigh}.`,
    },
    {
      ruleName: 'NO_OPEN_SECRETS',
      passed: !blockOnSecrets || openSecrets === 0,
      actual: openSecrets,
      threshold: blockOnSecrets ? '0' : 'disabled',
      reason: !blockOnSecrets
        ? `Secret blocking is disabled (${openSecrets} open secret findings).`
        : openSecrets === 0
          ? 'No open secret findings detected.'
          : `${openSecrets} open secret finding(s) detected while secret blocking is enabled.`,
    },
  ];

  const decision = checks.every((c) => c.passed) ? 'PASS' : 'FAIL';

  return {
    decision,
    policyVersion,
    evaluatedAt: new Date(),
    thresholds: { maxCritical, maxHigh, blockOnSecrets },
    counts: { critical, high, openSecrets },
    checks,
  };
}

module.exports = { DEFAULT_POLICY, evaluatePolicy };
