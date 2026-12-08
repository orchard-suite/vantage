// upstream: t3code apps/web/src/lib/editableFocus.ts@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
const EDITABLE_SELECTOR = ['input', 'textarea', 'select', '[contenteditable=""]', '[contenteditable="true"]', '[contenteditable="plaintext-only"]', '[role="textbox"]'].join(',');

/** Whether focus is somewhere a person types, inside an open shadow root too. */
export function isEditableFocused(target: EventTarget | null = typeof document === 'undefined' ? null : document.activeElement): boolean {
  let element = target instanceof Element ? target : null;
  while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element !== null && element.closest(EDITABLE_SELECTOR) !== null;
}
