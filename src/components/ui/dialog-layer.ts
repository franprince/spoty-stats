/**
 * Header menus behind a modal dialog leave Escape and taps to the dialog on
 * top. A modal dialog closes on Escape through its native cancel event even
 * when focus has fallen to the page body, so the menus check whether any
 * dialog is open, not only where the key was pressed.
 */
export function dialogOpen() {
  return (
    typeof document !== 'undefined' &&
    document.querySelector('dialog[open]') !== null
  );
}

/** Whether an event started inside a dialog. */
export function insideDialog(target: EventTarget | null) {
  return target instanceof Element && target.closest('dialog') !== null;
}
