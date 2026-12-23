/**
 * Hands focus to the view's main heading when a recovery action unmounts the
 * empty-state panel that held the clicked button.
 */
export function recoverWithHeadingFocus(
  root: HTMLElement | null,
  action: () => void,
): void {
  const view = root?.closest('main') ?? null;
  const heading = view?.querySelector<HTMLElement>('h1');
  action();
  if (heading) {
    if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}
