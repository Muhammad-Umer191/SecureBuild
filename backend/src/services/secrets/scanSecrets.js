// Scans repository text files for hardcoded secrets (regex + Shannon entropy) and redacts every match.
const fs = require('node:fs/promises');
const path = require('node:path');
const { readSourceFile } = require('../parsers/readSourceFile');
const { walkTree } = require('../discovery/walkTree');
const { DEFAULT_IGNORE_DIRS, DEFAULT_SKIP_DIRS } = require('../discovery/fileTypes');
const { SECRET_RULES } = require('./rules');
const { redactSecret } = require('./redact');

const MAX_SECRET_FILE_BYTES = 1024 * 1024; // 1 MB cap per text file
const MIN_ENTROPY = 3.8;

// Lockfiles and binary assets cause noise/slowness and are excluded from secret scans.
const EXCLUDED_FILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'poetry.lock',
  'Pipfile.lock',
]);

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.svg', '.bmp',
  '.pdf', '.zip', '.tar', '.gz', '.tgz', '.7z', '.rar',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.wasm',
  '.woff', '.woff2', '.ttf', '.eot', '.mp3', '.mp4', '.mov',
  '.lock', '.db', '.sqlite',
]);

const PLACEHOLDER_RE = /^(?:changeme|change-me|example|sample|placeholder|your[_-]|xxx+|\*+|test[_-]?password|dummy)/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ENTROPY_TOKEN_RE = /(?:["']([A-Za-z0-9+/=_-]{20,120})["']|=[ \t]*([A-Za-z0-9+/=_-]{20,120})(?:[ \t]*$|[ \t]+#))/g;

/** Returns true if a file path is suitable for text-based secret scanning. */
function isScannableSecretFile(relPath) {
  const base = path.posix.basename(relPath);
  if (EXCLUDED_FILE_NAMES.has(base)) return false;
  const ext = path.posix.extname(base).toLowerCase();
  return !BINARY_EXTENSIONS.has(ext);
}

/** Computes Shannon entropy (bits per character) to spot random-looking unknown secrets. */
function shannonEntropy(str) {
  const len = str.length;
  if (!len) return 0;
  const freq = Object.create(null);
  for (const ch of str) {
    freq[ch] = (freq[ch] || 0) + 1;
  }
  let entropy = 0;
  for (const count of Object.values(freq)) {
    const p = count / len;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function hasMixedCharClasses(str) {
  let classes = 0;
  if (/[a-z]/.test(str)) classes += 1;
  if (/[A-Z]/.test(str)) classes += 1;
  if (/[0-9]/.test(str)) classes += 1;
  if (/[+/=_-]/.test(str)) classes += 1;
  return classes >= 3;
}

/**
 * Scans `text` for secret patterns and high-entropy unknown secrets.
 * Always redacts matched secrets before returning.
 */
function scanTextForSecrets(relPath, text, rules = SECRET_RULES) {
  const findings = [];
  const seen = new Set();
  const isDotEnv = path.posix.basename(relPath).startsWith('.env');
  const lines = String(text || '').split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i];
    if (!lineText || lineText.length > 4000) continue;

    const lineMatchedSecrets = new Set();

    for (const rule of rules) {
      if (rule.dotenvOnly && !isDotEnv) continue;

      const flags = rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`;
      const regex = new RegExp(rule.pattern.source, flags);
      let match;

      while ((match = regex.exec(lineText)) !== null) {
        const rawSecret = rule.captureGroup ? match[rule.captureGroup] : (match[1] || match[0]);
        if (!rawSecret || PLACEHOLDER_RE.test(rawSecret)) continue;

        lineMatchedSecrets.add(rawSecret);
        const key = `${rule.ruleId}:${i + 1}:${rawSecret}`;
        if (seen.has(key)) continue;
        seen.add(key);

        findings.push({
          ruleId: rule.ruleId,
          ruleName: rule.ruleName,
          severity: rule.severity,
          file: relPath,
          line: i + 1,
          redactedMatch: redactSecret(rawSecret),
          reason: rule.reason,
          recommendedAction: rule.recommendedAction,
        });
      }
    }

    // Fallback: detect high-entropy literals for unknown providers/variable names.
    const entRegex = new RegExp(ENTROPY_TOKEN_RE.source, 'g');
    let entMatch;
    while ((entMatch = entRegex.exec(lineText)) !== null) {
      const candidate = entMatch[1] || entMatch[2];
      if (!candidate || lineMatchedSecrets.has(candidate)) continue;
      if (PLACEHOLDER_RE.test(candidate) || UUID_RE.test(candidate)) continue;
      if (candidate.includes('/') || !hasMixedCharClasses(candidate)) continue;

      const entropy = shannonEntropy(candidate);
      if (entropy < MIN_ENTROPY) continue;

      const key = `HIGH_ENTROPY_SECRET:${i + 1}:${candidate}`;
      if (seen.has(key)) continue;
      seen.add(key);

      findings.push({
        ruleId: 'HIGH_ENTROPY_SECRET',
        ruleName: 'High-Entropy Secret Literal',
        severity: 'medium',
        file: relPath,
        line: i + 1,
        redactedMatch: redactSecret(candidate),
        reason: `Detected a high-entropy string (entropy ${entropy.toFixed(2)}) that resembles an unknown API key or secret.`,
        recommendedAction: 'Verify whether this literal is a real secret; if so, move it to environment variables and rotate it.',
      });
    }
  }

  return findings;
}

/**
 * Scans a cloned repo directory for secret patterns.
 * Uses `candidateFiles` from discovery when provided, or safely walks `rootDir`.
 */
async function scanSecrets(rootDir, candidateFiles = null, opts = {}) {
  const {
    maxFileBytes = MAX_SECRET_FILE_BYTES,
    rules = SECRET_RULES,
  } = opts;

  let files = candidateFiles;
  if (!Array.isArray(files)) {
    const walked = await walkTree(rootDir, {
      fileNames: new Set(),
      collectAllFiles: true,
      ignoreDirs: DEFAULT_IGNORE_DIRS,
      skipDirs: DEFAULT_SKIP_DIRS,
      maxDepth: 20,
      maxEntries: 100_000,
    });
    files = (walked.allFiles || []).filter((f) => !f.skipped);
  }

  const secrets = [];
  const warnings = [];
  let filesScanned = 0;

  for (const file of files) {
    if (!isScannableSecretFile(file.path)) continue;

    try {
      const stat = await fs.lstat(path.join(rootDir, file.path));
      if (!stat.isFile() || stat.size > maxFileBytes) continue;

      const content = await readSourceFile(rootDir, file.path, 'text');
      // Skip files containing null bytes (binary content without a known extension).
      if (content.includes('\u0000')) continue;

      filesScanned += 1;
      secrets.push(...scanTextForSecrets(file.path, content, rules));
    } catch (err) {
      warnings.push(`${file.path}: skipped secret scan (${err.message})`);
    }
  }

  return { secrets, warnings, filesScanned };
}

module.exports = {
  scanSecrets,
  scanTextForSecrets,
  shannonEntropy,
  isScannableSecretFile,
  MAX_SECRET_FILE_BYTES,
};
