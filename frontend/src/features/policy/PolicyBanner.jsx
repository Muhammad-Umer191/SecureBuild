import { formatDateTime } from '../../lib/format.js';
import './PolicyBanner.css';

/**
 * Displays the explainable Policy Gate decision (PASS / FAIL) and individual rule checks
 * for the active repository's latest scan.
 * Props: policyResult, canEdit, busy, onReevaluate()
 */
export default function PolicyBanner({ policyResult, canEdit, busy, onReevaluate }) {
  if (!policyResult) return null;

  const isPass = policyResult.decision === 'PASS';

  return (
    <section
      className={`card policy-banner policy-banner--${isPass ? 'pass' : 'fail'}`}
      aria-label="Build policy gate decision"
    >
      <div className="policy-banner__head">
        <div className="policy-banner__status">
          <span className={`policy-pill policy-pill--${isPass ? 'pass' : 'fail'}`}>
            Policy {policyResult.decision}
          </span>
          <span className="muted policy-banner__meta">
            v{policyResult.policyVersion}
            {policyResult.evaluatedAt ? ` · Evaluated ${formatDateTime(policyResult.evaluatedAt)}` : ''}
          </span>
        </div>

        {canEdit && onReevaluate && (
          <button type="button" className="btn btn--small" onClick={onReevaluate} disabled={busy}>
            {busy ? 'Evaluating...' : 'Re-check gate'}
          </button>
        )}
      </div>

      <ul className="policy-banner__checks">
        {(policyResult.checks || []).map((check) => (
          <li key={check.ruleName} className="policy-banner__check">
            <span className={`policy-check-dot policy-check-dot--${check.passed ? 'pass' : 'fail'}`} aria-hidden="true">
              {check.passed ? '✓' : '✕'}
            </span>
            <div>
              <span className="mono policy-banner__rule">{check.ruleName}</span>
              <span className="muted"> ({check.actual} / limit {check.threshold}) — </span>
              <span>{check.reason}</span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
