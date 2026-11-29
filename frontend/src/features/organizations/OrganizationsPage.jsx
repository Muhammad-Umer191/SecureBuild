import { useEffect, useState } from 'react';
import { approveOrganizationEmail, createOrganization, joinOrganization, listAvailableOrganizations, listOrganizations, setActiveOrganization } from '../../api/organizations.js';

export default function OrganizationsPage({ activeOrganizationId, onActiveOrganizationChanged, onOrganizationsChanged }) {
  const [orgs, setOrgs] = useState([]);
  const [available, setAvailable] = useState([]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [selected, setSelected] = useState('');
  const [availableSelected, setAvailableSelected] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function reload() {
    const [mine, discoverable] = await Promise.all([listOrganizations(), listAvailableOrganizations()]);
    setOrgs(mine); setAvailable(discoverable); setSelected(mine.some((o) => o.id === activeOrganizationId) ? activeOrganizationId : mine[0]?.id || '');
    setAvailableSelected((id) => discoverable.some((o) => o.id === id) ? id : discoverable[0]?.id || '');
  }
  useEffect(() => { reload().catch((e) => setError(e.message)); }, [activeOrganizationId]);
  async function run(action) {
    setError(''); setMessage('');
    try {
      const result = await action();
      if (result?.active && result?.id) onActiveOrganizationChanged?.(result);
      await reload(); onOrganizationsChanged?.(); setMessage('Organization details updated.');
    }
    catch (e) { setError(e.message || 'Could not update organization.'); }
  }
  const active = orgs.find((o) => o.id === selected);
  return <section className="card" style={{ padding: 24, maxWidth: 760 }}>
    <h1>Organizations</h1>
    <p className="muted">Repositories belong to an organization. You can only see organizations that have approved your email.</p>
    <form onSubmit={(e) => { e.preventDefault(); run(async () => { const created = await createOrganization(name); setName(''); return created; }); }}>
      <label htmlFor="org-name">Create organization</label><div style={{ display: 'flex', gap: 8, margin: '8px 0 20px' }}>
        <input id="org-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} placeholder="Organization name" />
        <button className="btn btn--primary">Create</button></div>
    </form>
    {available.length > 0 && <div style={{ marginBottom: 20 }}><label htmlFor="available-org">Available to join</label>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}><select id="available-org" value={availableSelected} onChange={(e) => setAvailableSelected(e.target.value)}>
        {available.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
        <button className="btn" onClick={() => run(async () => {
          return joinOrganization(availableSelected);
        })}>Join</button></div></div>}
    {orgs.length > 0 ? <><label htmlFor="my-org">Active organization</label><select id="my-org" value={selected} onChange={(e) => {
      const id = e.target.value; setSelected(id); setError(''); setMessage('');
      setActiveOrganization(id).then((org) => { onActiveOrganizationChanged?.(org); setMessage(`Active organization: ${org.name}`); })
        .catch((e) => { setError(e.message || 'Could not switch organization.'); setSelected(activeOrganizationId || ''); });
    }} style={{ display: 'block', marginTop: 8 }}>
      {orgs.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.role}</option>)}</select>
      {active?.role === 'admin' && <form onSubmit={(e) => { e.preventDefault(); run(() => approveOrganizationEmail(active.id, email, role)); }} style={{ marginTop: 24 }}>
        <h2>Approve a member</h2><p className="muted">The user can discover and join this organization after approval.</p>
        <label htmlFor="member-email">User email</label><input id="member-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="member-role" style={{ marginTop: 12 }}>Organization role</label><select id="member-role" value={role} onChange={(e) => setRole(e.target.value)}><option value="viewer">Viewer</option><option value="analyst">Analyst</option><option value="admin">Admin</option></select>
        <button className="btn btn--primary" style={{ display: 'block', marginTop: 12 }}>Approve email</button>
      </form>}</> : <p className="muted">You have not joined an organization.</p>}
    {message && <p role="status">{message}</p>}{error && <p role="alert">{error}</p>}
  </section>;
}
