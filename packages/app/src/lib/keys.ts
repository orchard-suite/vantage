/** Whether a key press belongs to a field the reader types in, so a page's own keys leave it alone. */
export const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
