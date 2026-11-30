const mongoose = require('mongoose');

const policySchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
      unique: true,
    },
    policyVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    maxCritical: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxHigh: {
      type: Number,
      default: 5,
      min: 0,
    },
    blockOnSecrets: {
      type: Boolean,
      default: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Policy', policySchema);
