const mongoose = require('mongoose');

const organizationSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  approvedEmails: [{
    _id: false,
    email: { type: String, lowercase: true, trim: true, required: true },
    role: { type: String, enum: ['admin', 'analyst', 'viewer'], default: 'viewer' },
    approvedAt: { type: Date, default: Date.now },
  }],
  members: [{
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['admin', 'analyst', 'viewer'], default: 'viewer' },
    joinedAt: { type: Date, default: Date.now },
  }],
}, { timestamps: true });

organizationSchema.index({ name:  1, createdBy: 1 }, { unique: true });
module.exports = mongoose.model('Organization', organizationSchema);
