// Redacts sensitive values before they are stored, logged, or returned to the UI.

/**
 * Masks the middle of a secret so reviewers can identify it without exposing the value.
 * Short values (<= 8 chars) are fully masked.
 */
function redactSecret(raw) {
  const value = String(raw || '');
  if (value.length <= 8) return '********';
  return `${value.slice(0, 4)}****${value.slice(-4)}`;
}

module.exports = { redactSecret };
