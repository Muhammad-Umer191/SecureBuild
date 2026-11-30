const mongoose = require('mongoose');

const scanSchema = new mongoose.Schema(
  {
    repo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Repo',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'failed'],
      default: 'queued',
    },
    commitSha: {
      type: String,
      default: null,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    finishedAt: {
      type: Date,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
    findingsCount: {
      type: Number,
      default: 0,
    },
    componentsCount: {
      type: Number,
      default: 0,
    },
    secretsCount: {
      type: Number,
      default: 0,
    },
    policyResult: {
      type: new mongoose.Schema(
        {
          decision: { type: String, enum: ['PASS', 'FAIL'], required: true },
          policyVersion: { type: Number, required: true },
          evaluatedAt: { type: Date, required: true },
          thresholds: {
            maxCritical: { type: Number, required: true },
            maxHigh: { type: Number, required: true },
            blockOnSecrets: { type: Boolean, required: true },
          },
          counts: {
            critical: { type: Number, required: true },
            high: { type: Number, required: true },
            openSecrets: { type: Number, required: true },
          },
          checks: [
            {
              _id: false,
              ruleName: { type: String, required: true },
              passed: { type: Boolean, required: true },
              actual: { type: Number, required: true },
              threshold: { type: String, required: true },
              reason: { type: String, required: true },
            },
          ],
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Scan', scanSchema);
