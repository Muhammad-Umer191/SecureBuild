const jwt = require('jsonwebtoken');
const config = require('../config');
const ApiError = require('../utils/ApiError');
const authQueries = require('../queries/authQueries');
const { User } = require('../models');
const { Organization } = require('../models');
const { appendAuditLog } = require('../services/auditLog');

function signToken(userId) {
  return jwt.sign({ sub: userId }, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
  });
}

/** POST /api/auth/register */
exports.register = async (req, res, next) => {
  try {
    const { name, email, password } = req.body;

    const existing = await authQueries.findUserByEmail(email);
    if (existing) {
      throw new ApiError(409, 'DUPLICATE', 'Email already registered');
    }

    const user = await authQueries.createUser({ name, email, password });
    const token = signToken(user._id);

    return res.status(201).json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role, organizations: user.organizations || [] },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /api/auth/login */
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    const user = await authQueries.findUserByEmail(email, true);
    if (!user || !(await user.comparePassword(password))) {
      throw new ApiError(401, 'AUTH_INVALID', 'Invalid email or password');
    }

    const token = signToken(user._id);
    const activeOrganization = user.activeOrganization ? await Organization.findById(user.activeOrganization).select('members') : null;
    const activeMembership = activeOrganization?.members.find((member) => String(member.user) === String(user._id));
    await appendAuditLog({ actor: user._id, actorRole: activeMembership?.role || user.role, organization: activeMembership ? activeOrganization._id : null, action: 'auth.login', resourceType: 'user', resourceId: String(user._id) });
    return res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: activeMembership?.role || user.role, organizations: user.organizations || [], activeOrganizationId: user.activeOrganization || null },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /api/auth/changePassword */
exports.changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;

    const user = await authQueries.findUserById(req.user._id, true);
    if (!user || !(await user.comparePassword(currentPassword))) {
      throw new ApiError(401, 'AUTH_INVALID', 'Current password is incorrect');
    }

    await authQueries.updateUserPassword(user, newPassword);
    return res.json({ message: 'Password updated successfully' });
  } catch (err) {
    return next(err);
  }
};

/** GET /api/auth/me */
exports.me = async (req, res) => {
  const activeOrganization = req.user.activeOrganization ? await Organization.findById(req.user.activeOrganization).select('members') : null;
  const activeMembership = activeOrganization?.members.find((member) => String(member.user) === String(req.user._id));
  return res.json({
    user: { id: req.user._id, name: req.user.name, email: req.user.email, role: activeMembership?.role || req.user.role, organizations: req.user.organizations || [], activeOrganizationId: req.user.activeOrganization || null },
  });
};

/** PATCH /api/auth/users/:userId/role */
exports.updateRole = async (req, res, next) => {
  try {
    if (req.params.userId === req.user._id.toString() && req.body.role !== 'admin') {
      const adminCount = await User.countDocuments({ role: 'admin' });
      if (adminCount <= 1) {
        throw new ApiError(409, 'LAST_ADMIN', 'The last administrator cannot be demoted');
      }
    }

    const user = await authQueries.updateUserRole(req.params.userId, req.body.role);
    if (!user) throw new ApiError(404, 'NOT_FOUND', 'User not found');
    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.user.role,
      organization: req.user.activeOrganization,
      action: 'user.role_change',
      resourceType: 'user',
      resourceId: user._id.toString(),
      details: { role: user.role },
    });
    return res.json({ user: { id: user._id, name: user.name, email: user.email, role: user.role } });
  } catch (err) {
    if (err.name === 'CastError') {
      return next(new ApiError(400, 'VALIDATION_ERROR', 'Invalid user ID'));
    }
    return next(err);
  }
};
