import { request } from './client.js';

export async function listOrganizations() { return (await request('/organizations')).items || []; }
export async function listAvailableOrganizations() { return (await request('/organizations/available')).items || []; }
export async function createOrganization(name) { return (await request('/organizations', { method: 'POST', body: { name } })).organization; }
export async function approveOrganizationEmail(id, email, role) {
  return request(`/organizations/${encodeURIComponent(id)}/approve`, { method: 'POST', body: { email, role } });
}
export async function joinOrganization(id) {
  return (await request(`/organizations/${encodeURIComponent(id)}/join`, { method: 'POST' })).organization;
}
export async function setActiveOrganization(id) {
  return (await request('/organizations/active', { method: 'PATCH', body: { organizationId: id } })).organization;
}
