/**
 * The part of the page a hash names: an element with that id, else a
 * heading of a text the hub drew, which carries its name as `data-anchor`
 * so words a person wrote never take an id the app uses. The browser finds
 * only the first kind, so whatever follows a hash asks here.
 */
export function anchored(hash: string): HTMLElement | null {
  const id = decodeURIComponent(hash.replace(/^#/, ''));
  if (!id) return null;
  return document.getElementById(id) ?? document.querySelector<HTMLElement>(`#main [data-anchor="${CSS.escape(id)}"]`);
}

/** Marks where a question or a held act is drawn, so a notice of it opens the page there (hub: notify/ask.ts). */
export const askAt = (id: string | null | undefined): { readonly 'data-anchor'?: string } => (id ? { 'data-anchor': `ask-${id}` } : {});
