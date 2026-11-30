import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createUser, listUsers, updateUserRole } from '../../api/auth.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import CopyButton from '../../components/CopyButton.jsx';
import { FilterBar, SearchField } from '../../components/FilterControls.jsx';
import Pager from '../../components/Pager.jsx';
import RowActionsMenu from '../../components/RowActionsMenu.jsx';
import StatCard, { StatCardRow } from '../../components/StatCard.jsx';
import { EmptyState, ErrorState, Loading } from '../../components/StateMessage.jsx';
import '../../components/Modal.css';
import './UsersPage.css';

const PAGE_SIZE = 10;

const ROLES = [
  { id: 'admin', label: 'Admin', plural: 'Admins', blurb: 'Manages users and repositories, and sees the audit log.' },
  { id: 'analyst', label: 'Analyst', plural: 'Analysts', blurb: 'Adds and scans repositories, and ignores findings.' },
  { id: 'viewer', label: 'Viewer', plural: 'Viewers', blurb: "Sees results but can't change anything." },
];
const roleOf = (id) => ROLES.find((r) => r.id === id) || { id, label: id, blurb: '' };

/**
 * Admin page: the organisation's users, with role filters, role changes and adding users.
 * Props: currentUser
 */
export default function UsersPage({ currentUser }) {
  const [state, setState] = useState({ status: 'loading', items: [], error: null });
  const [roleFilter, setRoleFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState(null);
  const [roleChange, setRoleChange] = useState(null); // { user, role }
  const [showAdd, setShowAdd] = useState(false);
  const triggerRef = useRef(null);

  const load = useCallback(() => {
    setState((prev) => ({ ...prev, status: prev.items.length ? 'refreshing' : 'loading', error: null }));
    listUsers().then(
      (data) => setState({ status: 'ready', items: data?.items || [], error: null }),
      (error) => setState({ status: 'error', items: [], error }),
    );
  }, []);

  useEffect(() => load(), [load]);

  const users = state.items;
  const needle = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      users.filter(
        (u) =>
          (roleFilter === 'all' || u.role === roleFilter) &&
          (!needle || `${u.name} ${u.email}`.toLowerCase().includes(needle)),
      ),
    [users, roleFilter, needle],
  );
  const pageStart = (Math.min(page, Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))) - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(pageStart, pageStart + PAGE_SIZE);

  useEffect(() => setPage(1), [needle]);

  // Clicking the selected card again (or All users) goes back to everyone.
  function selectRole(key) {
    setRoleFilter((prev) => (key === 'all' || prev === key ? 'all' : key));
    setPage(1);
  }

  function rowActions(user) {
    return ROLES.filter((r) => r.id !== user.role).map((r) => ({
      label: `Make ${r.label.toLowerCase()}`,
      onSelect: (trigger) => {
        triggerRef.current = trigger;
        setActionError(null);
        setRoleChange({ user, role: r.id });
      },
    }));
  }

  async function confirmRoleChange() {
    const { user, role } = roleChange;
    setRoleChange(null);
    try {
      await updateUserRole(user.id, role);
      setState((prev) => ({ ...prev, items: prev.items.map((u) => (u.id === user.id ? { ...u, role } : u)) }));
    } catch (err) {
      setActionError(err?.message || 'Could not change the role.');
    }
    triggerRef.current?.focus();
  }

  const count = (role) => users.filter((u) => u.role === role).length;

  let body;
  if (state.status === 'loading') body = <Loading label="Loading users..." />;
  else if (state.status === 'error')
    body = <ErrorState title="Could not load users" message={state.error?.message} onRetry={load} />;
  else if (filtered.length === 0)
    body = needle ? (
      <EmptyState title="No matches" message={`No user matches "${query.trim()}".`} />
    ) : (
      <EmptyState title="Nobody here" message="No users have this role." />
    );
  else
    body = (
      <div className="users__scroll">
        <table className="users__table">
          <caption className="sr-only">Organization users</caption>
          <colgroup>
            <col />
            <col className="users__col--email" />
            <col className="users__col--role" />
            <col className="users__col--actions" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Email</th>
              <th scope="col">Role</th>
              <th scope="col">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((user) => {
              const isMe = user.id === currentUser.id;
              return (
                <tr key={user.id}>
                  <td>
                    <div className="users__name">
                      <span className="truncate" title={user.name}>
                        {user.name}
                      </span>
                      {isMe && <span className="users__you">You</span>}
                    </div>
                  </td>
                  <td>
                    <span className="truncate muted" title={user.email}>
                      {user.email}
                    </span>
                  </td>
                  <td>
                    <span className={`users__role users__role--${user.role}`}>{roleOf(user.role).label}</span>
                  </td>
                  <td className="users__actions">
                    {/* You can't change your own role (it could lock you out). */}
                    {!isMe && <RowActionsMenu label={`Actions for ${user.name}`} items={rowActions(user)} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );

  return (
    <main className="shell__content">
      <div className="users">
        <div className="users__header">
          <div>
            <h1 className="users__title">Users</h1>
            <p className="muted users__subtitle">
              {users.length} {users.length === 1 ? 'person' : 'people'} in your organization
            </p>
          </div>
          <button type="button" className="btn btn--primary" onClick={() => setShowAdd(true)}>
            + Add user
          </button>
        </div>

        {state.status !== 'error' && users.length > 0 && (
          <StatCardRow label="Users by role">
            <StatCard label="All users" value={users.length} pressed={roleFilter === 'all'} onClick={() => selectRole('all')} />
            {ROLES.map((r) => (
              <StatCard
                key={r.id}
                label={r.plural}
                value={count(r.id)}
                pressed={roleFilter === r.id}
                onClick={() => selectRole(r.id)}
              />
            ))}
          </StatCardRow>
        )}

        <FilterBar label="Filter users">
          <SearchField id="users-search" placeholder="Search name or email" value={query} onChange={setQuery} />
        </FilterBar>

        {actionError && (
          <div className="users__error" role="alert">
            {actionError}
          </div>
        )}

        <div className="card users__tablecard" aria-busy={state.status === 'refreshing'}>
          {body}
          <Pager label="Users pagination" page={page} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} />
        </div>
      </div>

      {roleChange && (
        <ConfirmDialog
          title={`Make ${roleChange.user.name} ${roleOf(roleChange.role).label.toLowerCase()}?`}
          message={`${roleOf(roleChange.role).label}s: ${roleOf(roleChange.role).blurb} You can change this again at any time.`}
          confirmLabel={`Make ${roleOf(roleChange.role).label.toLowerCase()}`}
          onConfirm={confirmRoleChange}
          onCancel={() => {
            setRoleChange(null);
            triggerRef.current?.focus();
          }}
        />
      )}

      {showAdd && (
        <AddUserDialog
          onClose={() => setShowAdd(false)}
          onCreated={(user) => setState((prev) => ({ ...prev, items: [...prev.items, user] }))}
        />
      )}
    </main>
  );
}

/** Modal: add a user, then show their one-time temporary password in the same modal. */
function AddUserDialog({ onClose, onCreated }) {
  const titleId = useId();
  const nameRef = useRef(null);
  const doneRef = useRef(null);
  const [form, setForm] = useState({ name: '', email: '', role: 'analyst' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [created, setCreated] = useState(null); // { user, password }

  useEffect(() => {
    (created ? doneRef : nameRef).current?.focus();
  }, [created]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === 'Escape' && !busy) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [busy, onClose]);

  async function submit(e) {
    e.preventDefault();
    if (!form.name.trim() || !form.email.trim()) {
      setError('Please enter a name and an email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await createUser(form);
      setCreated(result);
      onCreated(result.user);
    } catch (err) {
      setError(err?.message || 'Could not create the user.');
    } finally {
      setBusy(false);
    }
  }

  return createPortal(
    <div className="modal-root">
      <div className="modal-backdrop" onClick={() => !busy && onClose()} />
      <div className="card modal users__modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal__header">
          <h2 id={titleId} className="modal__title">
            {created ? `${created.user.name} is ready` : 'Add user'}
          </h2>
        </div>

        {created ? (
          <div className="modal__form">
            <p className="muted modal__message">
              Share this temporary password with {created.user.email}. It is shown only once.
            </p>
            <div className="users__password">
              <code>{created.password}</code>
              <CopyButton text={created.password} label="Copy password" />
            </div>
            <div className="modal__actions">
              <button ref={doneRef} type="button" className="btn btn--primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form className="modal__form" onSubmit={submit} noValidate>
            <div className="modal__field">
              <label htmlFor="user-name">Full name</label>
              <input
                ref={nameRef}
                id="user-name"
                maxLength={100}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={busy}
              />
            </div>
            <div className="modal__field">
              <label htmlFor="user-email">Email</label>
              <input
                id="user-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                disabled={busy}
              />
            </div>
            <fieldset className="users__roles">
              <legend>Role</legend>
              {ROLES.map((r) => (
                <label key={r.id} className={`users__role-option${form.role === r.id ? ' users__role-option--on' : ''}`}>
                  <input
                    type="radio"
                    name="user-role"
                    value={r.id}
                    checked={form.role === r.id}
                    onChange={() => setForm({ ...form, role: r.id })}
                    disabled={busy}
                  />
                  <span>
                    <strong>{r.label}</strong>
                    <span className="muted">{r.blurb}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {error && (
              <div className="modal__error" role="alert">
                {error}
              </div>
            )}
            <div className="modal__actions">
              <button type="button" className="btn" onClick={onClose} disabled={busy}>
                Cancel
              </button>
              <button type="submit" className="btn btn--primary" disabled={busy}>
                {busy ? 'Adding...' : 'Add user'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
