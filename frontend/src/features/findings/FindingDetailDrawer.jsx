import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getFinding, updateFinding } from '../../api/findings.js';
import SeverityBadge from '../../components/SeverityBadge.jsx';
import CopyButton from '../../components/CopyButton.jsx';
import { Loading, ErrorState } from '../../components/StateMessage.jsx';
import { parseCvssVector } from '../../lib/cvss.js';
import { upgradeCommands } from '../../lib/upgradeCommand.js';
import { safeHttpUrl } from '../../lib/safeUrl.js';
import { formatDate, formatDateTime } from '../../lib/format.js';
import IgnoreReasonDialog from '../../components/IgnoreReasonDialog.jsx';
import './FindingDetailDrawer.css';

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Must match the slide-out animation in FindingDetailDrawer.css.
const CLOSE_MS = 200;

function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}


/**
 * Right-side slide-over with everything about one finding.
 * Props: findingId, role ('admin' | 'analyst' | 'viewer'), onClose(), onChanged?(updatedFinding)
 */
export default function FindingDetailDrawer({ findingId, role, onClose, onChanged }) {
  const titleId = useId();
  const panelRef = useRef(null);
  const closeRef = useRef(null);
  const openerRef = useRef(typeof document !== 'undefined' ? document.activeElement : null);
  const [state, setState] = useState({ status: 'loading', finding: null, error: null });
  const [closing, setClosing] = useState(false);
  const [ignoreOpen, setIgnoreOpen] = useState(false);
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState(null);
  const statusBtnRef = useRef(null);
  const canModify = role === 'admin' || role === 'analyst';

  // Slide the panel out, then unmount. Every way of closing goes through here.
  const closingRef = useRef(false);
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    window.setTimeout(onClose, prefersReducedMotion() ? 0 : CLOSE_MS);
  }, [onClose]);

  const load = useCallback(() => {
    let cancelled = false;
    setState({ status: 'loading', finding: null, error: null });
    getFinding(findingId).then(
      (finding) => !cancelled && setState({ status: 'ready', finding, error: null }),
      (error) =>
        !cancelled &&
        setState({
          status: error?.status === 404 || error?.code === 'NOT_FOUND' ? 'notfound' : 'error',
          finding: null,
          error,
        }),
    );
    return () => {
      cancelled = true;
    };
  }, [findingId]);

  useEffect(() => load(), [load]);

  // Focus management + scroll lock.
  useEffect(() => {
    const opener = openerRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) opener.focus();
    };
  }, []);

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      requestClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const nodes = Array.from(panelRef.current?.querySelectorAll(FOCUSABLE) || []).filter(
      (n) => !n.hasAttribute('disabled') && n.getAttribute('aria-hidden') !== 'true',
    );
    if (nodes.length === 0) {
      e.preventDefault();
      return;
    }
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !panelRef.current.contains(active))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (active === last || !panelRef.current.contains(active))) {
      e.preventDefault();
      first.focus();
    }
  }

  function handleUpdated(updated) {
    setState({ status: 'ready', finding: updated, error: null });
    onChanged?.(updated);
  }

  async function reopen() {
    setStatusBusy(true);
    setStatusError(null);
    try {
      handleUpdated(await updateFinding(f.id, { status: 'open' }));
    } catch (e) {
      setStatusError(e?.message || 'Could not re-open the finding.');
    } finally {
      setStatusBusy(false);
    }
  }

  // After the ignore dialog closes (or the status flips), keep focus on the header action.
  function closeIgnoreDialog() {
    setIgnoreOpen(false);
    window.requestAnimationFrame?.(() => statusBtnRef.current?.focus());
  }

  const f = state.finding;

  return createPortal(
    <div className={`drawer-root${closing ? ' drawer-root--closing' : ''}`} onKeyDown={onKeyDown}>
      <div className="drawer-backdrop" data-testid="drawer-backdrop" onClick={requestClose} />
      <aside
        ref={panelRef}
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={state.status === 'loading'}
      >
        <header className="drawer__header">
          <div className="drawer__heading">
            <h2 id={titleId} className="drawer__title">
              {f ? f.vulnId : 'Finding details'}
            </h2>
            {f ? <p className="drawer__summary">{f.summary}</p> : null}
          </div>
          <div className="drawer__actions">
            {f && canModify && f.status !== 'ignored' && (
              <button
                ref={statusBtnRef}
                type="button"
                className="btn btn--primary drawer__btn"
                onClick={() => setIgnoreOpen(true)}
              >
                <svg className="drawer__btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M2 2l12 12M6.6 3.6A6.6 6.6 0 0 1 8 3.5c3.5 0 6 3.2 6.5 4.5a8 8 0 0 1-1.9 2.6M4.2 4.9A8.3 8.3 0 0 0 1.5 8c.5 1.3 3 4.5 6.5 4.5a6.4 6.4 0 0 0 2.6-.5" />
                  <path d="M6.6 6.6a2 2 0 0 0 2.8 2.8" />
                </svg>
                Ignore finding
              </button>
            )}
            {f && canModify && f.status === 'ignored' && (
              <button
                ref={statusBtnRef}
                type="button"
                className="btn btn--primary drawer__btn"
                disabled={statusBusy}
                onClick={reopen}
              >
                <svg className="drawer__btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                  <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 2.5v3h3" />
                </svg>
                {statusBusy ? 'Re-opening...' : 'Re-open'}
              </button>
            )}
            <button
              ref={closeRef}
              type="button"
              className="btn drawer__btn drawer__close"
              onClick={requestClose}
              aria-label="Close finding details"
            >
              <svg className="drawer__btn-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
                <path d="M4 4l8 8M12 4l-8 8" />
              </svg>
              Close
            </button>
          </div>
        </header>
        {statusError && (
          <p role="alert" className="field-error drawer__status-error">
            {statusError}
          </p>
        )}

        <div className="drawer__body">
          {state.status === 'loading' && <Loading label="Loading finding..." />}
          {state.status === 'notfound' && (
            <ErrorState title="Finding not found" message="It may have been removed, or you may not have access to it." />
          )}
          {state.status === 'error' && (
            <ErrorState title="Could not load this finding" message={state.error?.message} onRetry={load} />
          )}
          {state.status === 'ready' && f && <FindingContent finding={f} />}
        </div>
      </aside>

      {ignoreOpen && f && (
        <IgnoreReasonDialog
          title={`Ignore ${f.vulnId}?`}
          description={
            <>
              It will be hidden from open findings for <span className="mono">{f.package.name}</span> in this
              repository, including in later scans. You can re-open it at any time.
            </>
          }
          confirmLabel="Ignore finding"
          placeholder="e.g. Only used in test tooling, not shipped to production"
          onCancel={closeIgnoreDialog}
          onConfirm={async (reason) => {
            handleUpdated(await updateFinding(f.id, { status: 'ignored', reason }));
            closeIgnoreDialog();
          }}
        />
      )}
    </div>,
    document.body,
  );
}

function Section({ title, children }) {
  return (
    <section className="drawer-section">
      <h3 className="drawer-section__title">{title}</h3>
      {children}
    </section>
  );
}

function FindingContent({ finding: f }) {
  const cvss = parseCvssVector(f.cvssVector);
  const fixCommands = f.recommendedFix ? upgradeCommands(f.package.ecosystem, f.package.name, f.recommendedFix) : null;
  const path = Array.isArray(f.dependencyPath) ? f.dependencyPath : [];

  return (
    <>
      <div className="drawer__meta">
        <SeverityBadge severity={f.severity} />
        <span className="drawer__score">
          {typeof f.score === 'number' ? `CVSS ${f.score.toFixed(1)}` : 'No CVSS score'}
        </span>
        {f.status === 'ignored' && <span className="tag tag--ignored">Ignored</span>}
      </div>

      {f.status === 'ignored' && (
        <div className="drawer__ignored">
          <p>This finding is ignored{f.ignore?.at ? ` since ${formatDateTime(f.ignore.at)}` : ''}.</p>
          {f.ignore?.reason && (
            <p className="drawer__ignored-reason" data-testid="ignore-reason">
              Reason: {f.ignore.reason}
            </p>
          )}
        </div>
      )}

      <Section title="Severity">
        {f.cvssVector ? (
          <>
            <p className="mono drawer__vector" data-testid="cvss-vector">{f.cvssVector}</p>
            {cvss ? (
              <dl className="metric-list" aria-label="CVSS vector breakdown">
                {cvss.metrics.map((m) => (
                  <div key={m.key} className="metric-list__row">
                    <dt>
                      {m.label} <span className="mono muted">({m.key}:{m.value})</span>
                    </dt>
                    <dd>{m.text}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="muted">The vector could not be broken down into metrics.</p>
            )}
          </>
        ) : (
          <p className="muted">No CVSS vector is available for this finding.</p>
        )}
        {f.scoring?.explanation && <p className="drawer__explain">{f.scoring.explanation}</p>}
      </Section>

      <Section title="Affected package">
        <p>
          <strong className="mono">{f.package.name}@{f.package.version}</strong>{' '}
          <span className="tag">{f.package.ecosystem}</span>{' '}
          <span className="tag">{f.direct ? 'Direct' : 'Transitive'}</span>
        </p>
        {path.length > 0 && (
          <>
            <p className="muted drawer__label" id="dep-path-label">Dependency path</p>
            <ol className="dep-path" aria-labelledby="dep-path-label">
              {path.map((step, i) => (
                <li key={`${step}-${i}`} aria-current={i === path.length - 1 ? 'true' : undefined}>
                  <span className="mono">{step}</span>
                </li>
              ))}
            </ol>
          </>
        )}
      </Section>

      <Section title="Fix">
        {f.fixedVersions?.length ? (
          <p>
            Fixed in:{' '}
            {f.fixedVersions.map((v) => (
              <span key={v} className="tag mono">{v}</span>
            ))}
          </p>
        ) : (
          <p className="muted">No fixed version is known yet.</p>
        )}
        {f.recommendedFix && (
          <p>
            Recommended: <strong className="mono">{f.package.name}@{f.recommendedFix}</strong>
          </p>
        )}
        {f.recommendedFix && fixCommands && (
          <ul className="cmd-list">
            {fixCommands.map((c) => (
              <li key={c.label} className="cmd-list__row">
                <code className="cmd-list__code" data-testid={`cmd-${c.label}`}>{c.command}</code>
                <CopyButton text={c.command} label={`Copy ${c.label} command`} />
              </li>
            ))}
          </ul>
        )}
        {f.recommendedFix && !fixCommands && (
          <p className="muted">An upgrade command is not shown because the package name or version has unexpected characters.</p>
        )}
      </Section>

      {f.details && (
        <Section title="Advisory details">
          {/* Advisory text is untrusted: render as plain text only, keep line breaks. */}
          <div className="drawer__details">{f.details}</div>
        </Section>
      )}

      <Section title="Linked CVEs">
        {f.cves?.length ? (
          <ul className="cve-list">
            {f.cves.map((c) => (
              <CveItem key={c.cveId} cve={c} />
            ))}
          </ul>
        ) : (
          <p className="muted">No CVE ids are linked to this advisory.</p>
        )}
      </Section>

      <Section title="Weaknesses (CWE)">
        {f.cwes?.length ? (
          <p>
            {f.cwes.map((w) => (
              <span key={w} className="tag mono">{w}</span>
            ))}
          </p>
        ) : (
          <p className="muted">None listed.</p>
        )}
      </Section>

      <Section title="References">
        {f.references?.length ? (
          <ul className="ref-list">
            {f.references.map((r, i) => {
              const href = safeHttpUrl(r.url);
              return (
                <li key={`${r.url}-${i}`}>
                  <span className="tag">{r.type}</span>{' '}
                  {href ? (
                    <a href={href} target="_blank" rel="noopener noreferrer">{href}</a>
                  ) : (
                    <span className="muted ref-list__blocked" title="Link hidden: only http(s) URLs are clickable">
                      {String(r.url)}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted">No references.</p>
        )}
      </Section>

      <Section title="Dates">
        <dl className="date-list">
          <div><dt>Published</dt><dd>{formatDate(f.published)}</dd></div>
          <div><dt>Modified</dt><dd>{formatDate(f.modified)}</dd></div>
          <div><dt>First seen</dt><dd>{formatDate(f.firstSeenAt)}</dd></div>
        </dl>
      </Section>
    </>
  );
}

function CveItem({ cve }) {
  const href = safeHttpUrl(cve.url);
  return (
    <li className="cve-item">
      <div className="cve-item__head">
        {href ? (
          <a href={href} target="_blank" rel="noopener noreferrer" className="mono">{cve.cveId}</a>
        ) : (
          <span className="mono">{cve.cveId}</span>
        )}
        {!cve.error && <SeverityBadge severity={cve.severity} score={cve.score} />}
        {!cve.error && cve.source && <span className="muted">Source: {cve.source}</span>}
      </div>
      {cve.error === 'UPSTREAM_UNAVAILABLE' ? (
        <p className="muted cve-item__note">CVE details are temporarily unavailable (the CVE database could not be reached). Try again later.</p>
      ) : cve.error ? (
        <p className="muted cve-item__note">CVE details could not be loaded.</p>
      ) : (
        <>
          {cve.description && <p className="cve-item__desc">{cve.description}</p>}
          {cve.vector && <p className="mono muted">{cve.vector}</p>}
        </>
      )}
    </li>
  );
}
