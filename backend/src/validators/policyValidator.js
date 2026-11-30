const Joi = require('joi');

const updatePolicy = Joi.object({
  maxCritical: Joi.number().integer().min(0).max(10000).required(),
  maxHigh: Joi.number().integer().min(0).max(10000).required(),
  blockOnSecrets: Joi.boolean().required(),
});

module.exports = { updatePolicy };
