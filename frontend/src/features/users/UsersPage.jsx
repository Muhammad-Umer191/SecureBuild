import { useEffect, useState } from 'react';
import { createUser, listUsers, updateUserRole } from '../../api/auth.js';
import './UsersPage.css';

const ROLES = ['admin', 'analyst', 'viewer'];

export default function UsersPage({ currentUser }) {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({ name: '', email: '', role: 'analyst' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);

  async function reload() {
    try { setUsers((await listUsers()).items || []); } catch (err) { setError(err.message || 'Could not load users.'); }
  }
  useEffect(() => { reload(); }, []);

  async function submit(event) {
    event.preventDefault(); setBusy(true); setError(''); setCreated(null);
    try {
      const result = await createUser(form);
      setCreated(result); setForm({ name: '', email: '', role: 'analyst' });
      await reload();
    } catch (err) { setError(err.message || 'Could not create user.'); }
    finally { setBusy(false); }
  }

  async function changeRole(user, role) {
    setError('');
    try {
      await updateUserRole(user.id, role);
      setUsers((items) => items.map((item) => item.id === user.id ? { ...item, role } : item));
    } catch (err) { setError(err.message || 'Could not update role.'); }
  }

  return (
    <main className="shell__content">
      <div className="users-page">
        <header className="users-page__header"><div><p className="muted">Organization</p><h1>Users</h1><p className="muted">Create accounts and assign organization roles.</p></div></header>
        {error && <p className="users-page__error" role="alert">{error}</p>}
        {created && <section className="users-page__credential" role="status"><strong>{created.user.name} is ready.</strong><p>Share this temporary password with {created.user.email}. It is shown once.</p><code>{created.password}</code><button className="btn btn--small" type="button" onClick={() => navigator.clipboard?.writeText(created.password)}>Copy password</button></section>}
        <div className="users-page__grid">
          <section className="card users-page__panel"><h2>Add user</h2><form className="users-page__form" onSubmit={submit}>
            <label>Full name<input required maxLength="100" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label>Email<input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label>Role<select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select></label>
            <button className="btn btn--primary" disabled={busy}>{busy ? 'Creating…' : 'Create user'}</button>
          </form></section>
          <section className="card users-page__panel"><h2>Organization users <span>{users.length}</span></h2><div className="users-page__list">{users.map((user) => <div className="users-page__row" key={user.id}><div><strong>{user.name}{user.id === currentUser.id ? ' (you)' : ''}</strong><small>{user.email}</small></div>{user.id === currentUser.id ? <span className="users-page__role">{user.role}</span> : <select aria-label={`Role for ${user.name}`} value={user.role} onChange={(e) => changeRole(user, e.target.value)}>{ROLES.map((role) => <option key={role}>{role}</option>)}</select>}</div>)}{!users.length && <p className="muted">No users found.</p>}</div></section>
        </div>
      </div>
    </main>
  );
}
