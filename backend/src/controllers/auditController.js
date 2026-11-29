const { AuditLog } = require('../models');

exports.listAuditLog = async (req, res, next) => {
  try {
    const page = req.query.page;
    const limit = req.query.limit;
    const [items, total] = await Promise.all([
      AuditLog.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(),
    ]);
    return res.json({ items, page, limit, total });
  } catch (err) {
    return next(err);
  }
};
