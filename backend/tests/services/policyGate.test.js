const { evaluatePolicy } = require('../../src/services/policyGate');

describe('FR-5 / T6: evaluatePolicy unit tests', () => {
  test('returns PASS when all counts are within thresholds', () => {
    const res = evaluatePolicy(
      { criticalCount: 0, highCount: 2, openSecretsCount: 0 },
      { policyVersion: 1, maxCritical: 0, maxHigh: 5, blockOnSecrets: true },
    );

    expect(res.decision).toBe('PASS');
    expect(res.policyVersion).toBe(1);
    expect(res.checks.every((c) => c.passed)).toBe(true);
  });

  test('returns FAIL with explainable reasons when critical, high, or secret limits are exceeded', () => {
    const res = evaluatePolicy(
      { criticalCount: 2, highCount: 6, openSecretsCount: 1 },
      { policyVersion: 3, maxCritical: 0, maxHigh: 5, blockOnSecrets: true },
    );

    expect(res.decision).toBe('FAIL');
    expect(res.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ ruleName: 'MAX_CRITICAL_VULNS', passed: false, actual: 2 }),
        expect.objectContaining({ ruleName: 'MAX_HIGH_VULNS', passed: false, actual: 6 }),
        expect.objectContaining({ ruleName: 'NO_OPEN_SECRETS', passed: false, actual: 1 }),
      ]),
    );
  });

  test('passes when blockOnSecrets is disabled even if secrets are present', () => {
    const res = evaluatePolicy(
      { criticalCount: 0, highCount: 0, openSecretsCount: 2 },
      { policyVersion: 2, maxCritical: 0, maxHigh: 5, blockOnSecrets: false },
    );

    expect(res.decision).toBe('PASS');
    expect(res.checks.find((c) => c.ruleName === 'NO_OPEN_SECRETS')).toMatchObject({
      passed: true,
      threshold: 'disabled',
    });
  });
});
