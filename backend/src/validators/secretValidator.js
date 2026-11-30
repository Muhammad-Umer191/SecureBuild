const Joi = require('joi');

const listSecrets = Joi.object({
  status: Joi.string().valid('open', 'ignored', 'all').default('open'),
  severity: Joi.string().trim().allow(''),
  q: Joi.string().trim().max(200).allow(''),
});

const updateSecret = Joi.object({
  status: Joi.string().valid('open', 'ignored').required(),
  reason: Joi.when('status', {
    is: 'ignored',
    then: Joi.string().trim().min(5).max(500).required(),
    otherwise: Joi.forbidden(),
  }),
});

module.exports = { listSecrets, updateSecret };
