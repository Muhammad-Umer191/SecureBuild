const { scanSecrets, redactSecret } = require('../../../src/services/secrets');
const { scan } = require('../../../src/services/scan');
const { makeRepo, removeRepo } = require('../helpers');
const { createMemoryCache } = require('../../../src/services/osv');

let root;
afterEach(async () => {
  if (root) {
    await removeRepo(root);
    root = null;
  }
});

describe('FR-3 / T1: secret-pattern detection & redaction', () => {
  test('redactSecret masks middle characters without leaking full secret', () => {
    expect(redactSecret('AKIAIOSFODNN7EXAMPLE')).toBe('AKIA****MPLE');
    expect(redactSecret('short')).toBe('********');
  });

  test('detects seeded secrets with exact file/line and never returns raw values', async () => {
    const awsKey = 'AKIAIOSFODNN7EXAMPLE';
    const ghToken = 'ghp_1234567890abcdefghijklmnopqrstuvwxyz';
    const dbPass = 'SuperSecretPass99!';
    const unknownSecret = '9kP2mX8qL4zW7vR1nT6bY3';
    const uriPass = 'MongoVaultPass88';

    root = await makeRepo({
      '.env': `AWS_ACCESS_KEY_ID=${awsKey}\nDB_PASSWORD="${dbPass}"\nCUSTOM_GATEWAY_TOKEN=unquotedSecretValue77\n`,
      'src/config.js': [
        `const token = "${ghToken}";`,
        `const banana = "${unknownSecret}";`,
        `const db = "mongodb+srv://admin:${uriPass}@cluster0.example.net/app";`,
        `const uuid = "550e8400-e29b-41d4-a716-446655440000";`,
        `const example = "changeme_placeholder";`,
      ].join('\n'),
      'package-lock.json': JSON.stringify({ name: 'demo', lockfileVersion: 3, packages: {} }),
      'assets/logo.png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]).toString('latin1'),
      'node_modules/pkg/index.js': `const leaked = "${awsKey}";\n`,
    });

    const result = await scanSecrets(root);
    const serialized = JSON.stringify(result);

    expect(result.secrets.map((s) => [s.ruleId, s.file, s.line])).toEqual(
      expect.arrayContaining([
        ['AWS_ACCESS_KEY', '.env', 1],
        ['HARDCODED_SECRET', '.env', 2],
        ['DOTENV_SECRET', '.env', 3],
        ['GITHUB_TOKEN', 'src/config.js', 1],
        ['HIGH_ENTROPY_SECRET', 'src/config.js', 2],
        ['DB_CONNECTION_STRING', 'src/config.js', 3],
      ]),
    );

    // Must ignore placeholders, UUIDs, binaries, lockfiles, and node_modules
    expect(result.secrets.some((s) => s.file === 'src/config.js' && s.line === 4)).toBe(false);
    expect(result.secrets.some((s) => s.file === 'src/config.js' && s.line === 5)).toBe(false);
    expect(result.secrets.some((s) => s.file.includes('node_modules'))).toBe(false);
    expect(result.secrets.some((s) => s.file === 'assets/logo.png')).toBe(false);

    // Raw secrets must NEVER appear anywhere in the returned result
    expect(serialized).not.toContain(awsKey);
    expect(serialized).not.toContain(ghToken);
    expect(serialized).not.toContain(dbPass);
    expect(serialized).not.toContain(unknownSecret);
    expect(serialized).not.toContain(uriPass);
  });

  test('scan() integrates secret detection via discovery and includes redacted secrets in ScanResult', async () => {
    const awsKey = 'AKIA1234567890ABCDEF';
    root = await makeRepo({
      'README.md': '# sample repo',
      'config/keys.js': `export const key = "${awsKey}";\n`,
    });

    const result = await scan('https://github.com/acme/seeded-secrets', {
      withClone: async (_url, fn) => fn({ dir: root, commitSha: 'abc1234' }),
      osvClient: { queryBatch: async () => [], fetchRecord: async () => null },
      cache: createMemoryCache(),
    });

    expect(result.secrets).toHaveLength(1);
    expect(result.secrets[0]).toMatchObject({
      ruleId: 'AWS_ACCESS_KEY',
      severity: 'critical',
      file: 'config/keys.js',
      line: 1,
      redactedMatch: 'AKIA****CDEF',
    });
    expect(JSON.stringify(result)).not.toContain(awsKey);
  });
});
