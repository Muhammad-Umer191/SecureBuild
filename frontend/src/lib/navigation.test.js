import { describe, it, expect } from 'vitest';
import { buildHash, parseHash } from './navigation.js';

describe('navigation hash', () => {
  it('round-trips each screen', () => {
    for (const loc of [
      { view: 'dashboard', repoId: null, tab: 'findings' },
      { view: 'audit', repoId: null, tab: 'findings' },
      { view: 'users', repoId: null, tab: 'findings' },
      { view: 'repo', repoId: 'abc123', tab: 'sbom' },
    ]) {
      expect(parseHash(buildHash(loc))).toEqual(loc);
    }
  });

  it('falls back to safe defaults for unknown input', () => {
    expect(parseHash('')).toEqual({ view: 'dashboard', repoId: null, tab: 'findings' });
    expect(parseHash('#/nope/x')).toEqual({ view: 'dashboard', repoId: null, tab: 'findings' });
    expect(parseHash('#/repo/r1/bogus')).toEqual({ view: 'repo', repoId: 'r1', tab: 'findings' });
    expect(parseHash('#/findings/r1')).toEqual({ view: 'dashboard', repoId: null, tab: 'findings' });
  });
});
