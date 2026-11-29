// scanQueries.js – all DB operations for the scan / repo layer.
const { Repo, Scan, Finding, Component } = require('../models');

async function createRepo({ owner, organization, url, name, status = 'idle' }) {
  return Repo.create({ owner, organization, url, name, status });
}

async function findRepoByOwnerAndUrl(owner, url) {
  return Repo.findOne({ owner, url, deletedAt: null });
}

async function findReposByOwner(owner, includeAll = false, organizations = []) {
  const filter = { deletedAt: null };
  if (!includeAll) filter.$or = [{ owner }, { organization: { $in: organizations } }];
  return Repo.find(filter)
    .sort({ createdAt: -1 })
    .populate('lastScan', 'status commitSha startedAt finishedAt findingsCount componentsCount');
}

async function findReposByOrganization(organization) {
  return Repo.find({ organization, deletedAt: null })
    .sort({ createdAt: -1 })
    .populate('lastScan', 'status commitSha startedAt finishedAt findingsCount componentsCount');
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

module.exports = {
  createRepo,
  findRepoByOwnerAndUrl,
  findReposByOwner,
  findReposByOrganization,
  softDeleteRepo,
  createScan,
  replaceFindingsForScan,
  replaceComponentsForScan,
};
