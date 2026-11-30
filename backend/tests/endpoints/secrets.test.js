const request = require('supertest');
const app = require('../../src/app');
const { Repo, Scan, SecretFinding, AuditLog, User } = require('../../src/models');

let counter = 0;
async function registerUser(role = 'analyst') {
  counter += 1;
  const email = `sec_user_${counter}_${Date.now()}@test.com`;
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name: 'Secret Tester', email, password: 'Password1!' });
  await User.updateOne({ _id: res.body.user.id }, { $set: { role } });
  return { token: res.body.token, userId: res.body.user.id };
}

async function seedRepoWithSecrets(ownerId) {
  const repo = await Repo.create({
    owner: ownerId,
    url: 'https://github.com/acme/secret-test',
    name: 'acme/secret-test',
    status: 'idle',
  });
  const scan = await Scan.create({
    repo: repo._id,
    status: 'completed',
    commitSha: 'bbb222',
    startedAt: new Date(),
    finishedAt: new Date(),
    secretsCount: 2,
  });
  repo.lastScan = scan._id;
  await repo.save();

  const s1 = await SecretFinding.create({
    repo: repo._id,
    scan: scan._id,
    ruleId: 'AWS_ACCESS_KEY',
    ruleName: 'AWS Access Key ID',
    severity: 'critical',
    file: '.env',
    line: 1,
    redactedMatch: 'AKIA****MPLE',
    reason: 'Detected AWS key.',
    recommendedAction: 'Rotate key.',
    status: 'open',
  });
  const s2 = await SecretFinding.create({
    repo: repo._id,
    scan: scan._id,
    ruleId: 'HARDCODED_SECRET',
    ruleName: 'Hardcoded Secret or Password Assignment',
    severity: 'high',
    file: 'config.js',
    line: 5,
    redactedMatch: 'Supe****s99!',
    reason: 'Detected hardcoded password.',
    recommendedAction: 'Use env vars.',
    status: 'ignored',
    ignore: { reason: 'Sample test fixture', by: ownerId, at: new Date() },
  });

  return { repo, s1, s2 };
}

describe('Secrets endpoints (/api/secrets)', () => {
  it('lists open secret findings with severity counts and filters', async () => {
    const { token, userId } = await registerUser('analyst');
    const { repo } = await seedRepoWithSecrets(userId);

    const openRes = await request(app)
      .get(`/api/secrets/show/${repo._id}`)
      .set('Authorization', `Bearer ${token}`);

    expect(openRes.status).toBe(200);
    expect(openRes.body.total).toBe(1);
    expect(openRes.body.counts).toMatchObject({ critical: 1, high: 0 });
    expect(openRes.body.items[0]).toMatchObject({
      ruleId: 'AWS_ACCESS_KEY',
      redactedMatch: 'AKIA****MPLE',
      status: 'open',
    });

    const allRes = await request(app)
      .get(`/api/secrets/show/${repo._id}?status=all`)
      .set('Authorization', `Bearer ${token}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.total).toBe(2);
  });

  it('allows analyst to ignore/reopen a secret and records an audit log', async () => {
    const { token, userId } = await registerUser('analyst');
    const { repo, s1 } = await seedRepoWithSecrets(userId);

    const ignoreRes = await request(app)
      .patch(`/api/secrets/${s1._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'ignored', reason: 'Verified dummy demo key' });

    expect(ignoreRes.status).toBe(200);
    expect(ignoreRes.body.status).toBe('ignored');
    expect(ignoreRes.body.ignore.reason).toBe('Verified dummy demo key');

    const logs = await AuditLog.find({ action: 'secret.status_change' }).lean();
    expect(logs).toHaveLength(1);
    expect(logs[0].details).toMatchObject({ repoId: repo._id.toString(), ruleId: 'AWS_ACCESS_KEY', status: 'ignored' });
  });

  it('blocks viewer from ignoring a secret finding (403 FORBIDDEN)', async () => {
    const { token, userId } = await registerUser('viewer');
    const { s1 } = await seedRepoWithSecrets(userId);

    const res = await request(app)
      .patch(`/api/secrets/${s1._id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'ignored', reason: 'Should be blocked' });

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });
});
