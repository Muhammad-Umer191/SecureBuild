const { Router } = require('express');
const authenticate = require('../middleware/auth');
const authorizeRole = require('../middleware/authorizeRole');
const validate = require('../middleware/validate');
const Joi = require('joi');
const ctrl = require('../controllers/auditController');

const router = Router();
const pagination = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(50),
});

router.get('/', authenticate, authorizeRole('admin'), validate(pagination, 'query'), ctrl.listAuditLog);

module.exports = router;
