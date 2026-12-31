/** A page's keeping in the text space: `vantage_patch` on `<space>/<document>/stale` sets its owner, whether their agents may propose, or its window. */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import type { Edit } from '@vantage/mcp';
import { badRequest, HttpError } from '../http.ts';
import { parseAddress } from '../text/address.ts';
import type { ChangeResult } from '../text/change.ts';
import { documentLink } from '../text/links.ts';
import { requireDocumentAt } from '../text/things.ts';
import { STALE } from '../text/stale.ts';
import { keepPageAs, type KeepChange } from './act.ts';
import { pageStateText } from './read.ts';

const TAIL = new RegExp(`^[^/#]+/[^/#]+/${STALE}$`);

/** Whether an edit names a page's keeping, not its text. */
export const isKeepEdit = (e: Pick<Edit, 'address'>): boolean => TAIL.test(e.address.trim());

/** The change one edit asks for. */
function changeOf(e: Edit): KeepChange {
  const value = e.value ?? e.new;
  if (e.op === 'set' && e.path === 'owner' && typeof value === 'string') return { owner: value };
  if (e.op === 'set' && e.path === 'agents' && (value === true || value === false || value === 'true' || value === 'false')) return { agents: String(value) === 'true' };
  if (e.op === 'set' && e.path === 'window' && value !== undefined && /^\d+$/.test(String(value))) return { window: Number(value) };
  throw badRequest(`${e.address} takes { op: set, path: owner, value: an email or me }, { op: set, path: agents, value: true or false }, or { op: set, path: window, value: days }; a person confirms the page on the page itself`);
}

/** Makes each document's changes of keeping as one act. */
export async function patchKeeping(ctx: AppContext, p: Principal, edits: readonly Edit[], surface: Surface): Promise<ChangeResult[]> {
  const byAddress = new Map<string, Edit[]>();
  for (const e of edits) byAddress.set(e.address.trim(), [...(byAddress.get(e.address.trim()) ?? []), e]);
  const out: ChangeResult[] = [];
  for (const [address, own] of byAddress) {
    try {
      const a = parseAddress(address);
      if (a.kind !== 'page') throw badRequest(`${address} names no document`);
      const change = Object.assign({}, ...own.map(changeOf)) as KeepChange;
      const { ws, doc } = await requireDocumentAt(ctx, p, a, 'author');
      const s = await keepPageAs(ctx, p, { workspace: ws, document: doc }, change, surface);
      out.push({ address, status: 'saved', link: documentLink(ctx, ws.slug, doc.slug), message: pageStateText(`${ws.slug}/${doc.slug}`, s).split('\n')[2]! });
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      out.push({ address, status: 'refused', message: err.message });
    }
  }
  return out;
}
