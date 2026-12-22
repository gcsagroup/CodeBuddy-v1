import { useEffect, type RefObject } from 'react';

// Closing a portal can leave focus on the page instead of inside the form.
export function useEditorEscape(
  form: RefObject<HTMLFormElement | null>,
  enabled: boolean,
  cancel: () => void
) {
  useEffect(() => {
    if (!enabled) return;
    function handleEscape(event: KeyboardEvent) {
      const editor = form.current;
      if (
        !editor || event.key !== 'Escape' || event.isComposing || event.repeat ||
        event.defaultPrevented || editor.closest('[hidden], [inert], [aria-hidden="true"]') ||
        (event.target !== document.body && !editor.contains(event.target as Node)) ||
        document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"]') ||
        editor.querySelector('[role="combobox"][aria-expanded="true"]')
      ) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    }
    document.addEventListener('keydown', handleEscape, true);
    return () => document.removeEventListener('keydown', handleEscape, true);
  }, [form, enabled, cancel]);
}
