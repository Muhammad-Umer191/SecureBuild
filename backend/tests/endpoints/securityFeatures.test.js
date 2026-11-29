const crypto = require('crypto');
const request = require('supertest');
const app = require('../../src/app');
const config = require('../../src/config');
const { AuditLog, Finding, Repo, Scan, User, Organization } = require('../../src/models');

jest.mock('../../src/worker/index', () => ({
  dispatchScanJob: jest.fn(() => ({ on: jest.fn(), send: jest.fn(), unref: jest.fn() })),
}));

const keyPair = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const originalPrivateKey = config.reportSigning.privateKey;
config.reportSigning.privateKey = keyPair.privateKey;
config.reportSigning.keyId = 'test-key';

let counter = 0;
async function register(role = 'viewer') {
  counter += 1;
  const response = await request(app).post('/api/auth/register').send({
    name: `Feature User ${counter}`,
    email: `feature-user-${counter}@example.com`,
    password: 'Password1!',
    role,
  });
  if (response.status !== 201) throw new Error(JSON.stringify(response.body));
  return {
    token: response.body.token,
    userId: response.body.user.id,
    auth: { Authorization: `Bearer ${response.body.token}` },
    response,
  };
}

async function seedRepo(userId) {
  const repo = await Repo.create({
    owner: userId,
    url: 'https://github.com/acme/security-feature-test',
    name: 'acme/security-feature-test',
    status: 'idle',
  });
  const scan = await Scan.create({
    repo: repo._id,
    status: 'completed',
    finishedAt: new Date('2026-01-02T03:04:05.000Z'),
    findingsCount: 1,
  });
  const finding = await Finding.create({
    repo: repo._id,
    scan: scan._id,
    vulnId: 'GHSA-test-1234',
    cveIds: ['CVE-2026-1234'],
    summary: 'Example vulnerability',
    package: { name: 'example', version: '1.0.0', ecosystem: 'npm', purl: 'pkg:npm/example@1.0.0' },
    severity: 'high',
    score: 7.5,
    status: 'open',
  });
  return { repo, scan, finding };
}

afterAll(() => {
  config.reportSigning.privateKey = originalPrivateKey;
});

describe('backend security features', () => {
  test('registration always creates a viewer and viewers cannot mutate repo or finding data', async () => {
    const viewer = await register('admin');
    expect(viewer.response.body.user.role).toBe('viewer');
    expect((await request(app).get('/api/auth/me').set(viewer.auth)).body.user.role).toBe('viewer');

    const repo = await seedRepo(viewer.userId);
    expect((await request(app).post('/api/scan/addRepo').set(viewer.auth)
      .send({ url: 'https://github.com/acme/new-repo', organizationId: 'a'.repeat(24) })).status).toBe(403);
    expect((await request(app).patch(`/api/vulnerability/${repo.finding._id}`).set(viewer.auth)
      .send({ status: 'ignored', reason: 'Reviewed by team' })).status).toBe(403);

    const read = await request(app).get(`/api/vulnerability/show/${repo.repo._id}`).set(viewer.auth);
    expect(read.status).toBe(200);
    expect(read.body.total).toBe(1);
  });

  test('admin role management is audited and audit records cannot be changed or deleted', async () => {
    const admin = await register();
    const target = await register();
    await User.updateOne({ _id: admin.userId }, { $set: { role: 'admin' } });
    const organization = await Organization.create({
      name: `Audit org ${counter}`,
      createdBy: admin.userId,
      members: [{ user: admin.userId, role: 'admin' }],
    });
    await User.updateOne({ _id: admin.userId }, { $addToSet: { organizations: organization._id }, $set: { activeOrganization: organization._id } });

    const changed = await request(app).patch(`/api/auth/users/${target.userId}/role`)
      .set(admin.auth).send({ role: 'analyst' });
    expect(changed.status).toBe(200);
    expect(changed.body.user.role).toBe('analyst');
    const selfDemotion = await request(app).patch(`/api/auth/users/${admin.userId}/role`)
      .set(admin.auth).send({ role: 'viewer' });
    expect(selfDemotion.status).toBe(409);
    expect(selfDemotion.body.error.code).toBe('LAST_ADMIN');
    expect((await request(app).get('/api/audit').set(admin.auth)).body.items)
      .toEqual(expect.arrayContaining([expect.objectContaining({ action: 'user.role_change' })]));
    expect((await request(app).get('/api/audit').set(target.auth)).status).toBe(403);

    const entry = await AuditLog.findOne({ action: 'user.role_change' });
    await expect(AuditLog.updateOne({ _id: entry._id }, { $set: { action: 'tampered' } }))
      .rejects.toThrow('append-only');
    await expect(AuditLog.deleteOne({ _id: entry._id })).rejects.toThrow('append-only');
  });

  test('signed JSON and PDF exports verify against the configured RSA public key', async () => {
    const viewer = await register();
    const { repo } = await seedRepo(viewer.userId);

    const jsonResponse = await request(app).get(`/api/vulnerability/export/${repo._id}?format=json`).set(viewer.auth);
    expect(jsonResponse.status).toBe(200);
    expect(jsonResponse.headers['content-disposition']).toContain('.json');
    expect(jsonResponse.body.signature).toMatchObject({ algorithm: 'RSA-SHA256', keyId: 'test-key' });
    expect(crypto.verify(
      'RSA-SHA256',
      Buffer.from(JSON.stringify(jsonResponse.body.report)),
      keyPair.publicKey,
      Buffer.from(jsonResponse.body.signature.value, 'base64'),
    )).toBe(true);
    expect(JSON.stringify(jsonResponse.body)).not.toContain('ignore');

    const pdfResponse = await request(app).get(`/api/vulnerability/export/${repo._id}?format=pdf`).set(viewer.auth);
    expect(pdfResponse.status).toBe(200);
    expect(pdfResponse.headers['content-type']).toMatch(/application\/pdf/);
    expect(pdfResponse.body.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdfResponse.body.toString('latin1')).toContain('/EmbeddedFiles');
  });

  test('repo removal is soft, hides the repo and its findings, and permits re-adding the same URL', async () => {
    const analyst = await register();
    await User.updateOne({ _id: analyst.userId }, { $set: { role: 'analyst' } });
    const { repo, finding } = await seedRepo(analyst.userId);
    const organization = await require('../../src/models').Organization.create({
      name: `Feature org ${counter}`,
      createdBy: analyst.userId,
      members: [{ user: analyst.userId, role: 'analyst' }],
    });
    await User.updateOne({ _id: analyst.userId }, { $addToSet: { organizations: organization._id }, $set: { activeOrganization: organization._id } });

    const removed = await request(app).delete(`/api/scan/${repo._id}`).set(analyst.auth);
    expect(removed.status).toBe(200);
    expect(removed.body.repo.deletedAt).toBeTruthy();
    expect((await Repo.findById(repo._id)).deletedAt).toBeTruthy();
    expect(await Finding.findById(finding._id)).toBeTruthy();
    expect((await request(app).get('/api/scan/fetchRepos').set(analyst.auth)).body.items).toHaveLength(0);
    expect((await request(app).get(`/api/vulnerability/show/${repo._id}`).set(analyst.auth)).status).toBe(404);

    const addedAgain = await request(app).post('/api/scan/addRepo').set(analyst.auth)
      .send({ url: repo.url, organizationId: String(organization._id) });
    expect(addedAgain.status).toBe(201);
  });
});
