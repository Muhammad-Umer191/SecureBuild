const { Router } = require('express');
const authenticate = require('../middleware/auth');
const authorizeRole = require('../middleware/authorizeRole');
const ownsRepo = require('../middleware/ownsRepo');
const validate = require('../middleware/validate');
const schemas = require('../validators/policyValidator');
const ctrl = require('../controllers/policyController');

const router = Router();

router.use(authenticate);

router.get('/', ctrl.getPolicy);
router.put('/', authorizeRole('admin'), validate(schemas.updatePolicy), ctrl.updatePolicy);
router.post('/evaluate/:repoId', authorizeRole('admin', 'analyst'), ownsRepo, ctrl.evaluateRepoPolicy);

module.exports = router;
