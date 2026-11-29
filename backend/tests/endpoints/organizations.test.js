const request = require('supertest');
const app = require('../../src/app');
const { User, Organization, Repo, Scan, Finding } = require('../../src/models');

let sequence = 0;
async function account(role = 'viewer') {
  sequence += 1;
  const email = `organization-user-${sequence}@example.com`;
  const response = await request(app).post('/api/auth/register')
    .send({ name: `Org User ${sequence}`, email, password: 'Password1!' });
  if (response.status !== 201) throw new Error(`Account setup failed: ${response.status} ${JSON.stringify(response.body)}`);
  await User.updateOne({ _id: response.body.user.id }, { $set: { role } });
  return { token: response.body.token, email, id: response.body.user.id };
}
const auth = (token) => ({ Authorization: `Bearer ${token}` });

describe('Organization endpoints', () => {
  it('requires authentication for every organization endpoint', async () => {
    expect((await request(app).get('/api/organizations')).status).toBe(401);
    expect((await request(app).get('/api/organizations/available')).status).toBe(401);
    expect((await request(app).post('/api/organizations').send({ name: 'No auth' })).status).toBe(401);
    expect((await request(app).post(`/api/organizations/${'a'.repeat(24)}/approve`).send({ email: 'a@example.test' })).status).toBe(401);
    expect((await request(app).post(`/api/organizations/${'a'.repeat(24)}/join`)).status).toBe(401);
    expect((await request(app).patch('/api/organizations/active').send({ organizationId: 'a'.repeat(24) })).status).toBe(401);
  });

  it('allows an admin to create an organization and returns the creator as its admin', async () => {
    const admin = await account('admin');
    const created = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Acme Security' });
    expect(created.status).toBe(201);
    expect(created.body.organization).toMatchObject({ name: 'Acme Security', role: 'admin' });
    const list = await request(app).get('/api/organizations').set(auth(admin.token));
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([created.body.organization]);
    const storedUser = await User.findById(admin.id);
    expect(storedUser.organizations.map(String)).toContain(created.body.organization.id);
  });

  it('lets a regular account create its own organization as its organization admin', async () => {
    const user = await account('viewer');
    const created = await request(app).post('/api/organizations').set(auth(user.token)).send({ name: 'Personal Org' });
    expect(created.status).toBe(201);
    expect(created.body.organization).toMatchObject({ name: 'Personal Org', role: 'admin' });
    expect((await request(app).get('/api/organizations').set(auth(user.token))).body.items)
      .toEqual([created.body.organization]);
  });

  it('returns validation errors for invalid organization names', async () => {
    const user = await account();
    const invalid = await request(app).post('/api/organizations').set(auth(user.token)).send({ name: '   ' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('keeps an unapproved organization hidden and requires explicit join after approval', async () => {
    const admin = await account('admin');
    const member = await account('viewer');
    const create = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Private Org' });
    const id = create.body.organization.id;

    expect((await request(app).get('/api/organizations/available').set(auth(member.token))).body.items).toEqual([]);
    const hiddenJoin = await request(app).post(`/api/organizations/${id}/join`).set(auth(member.token));
    expect(hiddenJoin.status).toBe(404);
    expect(hiddenJoin.body.error.code).toBe('NOT_FOUND');

    const approve = await request(app).post(`/api/organizations/${id}/approve`).set(auth(admin.token))
      .send({ email: member.email.toUpperCase(), role: 'analyst' });
    expect(approve.status).toBe(200);
    expect(approve.body).toEqual({ message: 'Email approved', email: member.email });
    expect((await request(app).get('/api/organizations').set(auth(member.token))).body.items).toEqual([]);
    expect((await request(app).get('/api/organizations/available').set(auth(member.token))).body.items)
      .toEqual([{ id, name: 'Private Org' }]);

    const join = await request(app).post(`/api/organizations/${id}/join`).set(auth(member.token));
    expect(join.status).toBe(200);
    expect(join.body.organization).toMatchObject({ id, name: 'Private Org', role: 'analyst' });
    expect((await request(app).get('/api/organizations').set(auth(member.token))).body.items)
      .toEqual([{ id, name: 'Private Org', role: 'analyst', active: true }]);
    const stored = await User.findById(member.id);
    expect(stored.organizations.map(String)).toContain(id);
    const repeatedJoin = await request(app).post(`/api/organizations/${id}/join`).set(auth(member.token));
    expect(repeatedJoin.status).toBe(200);
    expect((await Organization.findById(id)).members.filter((m) => String(m.user) === member.id)).toHaveLength(1);
    expect((await request(app).get('/api/auth/me').set(auth(member.token))).body.user.activeOrganizationId).toBe(id);
  });

  it('allows only organization admins to approve emails and supports role changes by email', async () => {
    const admin = await account('admin');
    const member = await account();
    const org = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Role Org' });
    const id = org.body.organization.id;
    const denied = await request(app).post(`/api/organizations/${id}/approve`).set(auth(member.token))
      .send({ email: 'anyone@example.com' });
    expect(denied.status).toBe(404);
    expect(denied.body.error.code).toBe('NOT_FOUND');

    const approved = await request(app).post(`/api/organizations/${id}/approve`).set(auth(admin.token))
      .send({ email: member.email, role: 'viewer' });
    expect(approved.status).toBe(200);
    const changed = await request(app).post(`/api/organizations/${id}/approve`).set(auth(admin.token))
      .send({ email: member.email, role: 'admin' });
    expect(changed.status).toBe(200);
    const stored = await Organization.findById(id);
    expect(stored.approvedEmails).toHaveLength(1);
    expect(stored.approvedEmails[0].role).toBe('admin');
  });

  it('shares repositories and finding actions within joined organizations while hiding them from others', async () => {
    const admin = await account('admin');
    const analyst = await account('viewer');
    const stranger = await account('viewer');
    const createdOrg = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Shared Repo Org' });
    const orgId = createdOrg.body.organization.id;
    await request(app).post(`/api/organizations/${orgId}/approve`).set(auth(admin.token))
      .send({ email: analyst.email, role: 'analyst' });
    await request(app).post(`/api/organizations/${orgId}/join`).set(auth(analyst.token)).expect(200);

    const repo = await Repo.create({
      owner: admin.id, organization: orgId, url: 'https://github.com/acme/shared-app', name: 'acme/shared-app',
    });
    const scan = await Scan.create({ repo: repo._id, status: 'completed', finishedAt: new Date() });
    const finding = await Finding.create({
      repo: repo._id, scan: scan._id, vulnId: 'GHSA-org-shared', summary: 'Shared finding',
      package: { name: 'example', version: '1.0.0', ecosystem: 'npm', purl: 'pkg:npm/example@1.0.0' },
      severity: 'high', status: 'open',
    });

    const repos = await request(app).get('/api/scan/fetchRepos').set(auth(analyst.token));
    expect(repos.status).toBe(200);
    expect(repos.body.items.map((item) => item.name)).toContain('acme/shared-app');
    expect((await request(app).get('/api/vulnerability/show/' + repo._id).set(auth(analyst.token))).status).toBe(200);
    expect((await request(app).get(`/api/vulnerability/${finding._id}`).set(auth(analyst.token))).status).toBe(200);
    const updated = await request(app).patch(`/api/vulnerability/${finding._id}`).set(auth(analyst.token))
      .send({ status: 'ignored', reason: 'Reviewed by org analyst' });
    expect(updated.status).toBe(200);
    expect(updated.body.status).toBe('ignored');

    const hiddenList = await request(app).get('/api/scan/fetchRepos').set(auth(stranger.token));
    expect(hiddenList.status).toBe(200);
    expect(hiddenList.body.items).toEqual([]);
    expect((await request(app).get(`/api/vulnerability/show/${repo._id}`).set(auth(stranger.token))).status).toBe(404);
    expect((await request(app).get(`/api/vulnerability/${finding._id}`).set(auth(stranger.token))).status).toBe(404);
  });

  it('returns structured validation errors for malformed IDs, email, and role', async () => {
    const admin = await account('admin');
    const badId = await request(app).post('/api/organizations/not-an-id/approve').set(auth(admin.token))
      .send({ email: 'person@example.test' });
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');
    const org = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Validation Org' });
    for (const body of [{ email: 'bad-email' }, { email: 'user@example.test', role: 'owner' }]) {
      const invalid = await request(app).post(`/api/organizations/${org.body.organization.id}/approve`)
        .set(auth(admin.token)).send(body);
      expect(invalid.status).toBe(400);
      expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('lets members switch active organization and persists the selected role and context', async () => {
    const user = await account();
    const first = await request(app).post('/api/organizations').set(auth(user.token)).send({ name: 'First context' });
    const second = await request(app).post('/api/organizations').set(auth(user.token)).send({ name: 'Second context' });
    const switched = await request(app).patch('/api/organizations/active').set(auth(user.token))
      .send({ organizationId: first.body.organization.id });
    expect(switched.status).toBe(200);
    expect(switched.body.organization).toMatchObject({ id: first.body.organization.id, role: 'admin', active: true });
    const me = await request(app).get('/api/auth/me').set(auth(user.token));
    expect(me.body.user.activeOrganizationId).toBe(first.body.organization.id);
    expect(me.body.user.role).toBe('admin');
    const otherUser = await account();
    const forbidden = await request(app).patch('/api/organizations/active').set(auth(otherUser.token))
      .send({ organizationId: second.body.organization.id });
    expect(forbidden.status).toBe(404);
  });

  it('scopes audit log access and entries to the selected organization for admins and analysts', async () => {
    const admin = await account();
    const analyst = await account();
    const viewer = await account();
    const first = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Audit scope A' });
    const firstId = first.body.organization.id;
    await request(app).post(`/api/organizations/${firstId}/approve`).set(auth(admin.token)).send({ email: analyst.email, role: 'analyst' });
    await request(app).post(`/api/organizations/${firstId}/approve`).set(auth(admin.token)).send({ email: viewer.email, role: 'viewer' });
    await request(app).post(`/api/organizations/${firstId}/join`).set(auth(analyst.token));
    await request(app).post(`/api/organizations/${firstId}/join`).set(auth(viewer.token));
    const second = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'Audit scope B' });
    const secondId = second.body.organization.id;

    const analystLog = await request(app).get('/api/audit').set(auth(analyst.token));
    expect(analystLog.status).toBe(200);
    expect(analystLog.body.items.every((entry) => entry.organization === firstId)).toBe(true);
    const viewerLog = await request(app).get('/api/audit').set(auth(viewer.token));
    expect(viewerLog.status).toBe(403);
    const switched = await request(app).patch('/api/organizations/active').set(auth(admin.token)).send({ organizationId: secondId });
    expect(switched.status).toBe(200);
    const scoped = await request(app).get('/api/audit').set(auth(admin.token));
    expect(scoped.status).toBe(200);
    expect(scoped.body.items.every((entry) => entry.organization === secondId)).toBe(true);
    expect(scoped.body.items.some((entry) => entry.organization === firstId)).toBe(false);
  });

  it('returns conflict when the same admin creates the same organization twice', async () => {
    const admin = await account('admin');
    await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'One Org' });
    const duplicate = await request(app).post('/api/organizations').set(auth(admin.token)).send({ name: 'One Org' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe('DUPLICATE');
  });
});
