const jwt = require('jsonwebtoken');
const config = require('../config');
const ApiError = require('../utils/ApiError');
const authQueries = require('../queries/authQueries');
const { User } = require('../models');
const { appendAuditLog } = require('../services/auditLog');
const { Organization } = require('../models');
const crypto = require('crypto');

function signToken(userId) {
  return jwt.sign({ sub: userId }, config.jwt.secret, {
    expiresIn: config.jwt.expiresIn,
  });
}

/** POST /api/auth/register */
exports.register = async (req, res, next) => {
  try {
    const { organizationName, name, email, password } = req.body;

    const existing = await authQueries.findUserByEmail(email);
    if (existing) {
      throw new ApiError(409, 'DUPLICATE', 'Email already registered');
    }

    const organization = await Organization.create({ name: organizationName || `${name.trim()}'s organization` });
    const user = await authQueries.createUser({ name, email, password, role: 'admin', organization: organization._id });
    const token = signToken(user._id);

    return res.status(201).json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role, organizationId: organization._id, organizationName: organization.name },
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
    return res.json({
      token,
      user: { id: user._id, name: user.name, email: user.email, role: user.role, organizationId: user.organization, organizationName: user.organization?.name },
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
  return res.json({
    user: { id: req.user._id, name: req.user.name, email: req.user.email, role: req.user.role },
  });
};

/** PATCH /api/auth/users/:userId/role */
exports.updateRole = async (req, res, next) => {
  try {
    if (req.body.role !== 'admin') {
      const adminCount = await User.countDocuments({ role: 'admin', organization: req.user.organization });
      const target = await authQueries.findOrganizationUser(req.params.userId, req.user.organization);
      if (target?.role === 'admin' && adminCount <= 1) {
        throw new ApiError(409, 'LAST_ADMIN', 'The last administrator cannot be demoted');
      }
    }

    const user = await authQueries.updateUserRole(req.params.userId, req.body.role, req.user.organization);
    if (!user) throw new ApiError(404, 'NOT_FOUND', 'User not found');
    await appendAuditLog({
      actor: req.user._id,
      actorRole: req.user.role,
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

exports.listUsers = async (req, res, next) => {
  try {
    const users = await authQueries.listOrganizationUsers(req.user.organization);
    return res.json({ items: users.map((u) => ({ id: u._id, name: u.name, email: u.email, role: u.role })) });
  } catch (err) { return next(err); }
};

exports.createUser = async (req, res, next) => {
  try {
    const { name, email, role } = req.body;
    if (await authQueries.findUserByEmail(email)) throw new ApiError(409, 'DUPLICATE', 'Email already registered');
    const password = crypto.randomBytes(12).toString('base64url');
    const user = await authQueries.createUser({ name, email, password, role, organization: req.user.organization });
    await appendAuditLog({ actor: req.user._id, actorRole: req.user.role, action: 'user.create', resourceType: 'user', resourceId: user._id.toString(), details: { role: user.role } });
    return res.status(201).json({ user: { id: user._id, name: user.name, email: user.email, role: user.role }, password });
  } catch (err) {
    if (err.code === 11000) return next(new ApiError(409, 'DUPLICATE', 'Email already registered'));
    return next(err);
  }
};
