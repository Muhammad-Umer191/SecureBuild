const { Router } = require('express');
const authenticate = require('../middleware/auth');
const authorizeRole = require('../middleware/authorizeRole');
const ownsRepo = require('../middleware/ownsRepo');
const validate = require('../middleware/validate');
const schemas = require('../validators/secretValidator');
const ctrl = require('../controllers/secretController');

const router = Router();

router.use(authenticate);

router.get('/show/:repoId', ownsRepo, validate(schemas.listSecrets, 'query'), ctrl.showSecrets);
router.patch('/:secretId', authorizeRole('admin', 'analyst'), validate(schemas.updateSecret), ctrl.updateSecret);

module.exports = router;
