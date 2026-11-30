const request = require('supertest');
const app = require('../../src/app');
const { AuditLog, Finding, Repo, Scan, SecretFinding, User } = require('../../src/models');

let counter = 0;
async function registerUser(role = 'admin') {
  counter += 1;
  const email = `pol_${counter}_${Date.now()}@test.com`;
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Policy Tester', email, password: 'Password1!' });
  await User.updateOne({ _id: res.body.user.id }, { $set: { role } });
  return { token: res.body.token, userId: res.body.user.id };
}

async function seedRepo(ownerId, { criticalCount = 0, secretCount = 0 } = {}) {
  const repo = await Repo.create({
    owner: ownerId,
    url: `https://github.com/acme/policy-${Date.now()}-${Math.random()}`,
    name: 'acme/policy-repo',
    status: 'idle',
  });
  const scan = await Scan.create({
    repo: repo._id,
    status: 'completed',
    commitSha: 'ccc333',
    startedAt: new Date(),
    finishedAt: new Date(),
  });
  repo.lastScan = scan._id;
  await repo.save();

  for (let i = 0; i < criticalCount; i += 1) {
    await Finding.create({
      repo: repo._id,
      scan: scan._id,
      vulnId: `GHSA-crit-${i}`,
      summary: 'Critical vuln',
      package: { name: 'lodash', version: '4.17.11', ecosystem: 'npm', purl: 'pkg:npm/lodash@4.17.11' },
      severity: 'critical',
      score: 9.8,
      status: 'open',
    });
  }

  for (let i = 0; i < secretCount; i += 1) {
    await SecretFinding.create({
      repo: repo._id,
      scan: scan._id,
      ruleId: 'AWS_ACCESS_KEY',
      ruleName: 'AWS Access Key ID',
      severity: 'critical',
      file: '.env',
      line: i + 1,
      redactedMatch: 'AKIA****MPLE',
      reason: 'Seeded secret',
      recommendedAction: 'Rotate key',
      status: 'open',
    });
  }

  return { repo, scan };
}

describe('FR-5 / T6: Policy Gate endpoints (/api/policy)', () => {
  it('allows admin to update policy, blocks non-admin, and flips repo FAIL -> PASS traceably', async () => {
    const admin = await registerUser('admin');
    const analyst = await registerUser('analyst');
    const { repo } = await seedRepo(admin.userId, { criticalCount: 1, secretCount: 0 });

    // Non-admin cannot change policy rules (403 FORBIDDEN)
    const denied = await request(app)
      .put('/api/policy')
      .set('Authorization', `Bearer ${analyst.token}`)
      .send({ maxCritical: 5, maxHigh: 5, blockOnSecrets: true });
    expect(denied.status).toBe(403);

    // 1. Evaluate with default maxCritical=0 -> FAIL
    const failRes = await request(app)
      .post(`/api/policy/evaluate/${repo._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(failRes.status).toBe(200);
    expect(failRes.body.policyResult.decision).toBe('FAIL');
    expect(failRes.body.policyResult.policyVersion).toBe(1);

    // 2. Admin updates maxCritical=2 -> increments policyVersion to 2 and logs in AuditLog
    const updateRes = await request(app)
      .put('/api/policy')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ maxCritical: 2, maxHigh: 5, blockOnSecrets: true });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.policyVersion).toBe(2);

    // 3. Re-evaluate -> PASS under v2
    const passRes = await request(app)
      .post(`/api/policy/evaluate/${repo._id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(passRes.status).toBe(200);
    expect(passRes.body.policyResult.decision).toBe('PASS');
    expect(passRes.body.policyResult.policyVersion).toBe(2);

    const auditUpdates = await AuditLog.find({ action: 'policy.update' }).lean();
    const auditEvals = await AuditLog.find({ action: 'policy.evaluate' }).lean();
    expect(auditUpdates).toHaveLength(1);
    expect(auditEvals).toHaveLength(2);
  });
});
