import { request } from './client.js';

const enc = encodeURIComponent;

/** GET /policy -> { id, policyVersion, maxCritical, maxHigh, blockOnSecrets, updatedAt } */
export async function getPolicy() {
  return request('/policy');
}

/** PUT /policy -> updated policy object */
export async function updatePolicy({ maxCritical, maxHigh, blockOnSecrets }) {
  return request('/policy', {
    method: 'PUT',
    body: {
      maxCritical: Number(maxCritical),
      maxHigh: Number(maxHigh),
      blockOnSecrets: Boolean(blockOnSecrets),
    },
  });
}

/** POST /policy/evaluate/:repoId -> { scanId, policyResult } */
export async function evaluateRepoPolicy(repoId) {
  return request(`/policy/evaluate/${enc(repoId)}`, { method: 'POST' });
}
