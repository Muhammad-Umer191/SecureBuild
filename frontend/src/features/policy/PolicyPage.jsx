import { useCallback, useEffect, useState } from 'react';
import { getPolicy, updatePolicy } from '../../api/policy.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import { ErrorState, Loading } from '../../components/StateMessage.jsx';
import { formatDateTime } from '../../lib/format.js';
import './PolicyPage.css';

/**
 * Admin-only Build Policy Gate configuration page.
 * Props: currentUser
 */
export default function PolicyPage({ currentUser }) {
  const [state, setState] = useState({ status: 'loading', policy: null, error: null });
  const [maxCritical, setMaxCritical] = useState('0');
  const [maxHigh, setMaxHigh] = useState('5');
  const [blockOnSecrets, setBlockOnSecrets] = useState(true);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [savedMessage, setSavedMessage] = useState(null);

  const load = useCallback(() => {
    setState((prev) => ({ ...prev, status: prev.policy ? 'refreshing' : 'loading', error: null }));
    getPolicy().then(
      (policy) => {
        setState({ status: 'ready', policy, error: null });
        setMaxCritical(String(policy.maxCritical ?? 0));
        setMaxHigh(String(policy.maxHigh ?? 5));
        setBlockOnSecrets(Boolean(policy.blockOnSecrets ?? true));
      },
      (error) => setState({ status: 'error', policy: null, error }),
    );
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function handleFormSubmit(e) {
    e.preventDefault();
    setSaveError(null);
    setSavedMessage(null);

    const crit = Number(maxCritical);
    const high = Number(maxHigh);
    if (!Number.isInteger(crit) || crit < 0 || !Number.isInteger(high) || high < 0) {
      setSaveError('Thresholds must be whole numbers of 0 or higher.');
      return;
    }
    setConfirmOpen(true);
  }

  async function confirmSave() {
    setConfirmOpen(false);
    setSaving(true);
    setSaveError(null);
    setSavedMessage(null);
    try {
      const updated = await updatePolicy({
        maxCritical: Number(maxCritical),
        maxHigh: Number(maxHigh),
        blockOnSecrets,
      });
      setState({ status: 'ready', policy: updated, error: null });
      setMaxCritical(String(updated.maxCritical));
      setMaxHigh(String(updated.maxHigh));
      setBlockOnSecrets(Boolean(updated.blockOnSecrets));
      setSavedMessage(`Saved Policy v${updated.policyVersion}. Re-check or rescan repositories to apply the new gate.`);
    } catch (err) {
      setSaveError(err?.message || 'Could not update policy thresholds.');
    } finally {
      setSaving(false);
    }
  }

  if (currentUser?.role !== 'admin') {
    return (
      <main className="shell__content">
        <div className="card">
          <ErrorState title="Restricted" message="Only administrators can configure build policy rules." />
        </div>
      </main>
    );
  }

  return (
    <main className="shell__content">
      <div className="policy">
        <div className="policy__header">
          <div>
            <h1 className="policy__title">Build policy gate</h1>
            <p className="muted policy__subtitle">
              Configure thresholds evaluated on each scan to produce an explainable PASS / FAIL decision.
            </p>
          </div>
          {state.policy && (
            <span className="policy__version">Policy v{state.policy.policyVersion}</span>
          )}
        </div>

        {state.status === 'loading' && (
          <div className="card">
            <Loading label="Loading policy rules..." />
          </div>
        )}

        {state.status === 'error' && (
          <div className="card">
            <ErrorState title="Could not load policy" message={state.error?.message} onRetry={load} />
          </div>
        )}

        {state.policy && (
          <form className="card policy__card" onSubmit={handleFormSubmit} noValidate>
            <div className="policy__grid">
              <div className="policy__field">
                <label htmlFor="policy-max-critical">Max open critical vulnerabilities</label>
                <input
                  id="policy-max-critical"
                  type="number"
                  min={0}
                  step={1}
                  value={maxCritical}
                  onChange={(e) => setMaxCritical(e.target.value)}
                  disabled={saving}
                />
                <span className="muted policy__hint">
                  Rule <code className="mono">MAX_CRITICAL_VULNS</code> fails if open critical CVEs exceed this limit.
                </span>
              </div>

              <div className="policy__field">
                <label htmlFor="policy-max-high">Max open high vulnerabilities</label>
                <input
                  id="policy-max-high"
                  type="number"
                  min={0}
                  step={1}
                  value={maxHigh}
                  onChange={(e) => setMaxHigh(e.target.value)}
                  disabled={saving}
                />
                <span className="muted policy__hint">
                  Rule <code className="mono">MAX_HIGH_VULNS</code> fails if open high CVEs exceed this limit.
                </span>
              </div>

              <label className="policy__check" htmlFor="policy-block-secrets">
                <input
                  id="policy-block-secrets"
                  type="checkbox"
                  checked={blockOnSecrets}
                  onChange={(e) => setBlockOnSecrets(e.target.checked)}
                  disabled={saving}
                />
                <span>
                  Block build when open secrets are detected (<code className="mono">NO_OPEN_SECRETS</code>)
                </span>
              </label>
            </div>

            {saveError && (
              <div className="policy__alert policy__alert--error" role="alert">
                {saveError}
              </div>
            )}

            {savedMessage && (
              <div className="policy__alert policy__alert--success" role="status">
                {savedMessage}
              </div>
            )}

            <div className="policy__footer">
              <span className="muted policy__updated">
                {state.policy.updatedAt ? `Last updated ${formatDateTime(state.policy.updatedAt)}` : 'Using default policy'}
              </span>
              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save policy'}
              </button>
            </div>
          </form>
        )}

        {confirmOpen && (
          <ConfirmDialog
            title="Update build policy?"
            message={`Set thresholds to maxCritical=${maxCritical}, maxHigh=${maxHigh}, blockOnSecrets=${blockOnSecrets}. This change is recorded in the audit log.`}
            confirmLabel="Save policy"
            onConfirm={confirmSave}
            onCancel={() => setConfirmOpen(false)}
          />
        )}
      </div>
    </main>
  );
}
