const { SECRET_RULES } = require('./rules');
const { redactSecret } = require('./redact');
const { scanSecrets, scanTextForSecrets, isScannableSecretFile } = require('./scanSecrets');

module.exports = {
  SECRET_RULES,
  redactSecret,
  scanSecrets,
  scanTextForSecrets,
  isScannableSecretFile,
};
