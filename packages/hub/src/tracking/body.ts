/** An item's body changed by edits: each old string swapped for its new one, where it stands once. */
import { badRequest } from '../http.ts';

/** Applies body edits in order; each old string must stand in the body exactly once, which is the guard that needs no version. */
export function editBody(key: string, text: string, edits: readonly { readonly old: string; readonly new: string }[]): string {
  let out = text;
  for (const [i, e] of edits.entries()) {
    const at = out.indexOf(e.old);
    if (at < 0) throw badRequest(`edit ${i + 1} to ${key}'s body: the old text is not in it; read ${key} and send text as it stands`);
    if (out.indexOf(e.old, at + 1) >= 0) throw badRequest(`edit ${i + 1} to ${key}'s body: the old text stands more than once; send more of the text around it`);
    out = out.slice(0, at) + e.new + out.slice(at + e.old.length);
  }
  return out;
}
