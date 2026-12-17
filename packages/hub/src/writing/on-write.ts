/**
 * The words an item write's answer adds when its title or body reads hard
 * by the organization's writing rules (VAN-3150), or nothing.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { bodyOf } from '../tracking/read.ts';
import { insideLine, insideWords, lintItem, lintLine } from './lint.ts';
import { writingSetting } from './settings.ts';
import { titleFaults } from './title.ts';

export async function readsHard(ctx: AppContext, p: Principal, key: string, input: { readonly title?: string | undefined; readonly body?: string | undefined; readonly edits?: readonly unknown[] | undefined }): Promise<string> {
  if (input.title === undefined && input.body === undefined && !input.edits) return '';
  const w = await writingSetting(ctx.db, p.orgId);
  if (!w.warn) return '';
  const body = input.edits ? await bodyOf(ctx, (await findItem(ctx, p, key)).item) : input.body;
  // A person's title hears what an agent's would be refused for (VAN-0023).
  const title = input.title === undefined ? [] : titleFaults(w, input.title);
  return lintLine([...new Set([...title, ...lintItem(w, { title: input.title, body })])].slice(0, 6));
}

/** The words an agent's question hears when a person would read the hub's inside words in it. */
export async function asksHard(ctx: AppContext, p: Principal, parts: readonly (string | undefined)[]): Promise<string> {
  const w = await writingSetting(ctx.db, p.orgId);
  return w.warn ? insideLine(insideWords(w, parts.filter(Boolean).join('\n'))) : '';
}
