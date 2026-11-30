// scanQueries.js – all DB operations for the scan / repo layer.
const { Repo, Scan, Finding, SecretFinding, Component, User } = require('../models');

async function createRepo({ owner, url, name, status = 'idle' }) {
  return Repo.create({ owner, url, name, status });
}

async function findRepoByOwnerAndUrl(owner, url) {
  return Repo.findOne({ owner, url, deletedAt: null });
}

async function findReposByOrganization(organization) {
  const members = await User.distinct('_id', { organization });
  const filter = { deletedAt: null, owner: { $in: members } };
  return Repo.find(filter)
    .sort({ createdAt: -1 })
    .populate('lastScan', 'status commitSha startedAt finishedAt findingsCount componentsCount secretsCount policyResult');
}

async function softDeleteRepo(repo) {
  repo.deletedAt = new Date();
  await repo.save();
  return repo;
}

async function createScan(data) {
  return Scan.create(data);
}

// Saves a scan's findings: upserts by vulnId (so an "ignored" status is never reset)
// and removes findings the latest scan no longer reports.
async function replaceFindingsForScan(repoId, scanId, findings = []) {
  for (const f of findings) {
    await Finding.findOneAndUpdate(
      { repo: repoId, vulnId: f.vulnId },
      {
        $set:        { scan: scanId, ...f, repo: repoId },
        $setOnInsert: { status: 'open', ignore: null, firstSeenAt: new Date() },
      },
      { upsert: true, new: true },
    );
  }
  await Finding.deleteMany({ repo: repoId, vulnId: { $nin: findings.map((f) => f.vulnId) } });
  return findings.length;
}

// Replaces the SBOM (always the latest full snapshot).
async function replaceComponentsForScan(repoId, scanId, components = []) {
  await Component.deleteMany({ repo: repoId });
  if (!components.length) return 0;
  await Component.insertMany(
    components.map((c) => ({ ...c, repo: repoId, scan: scanId })),
    { ordered: false },
  );
  return components.length;
}

// Saves a scan's redacted secrets: upserts by (ruleId, file, line) so ignore state persists.
async function replaceSecretsForScan(repoId, scanId, secrets = []) {
  const seenKeys = new Set();
  for (const s of secrets) {
    const key = `${s.ruleId}:${s.file}:${s.line}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);

    await SecretFinding.findOneAndUpdate(
      { repo: repoId, ruleId: s.ruleId, file: s.file, line: s.line },
      {
        $set: { scan: scanId, ...s, repo: repoId },
        $setOnInsert: { status: 'open', ignore: null, firstSeenAt: new Date() },
      },
      { upsert: true, new: true },
    );
  }

  // Delete secret findings that were removed from the repository in the latest scan.
  const existing = await SecretFinding.find({ repo: repoId }).select('_id ruleId file line').lean();
  const staleIds = existing
    .filter((doc) => !seenKeys.has(`${doc.ruleId}:${doc.file}:${doc.line}`))
    .map((doc) => doc._id);
  if (staleIds.length) {
    await SecretFinding.deleteMany({ _id: { $in: staleIds } });
  }
  return seenKeys.size;
}

/** Marks interrupted queued/running scans as failed on server startup so repos cannot stay stuck. */
async function recoverStaleScans() {
  const now = new Date();
  const [scanRes, repoRes] = await Promise.all([
    Scan.updateMany(
      { status: { $in: ['queued', 'running'] } },
      { $set: { status: 'failed', error: 'Scan interrupted by server restart', finishedAt: now } },
    ),
    Repo.updateMany(
      { status: 'scanning', deletedAt: null },
      { $set: { status: 'error' } },
    ),
  ]);
  return { scansRecovered: scanRes.modifiedCount, reposRecovered: repoRes.modifiedCount };
}

module.exports = {
  createRepo,
  findRepoByOwnerAndUrl,
  findReposByOrganization,
  softDeleteRepo,
  createScan,
  replaceFindingsForScan,
  replaceSecretsForScan,
  replaceComponentsForScan,
  recoverStaleScans,
};
