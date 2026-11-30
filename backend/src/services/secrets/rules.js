// Regex rules for FR-3 secret-pattern detection.
// Each rule defines a machine ID, severity, explanation, and remediation advice.

const SECRET_RULES = [
  {
    ruleId: 'AWS_ACCESS_KEY',
    ruleName: 'AWS Access Key ID',
    severity: 'critical',
    pattern: /\b((?:AKIA|ASIA)[0-9A-Z]{16})\b/g,
    reason: 'Detected an AWS IAM access key ID committed in source code.',
    recommendedAction: 'Revoke and rotate the AWS key in IAM, then load credentials from environment variables.',
  },
  {
    ruleId: 'GITHUB_TOKEN',
    ruleName: 'GitHub Personal Access Token',
    severity: 'critical',
    pattern: /\b(gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    reason: 'Detected a GitHub access token hardcoded in the repository.',
    recommendedAction: 'Revoke the token in GitHub Settings -> Developer settings and use CI secrets instead.',
  },
  {
    ruleId: 'PRIVATE_KEY',
    ruleName: 'Private Cryptographic Key',
    severity: 'critical',
    pattern: /(-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----)/g,
    reason: 'Detected a PEM private key header committed to the repository.',
    recommendedAction: 'Remove the private key from source control, revoke/reissue certificates, and store keys in a vault.',
  },
  {
    ruleId: 'STRIPE_API_KEY',
    ruleName: 'Stripe Secret Key',
    severity: 'high',
    pattern: /\b(sk_(?:live|test)_[0-9A-Za-z]{16,})\b/g,
    reason: 'Detected a Stripe secret API key in source code.',
    recommendedAction: 'Roll the key in the Stripe dashboard and store it in server environment variables.',
  },
  {
    ruleId: 'JWT_TOKEN',
    ruleName: 'Hardcoded JSON Web Token',
    severity: 'high',
    pattern: /\b(eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g,
    reason: 'Detected a hardcoded signed JWT token in repository files.',
    recommendedAction: 'Remove the static token from source control and generate tokens dynamically at runtime.',
  },
  {
    ruleId: 'DB_CONNECTION_STRING',
    ruleName: 'Database URI With Embedded Password',
    severity: 'critical',
    pattern: /(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|amqps?):\/\/[^:\s"']+:([^@\s"']{4,})@/gi,
    captureGroup: 1,
    reason: 'Detected a database connection URI containing an embedded password.',
    recommendedAction: 'Move the connection string to environment variables and rotate the database password.',
  },
  {
    ruleId: 'HARDCODED_SECRET',
    ruleName: 'Hardcoded Secret or Password Assignment',
    severity: 'high',
    pattern: /(?:api_?key|secret_?key|auth_?token|access_?token|db_?password|jwt_?secret|password)\s*[:=]\s*["']([^"'\s]{8,})["']/gi,
    captureGroup: 1,
    reason: 'Detected a hardcoded credential or secret literal assigned in configuration/code.',
    recommendedAction: 'Replace the hardcoded value with an environment variable reference (e.g. process.env) and rotate the secret.',
  },
  {
    ruleId: 'DOTENV_SECRET',
    ruleName: 'Unquoted Credential in Environment Assignment',
    severity: 'high',
    pattern: /^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASS|AUTH|CREDENTIAL)[A-Z0-9_]*[ \t]*=[ \t]*([^"'\s#$\r\n]{8,})/gm,
    captureGroup: 1,
    dotenvOnly: true,
    reason: 'Detected an unquoted credential assigned in an environment configuration file.',
    recommendedAction: 'Ensure .env files are git-ignored, remove committed values, and rotate the exposed credential.',
  },
];

module.exports = { SECRET_RULES };
