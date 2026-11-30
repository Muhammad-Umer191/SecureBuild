const { User } = require('../models');

async function findUserByEmail(email, includePassword = false) {
  const query = User.findOne({ email });
  if (includePassword) query.select('+password');
  return query;
}

async function findUserById(id, includePassword = false) {
  const query = User.findById(id);
  if (includePassword) query.select('+password');
  return query;
}

async function createUser({ name, email, password, role, organization }) {
  return User.create({ name, email, password, role, organization });
}

async function listOrganizationUsers(organization) {
  return User.find({ organization }).sort({ createdAt: 1 });
}

async function findOrganizationUser(userId, organization) {
  return User.findOne({ _id: userId, organization });
}

async function updateUserPassword(user, newPassword) {
  user.password = newPassword;
  return user.save();
}

async function updateUserRole(userId, role, organization) {
  const user = await User.findOne({ _id: userId, organization });
  if (!user) return null;
  user.role = role;
  return user.save();
}

module.exports = {
  findUserByEmail,
  findUserById,
  createUser,
  listOrganizationUsers,
  findOrganizationUser,
  updateUserPassword,
  updateUserRole,
};
