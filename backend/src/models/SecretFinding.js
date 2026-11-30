const mongoose = require('mongoose');

const ignoreSubSchema = new mongoose.Schema(
  {
    reason: { type: String, required: true },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const secretFindingSchema = new mongoose.Schema(
  {
    repo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repo',
      required: true,
      index: true,
    },
    scan: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Scan',
      required: true,
    },
    ruleId: { type: String, required: true },
    ruleName: { type: String, required: true },
    severity: {
      type: String,
      enum: ['critical', 'high', 'medium', 'low'],
      default: 'high',
    },
    file: { type: String, required: true },
    line: { type: Number, required: true, min: 1 },
    // Always masked before saving (e.g., AKIA****MPLE). Raw secrets are never stored.
    redactedMatch: { type: String, required: true },
    reason: { type: String, required: true },
    recommendedAction: { type: String, required: true },
    firstSeenAt: { type: Date, default: Date.now },
    status: {
      type: String,
      enum: ['open', 'ignored'],
      default: 'open',
    },
    ignore: {
      type: ignoreSubSchema,
      default: null,
    },
  },
  { timestamps: true },
);

secretFindingSchema.index({ repo: 1, status: 1 });
secretFindingSchema.index({ repo: 1, ruleId: 1, file: 1, line: 1 }, { unique: true });

module.exports = mongoose.model('SecretFinding', secretFindingSchema);
