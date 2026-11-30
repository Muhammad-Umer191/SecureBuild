const { Router } = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const validate = require('../middleware/validate');
const authenticate = require('../middleware/auth');
const schemas = require('../validators/authValidator');
const ctrl = require('../controllers/authController');
const authorizeRole = require('../middleware/authorizeRole');

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => config.nodeEnv === 'test',
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } },
});

router.post('/register', authLimiter, validate(schemas.register), ctrl.register);
router.post('/login', authLimiter, validate(schemas.login), ctrl.login);
router.post('/changePassword', authenticate, validate(schemas.changePassword), ctrl.changePassword);
router.get('/me', authenticate, ctrl.me);
router.get('/users', authenticate, authorizeRole('admin'), ctrl.listUsers);
router.post('/users', authenticate, authorizeRole('admin'), validate(schemas.createUser), ctrl.createUser);
router.patch('/users/:userId/role', authenticate, authorizeRole('admin'), validate(schemas.updateUserRole), ctrl.updateRole);

module.exports = router;
