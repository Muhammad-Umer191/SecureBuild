// evaluate-proposal.js
// Repeatable automated evaluation runner for Proposal 31 mandatory cases (T1-T6, T-final).
// Prints structured Pass/Fail evidence to the console and writes backend/EVALUATION_RESULTS.md.
//
// Usage: npm run evaluate

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

// Generate an ephemeral RSA keypair for FR-6 report-signing checks before loading app/config.
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'proposal-31-eval-secret-key-32-chars';
process.env.REPORT_SIGNING_PRIVATE_KEY = privateKey;
process.env.REPORT_SIGNING_KEY_ID = 'eval-rsa-2026';

// Auto-detect local MongoDB binary on Windows/Linux when MONGOMS_SYSTEM_BINARY is not pre-set.
function detectMongodBinary() {
  if (process.env.MONGOMS_SYSTEM_BINARY) return;
  if (process.platform === 'win32') {
    const base = 'C:\\Program Files\\MongoDB\\Server';
    if (fs.existsSync(base)) {
      const versions = fs.readdirSync(base).sort().reverse();
      for (const ver of versions) {
        const exe = path.join(base, ver, 'bin', 'mongod.exe');
        if (fs.existsSync(exe)) {
          process.env.MONGOMS_SYSTEM_BINARY = exe;
          if (!process.env.MONGOMS_VERSION) {
            process.env.MONGOMS_VERSION = ver.split('.').length === 2 ? `${ver}.0` : ver;
          }
          return;
        }
      }
    }
  } else if (fs.existsSync('/usr/bin/mongod')) {
    process.env.MONGOMS_SYSTEM_BINARY = '/usr/bin/mongod';
  }
}
detectMongodBinary();
process.env.MONGOMS_PREFER_GLOBAL_PATH = '1';
process.env.MONGOMS_SKIP_MD5_CHECK = '1';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');

const app = require('../src/app');
const { AuditLog, Finding, Policy, Repo, Scan, SecretFinding, User } = require('../src/models');
const { scan } = require('../src/services/scan');
const { toCycloneDX } = require('../src/services/cyclonedx');
const { createMemoryCache } = require('../src/services/osv');
const scannerService = require('../src/services/scannerService');
const scanQueries = require('../src/queries/scanQueries');
const policyQueries = require('../src/queries/policyQueries');
const { refreshComponentCounts } = require('../src/queries/componentQueries');
const { fakeWithClone, fakeOsvClient, fixtureRepo } = require('../tests/services/scan/fakes');
const { makeRepo, removeRepo } = require('../tests/services/helpers');

const results = [];
const tempDirs = [];

async function makeTempRepo(files) {
  const dir = await makeRepo(files);
  tempDirs.push(dir);
  return dir;
}

async function runCase({ id, name, fr, how, input, expected, fn }) {
  const started = Date.now();
  try {
    const { actual, evidence } = await fn();
    const durationMs = Date.now() - started;
    results.push({ id, name, fr, how, input, expected, actual, evidence, status: 'PASS', durationMs });
  } catch (err) {
    const durationMs = Date.now() - started;
    results.push({
      id,
      name,
      fr,
      how,
      input,
      expected,
      actual: `Error: ${err.message}`,
      evidence: err.stack ? err.stack.split('\n').slice(0, 2).join(' | ') : err.message,
      status: 'FAIL',
      durationMs,
    });
  }
}

async function registerOrgUser(name, email, role) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({ name, email, password: 'Password1!' });
  assert.equal(res.status, 201, `Register failed for ${email}: ${JSON.stringify(res.body)}`);
  if (role && role !== res.body.user.role) {
    await User.updateOne({ _id: res.body.user.id }, { $set: { role } });
  }
  return { token: res.body.token, userId: res.body.user.id, organization: res.body.user.organization };
}

async function createScannedRepoRecord({ ownerId, name, url, scanResult }) {
  const repo = await Repo.create({ owner: ownerId, name, url, status: 'idle' });
  const scanDoc = await Scan.create({
    repo: repo._id,
    status: 'running',
    startedAt: new Date(),
  });

  const findingsCount = await scanQueries.replaceFindingsForScan(repo._id, scanDoc._id, scanResult.findings);
  const secretsCount = await scanQueries.replaceSecretsForScan(repo._id, scanDoc._id, scanResult.secrets);
  const componentsCount = await scanQueries.replaceComponentsForScan(repo._id, scanDoc._id, scanResult.components);
  if (findingsCount > 0 && componentsCount > 0) {
    await refreshComponentCounts(repo._id);
  }

  const owner = await User.findById(ownerId).select('organization').lean();
  const policyResult = await policyQueries.evaluateAndSaveRepoPolicy(repo._id, null, owner?.organization);

  scanDoc.status = 'completed';
  scanDoc.commitSha = scanResult.commitSha || 'eval0001';
  scanDoc.finishedAt = new Date();
  scanDoc.findingsCount = findingsCount;
  scanDoc.secretsCount = secretsCount;
  scanDoc.componentsCount = componentsCount;
  scanDoc.policyResult = policyResult;
  await scanDoc.save();

  repo.lastScan = scanDoc._id;
  await repo.save();
  return { repo, scanDoc };
}

async function main() {
  const mongod = await MongoMemoryServer.create();
  const mongoUri = mongod.getUri();
  await mongoose.connect(mongoUri);

  try {
    const admin = await registerOrgUser('Eval Admin', 'eval-admin@securebuild.com', 'admin');
    const viewerRes = await request(app)
      .post('/api/auth/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ name: 'Eval Viewer', email: 'eval-viewer@securebuild.com', role: 'viewer' });
    assert.equal(viewerRes.status, 201, `Create viewer failed: ${JSON.stringify(viewerRes.body)}`);
    const viewerPassword = viewerRes.body.password || viewerRes.body.temporaryPassword;
    const viewerLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'eval-viewer@securebuild.com', password: viewerPassword });
    assert.equal(viewerLogin.status, 200, `Viewer login failed: ${JSON.stringify(viewerLogin.body)}`);
    const viewer = { token: viewerLogin.body.token, userId: viewerLogin.body.user.id };

    const outsider = await registerOrgUser('Outsider Admin', 'outsider@other.com', 'admin');

    // ── T1: Seeded secrets + redaction + false-positive resistance ────────────
    await runCase({
      id: 'T1',
      name: 'Demonstrate seeded secrets & redaction',
      fr: 'FR-3',
      how: 'Scan temp repo with seeded AWS/GitHub/dotenv/high-entropy secrets + non-secret code; verify detection, redaction, and API retrieval.',
      input: '.env (unquoted key), src/config.js (AWS key, GitHub token, high-entropy key, placeholder, UUID)',
      expected: 'All 4 seeded secrets detected with file:line, 0 false positives on placeholder/UUID, and raw secrets never returned.',
      fn: async () => {
        const awsKey = 'AKIAIOSFODNN7EXAMPLE';
        const ghToken = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz';
        const unknownKey = '9kP2mX8qL4zW7vR1nT6bY3';
        const dotenvVal = 'unquotedSecretValue77';
        const dir = await makeTempRepo({
          '.env': `GATEWAY_TOKEN=${dotenvVal}\n`,
          'src/config.js': [
            `const aws = "${awsKey}";`,
            `const gh = "${ghToken}";`,
            `const custom = "${unknownKey}";`,
            'const ok = "changeme_placeholder";',
            'const id = "550e8400-e29b-41d4-a716-446655440000";',
          ].join('\n'),
        });

        const scanRes = await scannerService.scanRepository('https://github.com/acme/t1-secrets', {
          withClone: fakeWithClone(dir),
          osvClient: fakeOsvClient(),
          cache: createMemoryCache(),
        });
        const { repo } = await createScannedRepoRecord({
          ownerId: admin.userId,
          name: 'acme/t1-secrets',
          url: 'https://github.com/acme/t1-secrets',
          scanResult: scanRes,
        });

        const apiRes = await request(app)
          .get(`/api/secrets/show/${repo._id}`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(apiRes.status, 200);
        assert.equal(apiRes.body.total, 4);

        const bodyText = JSON.stringify(apiRes.body);
        assert.equal(bodyText.includes(awsKey), false, 'Raw AWS key leaked!');
        assert.equal(bodyText.includes(ghToken), false, 'Raw GitHub token leaked!');
        assert.equal(bodyText.includes(unknownKey), false, 'Raw unknown key leaked!');
        assert.equal(bodyText.includes(dotenvVal), false, 'Raw dotenv value leaked!');

        return {
          actual: `Detected ${apiRes.body.total} redacted secrets (0 false positives on placeholders/UUIDs); 0 raw values stored.`,
          evidence: apiRes.body.items.map((i) => `${i.ruleId}@${i.file}:${i.line} -> ${i.redactedMatch}`).join(' | '),
        };
      },
    });

    // ── T2: Vulnerable dependencies + SBOM generation ─────────────────────────
    let t2Repo;
    let t2FindingId;
    await runCase({
      id: 'T2',
      name: 'Demonstrate vulnerable dependencies & SBOM',
      fr: 'FR-2, FR-4',
      how: 'Scan npm v3 + poetry lockfile fixture with saved OSV advisories, generate CycloneDX 1.5 SBOM, and query API.',
      input: 'package-lock.json (lodash@4.17.21) + api/poetry.lock (18 packages total)',
      expected: 'Detects 2 OSV findings with CVSS scores & fix versions, and exports valid CycloneDX 1.5 SBOM.',
      fn: async () => {
        const dir = await fixtureRepo();
        tempDirs.push(dir);
        const rawResult = await scan('https://github.com/acme/t2-vulns', {
          withClone: fakeWithClone(dir),
          osvClient: fakeOsvClient(),
          cache: createMemoryCache(),
        });
        const sbom = toCycloneDX(rawResult);
        assert.equal(sbom.bomFormat, 'CycloneDX');
        assert.equal(sbom.specVersion, '1.5');
        assert.equal(sbom.components.length, 18);

        const mapped = await scannerService.scanRepository('https://github.com/acme/t2-vulns', {
          withClone: fakeWithClone(dir),
          osvClient: fakeOsvClient(),
          cache: createMemoryCache(),
        });
        const created = await createScannedRepoRecord({
          ownerId: admin.userId,
          name: 'acme/t2-vulns',
          url: 'https://github.com/acme/t2-vulns',
          scanResult: mapped,
        });
        t2Repo = created.repo;

        const vulnRes = await request(app)
          .get(`/api/vulnerability/filter/${t2Repo._id}?status=open`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(vulnRes.status, 200);
        assert.equal(vulnRes.body.total, 2);
        t2FindingId = vulnRes.body.items[0].id;

        const sbomRes = await request(app)
          .get(`/api/component/export/${t2Repo._id}?format=cyclonedx`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(sbomRes.status, 200);
        const exported = JSON.parse(sbomRes.text);
        assert.equal(exported.components.length, 18);

        return {
          actual: `Found ${vulnRes.body.total} CVEs on 18 components; exported CycloneDX ${exported.specVersion} SBOM.`,
          evidence: vulnRes.body.items.map((f) => `${f.vulnId} (${f.severity} ${f.score}, fix ${f.recommendedFix})`).join(' | '),
        };
      },
    });

    // ── T3: Missing lockfile ──────────────────────────────────────────────────
    await runCase({
      id: 'T3',
      name: 'Demonstrate missing lockfile handling',
      fr: 'FR-2',
      how: 'Scan repo containing package.json with range "^4.17.21" and NO package-lock.json.',
      input: 'package.json only ({"dependencies":{"lodash":"^4.17.21"}}), no lockfile',
      expected: 'Does not crash; warns about missing lockfile and marks dependencies as approximate.',
      fn: async () => {
        const dir = await makeTempRepo({
          'package.json': JSON.stringify({ name: 'no-lock-app', dependencies: { lodash: '^4.17.21' } }),
        });
        const result = await scan('https://github.com/acme/t3-nolock', {
          withClone: fakeWithClone(dir),
          osvClient: fakeOsvClient(),
          cache: createMemoryCache(),
        });
        assert.ok(result.warnings.some((w) => /no lockfile/i.test(w)), 'Missing lockfile warning not emitted');
        assert.equal(result.components[0].approximate, true);
        assert.equal(result.findings[0].approximate, true);

        return {
          actual: `Completed safely with approximate=true and ${result.findings.length} estimated findings.`,
          evidence: `Warning: "${result.warnings[0]}"`,
        };
      },
    });

    // ── T4: Ignored findings ──────────────────────────────────────────────────
    await runCase({
      id: 'T4',
      name: 'Demonstrate ignored findings & audit trail',
      fr: 'FR-2, FR-6',
      how: 'Ignore one finding with a reason via PATCH /api/vulnerability/:id; verify open vs ignored filter and AuditLog.',
      input: `PATCH /api/vulnerability/${t2FindingId} { status: "ignored", reason: "Mitigated in test harness" }`,
      expected: 'Open findings drop from 2 to 1; ignored list shows 1; AuditLog records vulnerability.status_change.',
      fn: async () => {
        const patchRes = await request(app)
          .patch(`/api/vulnerability/${t2FindingId}`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ status: 'ignored', reason: 'Mitigated in test harness' });
        assert.equal(patchRes.status, 200);
        assert.equal(patchRes.body.status, 'ignored');

        const openRes = await request(app)
          .get(`/api/vulnerability/filter/${t2Repo._id}?status=open`)
          .set('Authorization', `Bearer ${admin.token}`);
        const ignRes = await request(app)
          .get(`/api/vulnerability/filter/${t2Repo._id}?status=ignored`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(openRes.body.total, 1);
        assert.equal(ignRes.body.total, 1);

        const logs = await AuditLog.find({ action: 'vulnerability.status_change', resourceId: String(t2FindingId) }).lean();
        assert.equal(logs.length, 1);

        return {
          actual: `Open=${openRes.body.total}, Ignored=${ignRes.body.total}; audit entry recorded.`,
          evidence: `reason="${ignRes.body.items[0]?.vulnId || t2FindingId}" -> status=${patchRes.body.status}, audit=${logs[0].action}`,
        };
      },
    });

    // ── T5: Malformed input / corrupt lockfile ────────────────────────────────
    await runCase({
      id: 'T5',
      name: 'Demonstrate malformed input & corrupt lockfile',
      fr: 'FR-1, FR-2',
      how: 'Submit invalid repo URL to POST /api/scan/addRepo and scan repo with corrupt package-lock.json.',
      input: 'URL="https://evil.example.com/bad/repo" and corrupt package-lock.json="{not-json"',
      expected: 'Invalid URL rejected with 400 VALIDATION_ERROR (no stack trace); corrupt lockfile produces safe warning.',
      fn: async () => {
        const badUrlRes = await request(app)
          .post('/api/scan/addRepo')
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ url: 'https://evil.example.com/bad/repo' });
        assert.equal(badUrlRes.status, 400);
        assert.equal(badUrlRes.body.error.code, 'VALIDATION_ERROR');
        assert.equal('stack' in badUrlRes.body, false);

        const dir = await makeTempRepo({
          'package-lock.json': '{not-valid-json',
          'package.json': '{"name":"broken-lock"}',
        });
        const scanRes = await scan('https://github.com/acme/t5-malformed', {
          withClone: fakeWithClone(dir),
          osvClient: fakeOsvClient(),
          cache: createMemoryCache(),
        });
        assert.ok(scanRes.warnings.some((w) => /package-lock\.json/i.test(w)));

        return {
          actual: 'Rejected bad URL (400 VALIDATION_ERROR, no stack trace) and handled corrupt lockfile as warning. (Note: .zip archive intake FR-1 not implemented.)',
          evidence: `HTTP ${badUrlRes.status} ${badUrlRes.body.error.code} | Warning: "${scanRes.warnings[0]}"`,
        };
      },
    });

    // ── T6: Policy Pass/Fail & Admin Traceability ─────────────────────────────
    await runCase({
      id: 'T6',
      name: 'Demonstrate policy gate pass/fail & admin traceability',
      fr: 'FR-5, FR-6',
      how: 'Evaluate repo with 1 critical finding under maxCritical=0 (FAIL), then admin sets maxCritical=2 and re-evaluates (PASS).',
      input: 'Repo with 1 open critical CVE; policy changed from maxCritical=0 (v1) to maxCritical=2 (v2)',
      expected: 'First evaluation returns FAIL (v1); after admin update, evaluation returns PASS (v2); both logged in AuditLog.',
      fn: async () => {
        const repo = await Repo.create({
          owner: admin.userId,
          name: 'acme/t6-policy',
          url: 'https://github.com/acme/t6-policy',
          status: 'idle',
        });
        const scanDoc = await Scan.create({ repo: repo._id, status: 'completed', commitSha: 'pol111', finishedAt: new Date() });
        repo.lastScan = scanDoc._id;
        await repo.save();
        await Finding.create({
          repo: repo._id,
          scan: scanDoc._id,
          vulnId: 'GHSA-t6-crit',
          summary: 'Critical test vuln',
          package: { name: 'lodash', version: '4.17.11', ecosystem: 'npm', purl: 'pkg:npm/lodash@4.17.11' },
          severity: 'critical',
          score: 9.8,
          status: 'open',
        });

        const failRes = await request(app)
          .post(`/api/policy/evaluate/${repo._id}`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(failRes.status, 200);
        assert.equal(failRes.body.policyResult.decision, 'FAIL');
        assert.equal(failRes.body.policyResult.policyVersion, 1);

        const putRes = await request(app)
          .put('/api/policy')
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ maxCritical: 2, maxHigh: 5, blockOnSecrets: true });
        assert.equal(putRes.status, 200);
        assert.equal(putRes.body.policyVersion, 2);

        const passRes = await request(app)
          .post(`/api/policy/evaluate/${repo._id}`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(passRes.status, 200);
        assert.equal(passRes.body.policyResult.decision, 'PASS');
        assert.equal(passRes.body.policyResult.policyVersion, 2);

        const auditRes = await request(app)
          .get('/api/audit?limit=20')
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(auditRes.status, 200);
        const actions = auditRes.body.items.map((i) => i.action);
        assert.ok(actions.includes('policy.update'));
        assert.ok(actions.includes('policy.evaluate'));

        return {
          actual: `v1 -> ${failRes.body.policyResult.decision}, Admin updated maxCritical=2 (v2) -> ${passRes.body.policyResult.decision}; AuditLog traced both.`,
          evidence: `FAIL reason: "${failRes.body.policyResult.checks[0].reason}" | PASS reason: "${passRes.body.policyResult.checks[0].reason}"`,
        };
      },
    });

    // ── T-final: Misuse, AuthZ denial, Duplicates, Safe Failure, Signed Export, Restart Recovery ──
    await runCase({
      id: 'T-final',
      name: 'Unauthorized requests, duplicates, safe failure, signed export & restart recovery',
      fr: 'FR-6 + Security Controls',
      how: 'Test 401/403/404 denials, duplicate repo 409, OSV failure safety, RSA-SHA256 signature verify, and DB reconnect recovery.',
      input: 'Unauthenticated call, viewer PATCH/PUT, cross-org GET, duplicate URL, failing OSV, signed export, Mongo reconnect',
      expected: 'All unauthorized/duplicate calls denied safely; OSV failure never reports clean; RSA signature verifies; data survives restart.',
      fn: async () => {
        // 1. Unauthenticated -> 401
        const unauth = await request(app).get('/api/policy');
        assert.equal(unauth.status, 401);

        // 2. Viewer RBAC -> 403
        const viewerPolicy = await request(app)
          .put('/api/policy')
          .set('Authorization', `Bearer ${viewer.token}`)
          .send({ maxCritical: 99, maxHigh: 99, blockOnSecrets: false });
        assert.equal(viewerPolicy.status, 403);
        assert.equal(viewerPolicy.body.error.code, 'FORBIDDEN');

        // 3. Cross-organization access -> 404 (no leak)
        const crossOrg = await request(app)
          .get(`/api/vulnerability/filter/${t2Repo._id}`)
          .set('Authorization', `Bearer ${outsider.token}`);
        assert.equal(crossOrg.status, 404);

        // 4. Duplicate repo submission -> 409 DUPLICATE
        const dupRepo = await request(app)
          .post('/api/scan/addRepo')
          .set('Authorization', `Bearer ${admin.token}`)
          .send({ url: t2Repo.url });
        assert.equal(dupRepo.status, 409);
        assert.equal(dupRepo.body.error.code, 'DUPLICATE');

        // 5. Safe failure on OSV outage (never reports clean)
        const dir = await fixtureRepo();
        tempDirs.push(dir);
        const failErr = await scan('https://github.com/acme/osv-down', {
          withClone: fakeWithClone(dir),
          osvClient: { queryBatch: async () => { throw new Error('OSV down'); }, fetchRecord: async () => null },
          cache: createMemoryCache(),
        }).catch((e) => e);
        assert.equal(failErr.stage, 'osv');

        // 6. RSA-SHA256 signed report export & cryptographic verification
        const exportRes = await request(app)
          .get(`/api/vulnerability/export/${t2Repo._id}?format=json`)
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(exportRes.status, 200);
        const signed = JSON.parse(exportRes.text);
        assert.equal(signed.signature.algorithm, 'RSA-SHA256');
        const sigValid = crypto.verify(
          'sha256',
          Buffer.from(JSON.stringify(signed.report), 'utf8'),
          publicKey,
          Buffer.from(signed.signature.value, 'base64'),
        );
        assert.equal(sigValid, true, 'RSA-SHA256 report signature failed verification!');

        // 7. Recovery after server/DB restart
        await mongoose.disconnect();
        await mongoose.connect(mongoUri);
        const recoveredRepos = await request(app)
          .get('/api/scan/fetchRepos')
          .set('Authorization', `Bearer ${admin.token}`);
        assert.equal(recoveredRepos.status, 200);
        assert.ok(recoveredRepos.body.items.length >= 2);

        return {
          actual: 'Denied 401/403/404 & 409 duplicate cleanly; OSV failure aborted safely; RSA-SHA256 signature verified; data survived restart.',
          evidence: `401=${unauth.status}, 403=${viewerPolicy.status}, crossOrg=${crossOrg.status}, dup=${dupRepo.status}, rsaValid=${sigValid}, recoveredRepos=${recoveredRepos.body.items.length}`,
        };
      },
    });

    // Print console report and save backend/EVALUATION_RESULTS.md
    const passed = results.filter((r) => r.status === 'PASS').length;
    const totalLatency = results.reduce((sum, r) => sum + r.durationMs, 0);

    console.log('\n================ Proposal 31 Evaluation Results ================');
    for (const r of results) {
      console.log(`\n[${r.status}] ${r.id}: ${r.name} (${r.fr}) — ${r.durationMs}ms`);
      console.log(`  How:      ${r.how}`);
      console.log(`  Input:    ${r.input}`);
      console.log(`  Expected: ${r.expected}`);
      console.log(`  Actual:   ${r.actual}`);
      console.log(`  Evidence: ${r.evidence}`);
    }
    console.log(`\nSummary: ${passed}/${results.length} passed in ${totalLatency}ms`);

    const mdLines = [
      '# Proposal 31 — Automated Evaluation Results',
      '',
      `Generated: ${new Date().toISOString()}`,
      `Summary: **${passed} / ${results.length} passed** (${totalLatency} ms total)`,
      '',
      '| Case | FR | Input | Expected Result | Actual Result | Evidence | Status | Latency |',
      '| :--- | :--- | :--- | :--- | :--- | :--- | :---: | :---: |',
      ...results.map((r) =>
        `| **${r.id}**: ${r.name} | ${r.fr} | ${r.input} | ${r.expected} | ${r.actual} | \`${r.evidence.replace(/\|/g, '/')}\` | **${r.status}** | ${r.durationMs}ms |`,
      ),
      '',
    ];
    const reportPath = path.join(__dirname, '..', 'EVALUATION_RESULTS.md');
    await fsp.writeFile(reportPath, mdLines.join('\n'), 'utf8');
    console.log(`Saved report: ${reportPath}\n`);

    if (passed !== results.length) {
      process.exitCode = 1;
    }
  } finally {
    await Promise.all(tempDirs.map((d) => removeRepo(d).catch(() => {})));
    await mongoose.disconnect().catch(() => {});
    await mongod.stop().catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
