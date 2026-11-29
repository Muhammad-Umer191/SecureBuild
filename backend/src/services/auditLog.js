const { AuditLog } = require('../models');

function appendAuditLog({ actor = null, actorRole = null, action, resourceType, resourceId = null, details = {} }) {
  return AuditLog.create({ actor, actorRole, action, resourceType, resourceId, details });
}

module.exports = { appendAuditLog };
