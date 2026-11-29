const { Organization, User } = require('../models');
const ApiError = require('../utils/ApiError');

exports.list = async (req, res, next) => {
  try {
    const orgs = await Organization.find({ 'members.user': req.user._id }).select('name members').lean();
    res.json({ items: orgs.map((o) => ({ id: String(o._id), name: o.name, role: o.members.find((m) => String(m.user) === String(req.user._id))?.role })) });
  } catch (err) { next(err); }
};

exports.create = async (req, res, next) => {
  try {
    const org = await Organization.create({ name: req.body.name, createdBy: req.user._id, members: [{ user: req.user._id, role: 'admin' }] });
    await User.updateOne({ _id: req.user._id }, { $addToSet: { organizations: org._id } });
    res.status(201).json({ organization: { id: String(org._id), name: org.name, role: 'admin' } });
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
    await User.updateOne({ _id: req.user._id }, { $addToSet: { organizations: org._id } });
    res.json({ organization: { id: String(org._id), name: org.name, role: member?.role || approval.role } });
  } catch (err) { next(err); }
};

exports.discoverable = async (req, res, next) => {
  try {
    const orgs = await Organization.find({ 'approvedEmails.email': req.user.email }).select('name').lean();
    res.json({ items: orgs.map((o) => ({ id: String(o._id), name: o.name })) });
  } catch (err) { next(err); }
};
