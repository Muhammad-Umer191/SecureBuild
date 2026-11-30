import { request } from './client.js';

const enc = encodeURIComponent;

/** GET /secrets/show/:repoId -> { scan, items, total, counts } */
export async function listSecrets(repoId, params = {}) {
  return request(`/secrets/show/${enc(repoId)}`, { query: params });
}

/** PATCH /secrets/:secretId  body: { status: 'ignored', reason } | { status: 'open' } */
export async function updateSecret(secretId, body) {
  return request(`/secrets/${enc(secretId)}`, { method: 'PATCH', body });
}
