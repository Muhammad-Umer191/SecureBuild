const Joi = require('joi');

const GITHUB_RE = /^https:\/\/github\.com\/[\w.\-]+\/[\w.\-]+\/?$/;

const addRepo = Joi.object({
  organizationId: Joi.string().hex().length(24).required(),
  url: Joi.string().trim().pattern(GITHUB_RE).required().messages({
    'string.pattern.base': 'Only github.com/owner/repo URLs are allowed',
  }),
});

module.exports = { addRepo };
