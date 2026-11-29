const { AuditLog } = require('../models');

function appendAuditLog({ actor = null, actorRole = null, organization = null, action, resourceType, resourceId = null, details = {} }) {
  return AuditLog.create({ actor, actorRole, organization, action, resourceType, resourceId, details });
}

module.exports = { appendAuditLog };
