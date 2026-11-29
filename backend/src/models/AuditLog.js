const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    actor: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actorRole: {
      type: String,
      enum: ['admin', 'analyst', 'viewer', null],
      default: null,
    },
    organization: { type: mongoose.Schema.Types.ObjectId, ref: 'Organization', default: null, index: true },
    action: {
      type: String,
      required: true,
      maxlength: 100,
    },
    resourceType: {
      type: String,
      required: true,
      maxlength: 50,
    },
    resourceId: {
      type: String,
      default: null,
      maxlength: 100,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

auditLogSchema.index({ createdAt: -1, _id: -1 });

auditLogSchema.pre('save', function preventAuditMutation(next) {
  if (!this.isNew) return next(new Error('Audit log entries are append-only'));
  return next();
});

auditLogSchema.pre(
  [
    'updateOne',
    'updateMany',
    'findOneAndUpdate',
    'findOneAndReplace',
    'findOneAndRemove',
    'replaceOne',
    'deleteOne',
    'deleteMany',
    'findOneAndDelete',
  ],
  function preventAuditQueryMutation(next) {
    return next(new Error('Audit log entries are append-only'));
  },
);

module.exports = mongoose.model('AuditLog', auditLogSchema);
