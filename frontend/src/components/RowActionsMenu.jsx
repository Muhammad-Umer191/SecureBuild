import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './RowActionsMenu.css';

const MENU_WIDTH = 190;

/**
 * "⋯" overflow menu for a table row, or a labelled menu button when `buttonText` is given.
 * Props: label (accessible name of the trigger), items: [{ label, onSelect(trigger), disabled?, danger?, dividerBefore? }],
 *        buttonText?, buttonClassName?, disabled?
 */
export default function RowActionsMenu({ label, items, buttonText, buttonClassName = '', disabled = false }) {
  const menuId = useId();
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);

  const close = useCallback((restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  // Position the menu under the trigger, right-aligned, flipping up near the viewport bottom.
  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight || 0;
    const below = rect.bottom + 4;
    const top = below + menuHeight > window.innerHeight - 8 ? Math.max(8, rect.top - menuHeight - 4) : below;
    const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    setPos({ top, left });
  }, [open]);

  // Focus the first enabled item once the menu is placed.
  useEffect(() => {
    if (open && pos) menuRef.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
  }, [open, pos]);

  // Close on outside click, Escape, scroll or resize.
  useEffect(() => {
    if (!open) return undefined;
    function onPointerDown(e) {
      if (menuRef.current?.contains(e.target) || triggerRef.current?.contains(e.target)) return;
      close();
    }
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(true);
      }
    }
    function onViewportChange() {
      close();
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, close]);

  function onMenuKeyDown(e) {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Tab'].includes(e.key)) return;
    if (e.key === 'Tab') {
      close();
      return;
    }
    e.preventDefault();
    const nodes = [...menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!nodes.length) return;
    const idx = nodes.indexOf(document.activeElement);
    let next = 0;
    if (e.key === 'ArrowDown') next = (idx + 1) % nodes.length;
    else if (e.key === 'ArrowUp') next = (idx - 1 + nodes.length) % nodes.length;
    else if (e.key === 'End') next = nodes.length - 1;
    nodes[next].focus();
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={
          buttonText
            ? `btn row-menu__button ${buttonClassName}${open ? ' row-menu__button--open' : ''}`
            : `row-menu__trigger${open ? ' row-menu__trigger--open' : ''}`
        }
        aria-label={buttonText ? undefined : label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        disabled={disabled}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {buttonText ? (
          <>
            {buttonText}
            <svg className="row-menu__chevron" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </>
        ) : (
          <svg className="row-menu__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <circle cx="3" cy="8" r="1.5" />
            <circle cx="8" cy="8" r="1.5" />
            <circle cx="13" cy="8" r="1.5" />
          </svg>
        )}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            role="menu"
            aria-label={label}
            className="row-menu"
            style={{ width: MENU_WIDTH, top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
            onKeyDown={onMenuKeyDown}
          >
            {items.map((item) => (
              <div key={item.label}>
                {item.dividerBefore && <div className="row-menu__divider" role="separator" />}
                <button
                  type="button"
                  role="menuitem"
                  className={`row-menu__item${item.danger ? ' row-menu__item--danger' : ''}`}
                  disabled={item.disabled}
                  onClick={() => {
                    close();
                    item.onSelect(triggerRef.current);
                  }}
                >
                  {item.label}
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
