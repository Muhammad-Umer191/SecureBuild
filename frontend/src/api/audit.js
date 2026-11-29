import { request, USE_FAKE_API } from './client.js';

const fake = () => import('./fake/portal.js');

/** Normalize a backend AuditLog document (`_id` -> `id`, actor ObjectId -> string). */
export function toAuditEntry(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const { _id, __v, ...rest } = doc;
  const actor = rest.actor && typeof rest.actor === 'object' ? String(rest.actor._id ?? rest.actor.id) : rest.actor;
  return {
    ...rest,
    id: String(rest.id ?? _id),
    actor: actor ? String(actor) : null,
    details: rest.details || {},
  };
}

/** GET /audit?page&limit -> { items, page, limit, total } (admin only) */
export async function listAuditLog({ page = 1, limit = 25 } = {}) {
  if (USE_FAKE_API) return (await fake()).listAuditLog({ page, limit });
  const data = await request('/audit', { query: { page, limit } });
  return {
    items: (data?.items || []).map(toAuditEntry),
    page: data?.page ?? page,
    limit: data?.limit ?? limit,
    total: data?.total ?? 0,
  };
}
