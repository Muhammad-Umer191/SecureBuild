const { Router } = require('express');
const Joi = require('joi');
const authenticate = require('../middleware/auth');
const validate = require('../middleware/validate');
const ctrl = require('../controllers/organizationController');
const activeSchema = Joi.object({ organizationId: Joi.string().hex().length(24).required() });

const router = Router();
const createSchema = Joi.object({ name: Joi.string().trim().min(1).max(100).required() });
const approveSchema = Joi.object({ email: Joi.string().trim().email().required(), role: Joi.string().valid('admin', 'analyst', 'viewer').default('viewer') });
const idSchema = Joi.object({ organizationId: Joi.string().hex().length(24).required() });
router.use(authenticate);
router.get('/', ctrl.list);
router.get('/available', ctrl.discoverable);
router.patch('/active', validate(activeSchema), ctrl.setActive);
router.post('/', validate(createSchema), ctrl.create);
router.post('/:organizationId/approve', validate(idSchema, 'params'), validate(approveSchema), ctrl.approveEmail);
router.post('/:organizationId/join', validate(idSchema, 'params'), ctrl.join);
module.exports = router;
