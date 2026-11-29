const ApiError = require('../utils/ApiError');
const componentQueries = require('../queries/componentQueries');
const { buildSbom, sbomFileName } = require('../services/sbomExport');
const { appendAuditLog } = require('../services/auditLog');

/**
 * GET /api/component/show/:repoId
 * Components (SBOM) of a repo with filters, sorting, paging and summary totals.
 */
exports.listComponents = async (req, res, next) => {
  try {
    const result = await componentQueries.listComponents(req.repo._id, req.query);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /api/component/export/:repoId?format=cyclonedx
 * Downloads the repo's SBOM as a CycloneDX 1.5 JSON file.
 */
exports.exportSbom = async (req, res, next) => {
  try {
    const { components, findings, latestScan } = await componentQueries.loadSbomData(req.repo._id);
    if (!latestScan && !components.length) {
      throw new ApiError(404, 'NO_SCAN', 'This repository has not been scanned yet');
    }
    const bom = buildSbom({ repo: req.repo, scan: latestScan, components, findings });

    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.repo.organization?.members?.find((member) => String(member.user) === String(req.user._id))?.role || req.user.role,
      organization: req.repo.organization?._id || req.repo.organization,
      action: 'sbom.export',
      resourceType: 'repo',
      resourceId: String(req.repo._id),
      details: { components: bom.components.length, vulnerabilities: bom.vulnerabilities.length },
    });

    res.set('Content-Type', 'application/vnd.cyclonedx+json; charset=utf-8');
    res.set('Content-Disposition', `attachment; filename="${sbomFileName(req.repo)}"`);
    res.set('Cache-Control', 'no-store');
    return res.send(JSON.stringify(bom, null, 2));
  } catch (err) {
    return next(err);
  }
};
