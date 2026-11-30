import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './Modal.css';
import './IgnoreReasonDialog.css';

const REASON_MIN = 5;
const REASON_MAX = 500;

function validateReason(raw) {
  const len = raw.trim().length;
  if (len < REASON_MIN) return `Please enter at least ${REASON_MIN} characters.`;
  if (len > REASON_MAX) return `Please keep the reason under ${REASON_MAX} characters (currently ${len}).`;
  return null;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal for ignoring something with a reason (findings, secrets). The modal is the confirmation.
 * Props: title, description (node), confirmLabel, placeholder, onConfirm(reason) -> Promise (throw to show an error), onCancel()
 */
export default function IgnoreReasonDialog({
  title,
  description,
  confirmLabel = 'Ignore',
  placeholder,
  onConfirm,
  onCancel,
}) {
  const [reason, setReason] = useState('');
  // Validate on submit only. Validating on blur made the error appear while the mouse
  // was pressed on Cancel, pushing the button away so the click never landed.
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const dialogRef = useRef(null);
  const inputRef = useRef(null);
  const titleId = useId();
  const reasonId = useId();
  const errId = useId();
  const hintId = useId();
  const validation = validateReason(reason);
  const showValidation = submitted && validation;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function onSubmit(e) {
    e.preventDefault();
    setSubmitted(true);
    if (validation) {
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      setError(err?.message || 'Could not save. Please try again.');
      setBusy(false);
    }
  }

  // Keys stay inside the modal (it may render inside another dialog's tree): Escape closes
  // only this modal, and Tab cycles within it.
  function onKeyDown(e) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (!busy) onCancel();
      return;
    }
    if (e.key !== 'Tab') return;
    const nodes = Array.from(dialogRef.current?.querySelectorAll(FOCUSABLE) || []);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div className="modal-root modal-root--over-drawer" onKeyDown={onKeyDown}>
      <div className="modal-backdrop" onClick={() => !busy && onCancel()} />
      <div ref={dialogRef} className="card modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="modal__header">
          <h2 id={titleId} className="modal__title">
            {title}
          </h2>
        </div>
        <form className="ignore-form" onSubmit={onSubmit} noValidate>
          {description && <p className="muted modal__message">{description}</p>}
          <label htmlFor={reasonId} className="ignore-form__label">
            Reason
          </label>
          <textarea
            ref={inputRef}
            id={reasonId}
            className="ignore-form__input"
            rows={4}
            value={reason}
            placeholder={placeholder}
            onChange={(e) => setReason(e.target.value)}
            aria-invalid={showValidation ? 'true' : 'false'}
            aria-describedby={showValidation ? `${hintId} ${errId}` : hintId}
          />
          <div className="ignore-form__meta">
            <span id={hintId} className="muted">
              {REASON_MIN}-{REASON_MAX} characters · {reason.trim().length}/{REASON_MAX}
            </span>
          </div>
          {showValidation && (
            <p id={errId} role="alert" className="ignore-form__error">
              {validation}
            </p>
          )}
          {error && (
            <p role="alert" className="ignore-form__error">
              {error}
            </p>
          )}
          <div className="modal__actions">
            <button type="button" className="btn" disabled={busy} onClick={onCancel}>
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? 'Saving...' : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
