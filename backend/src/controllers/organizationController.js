const { Organization, User } = require('../models');
const ApiError = require('../utils/ApiError');
const { appendAuditLog } = require('../services/auditLog');

exports.list = async (req, res, next) => {
  try {
    const orgs = await Organization.find({ 'members.user': req.user._id }).select('name members').lean();
    res.json({ items: orgs.map((o) => ({ id: String(o._id), name: o.name, role: o.members.find((m) => String(m.user) === String(req.user._id))?.role, active: String(o._id) === String(req.user.activeOrganization || '') })) });
  } catch (err) { next(err); }
};

exports.create = async (req, res, next) => {
  try {
    const org = await Organization.create({ name: req.body.name, createdBy: req.user._id, members: [{ user: req.user._id, role: 'admin' }] });
    await User.updateOne({ _id: req.user._id }, { $addToSet: { organizations: org._id }, $set: { activeOrganization: org._id } });
    await appendAuditLog({ actor: req.user._id, actorRole: 'admin', organization: org._id, action: 'organization.create', resourceType: 'organization', resourceId: String(org._id), details: { name: org.name } });
    res.status(201).json({ organization: { id: String(org._id), name: org.name, role: 'admin', active: true } });
  } catch (err) { next(err); }
};

exports.approveEmail = async (req, res, next) => {
  try {
    const org = await Organization.findOne({ _id: req.params.organizationId, members: { $elemMatch: { user: req.user._id, role: 'admin' } } });
    if (!org) throw new ApiError(404, 'NOT_FOUND', 'Organization not found');
    const email = req.body.email.trim().toLowerCase();
    const approval = org.approvedEmails.find((entry) => entry.email === email);
    if (approval) approval.role = req.body.role || 'viewer';
    else org.approvedEmails.push({ email, role: req.body.role || 'viewer' });
    const invited = await User.findOne({ email });
    const existingMember = invited && org.members.find((m) => String(m.user) === String(invited._id));
    if (existingMember) existingMember.role = req.body.role || 'viewer';
    await org.save();
    await appendAuditLog({ actor: req.user._id, actorRole: 'admin', organization: org._id, action: 'organization.member_approved', resourceType: 'organization', resourceId: String(org._id), details: { email, role: req.body.role || 'viewer' } });
    res.json({ message: 'Email approved', email });
  } catch (err) { next(err); }
};

exports.join = async (req, res, next) => {
  try {
    const org = await Organization.findOne({ _id: req.params.organizationId, 'approvedEmails.email': req.user.email });
    if (!org) throw new ApiError(404, 'NOT_FOUND', 'Organization not found');
    const member = org.members.find((m) => String(m.user) === String(req.user._id));
    const approval = org.approvedEmails.find((entry) => entry.email === req.user.email);
    if (!member) org.members.push({ user: req.user._id, role: approval.role });
    await org.save();
    await User.updateOne({ _id: req.user._id }, { $addToSet: { organizations: org._id }, $set: { activeOrganization: org._id } });
    await appendAuditLog({ actor: req.user._id, actorRole: approval.role, organization: org._id, action: 'organization.join', resourceType: 'organization', resourceId: String(org._id), details: { role: approval.role } });
    res.json({ organization: { id: String(org._id), name: org.name, role: member?.role || approval.role, active: true } });
  } catch (err) { next(err); }
};

exports.setActive = async (req, res, next) => {
  try {
    const org = await Organization.findOne({ _id: req.body.organizationId, 'members.user': req.user._id });
    if (!org) throw new ApiError(404, 'NOT_FOUND', 'Organization not found');
    req.user.activeOrganization = org._id;
    await req.user.save();
    const membership = org.members.find((member) => String(member.user) === String(req.user._id));
    await appendAuditLog({ actor: req.user._id, actorRole: membership.role, organization: org._id, action: 'organization.context_changed', resourceType: 'organization', resourceId: String(org._id), details: { name: org.name } });
    res.json({ organization: { id: String(org._id), name: org.name, role: membership.role, active: true } });
  } catch (err) {
    if (err.name === 'CastError') return next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid organization ID'));
    return next(err);
  }
};

exports.discoverable = async (req, res, next) => {
  try {
    const orgs = await Organization.find({ 'approvedEmails.email': req.user.email }).select('name').lean();
    res.json({ items: orgs.map((o) => ({ id: String(o._id), name: o.name })) });
  } catch (err) { next(err); }
};
