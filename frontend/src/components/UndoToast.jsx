import { createPortal } from 'react-dom';
import './UndoToast.css';

/**
 * Bottom-of-screen notice with an Undo button and a countdown bar.
 * The parent owns the timer; this only renders.
 * Props: message, durationMs, onUndo(), onDismiss()
 */
export default function UndoToast({ message, durationMs, onUndo, onDismiss }) {
  return createPortal(
    <div className="undo-toast" role="status" aria-live="polite">
      <span className="undo-toast__message">{message}</span>
      <button type="button" className="undo-toast__undo" onClick={onUndo}>
        Undo
      </button>
      <button type="button" className="undo-toast__close" onClick={onDismiss} aria-label="Dismiss">
        ×
      </button>
      <span className="undo-toast__timer" style={{ animationDuration: `${durationMs}ms` }} aria-hidden="true" />
    </div>,
    document.body,
  );
}
