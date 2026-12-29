/**
 * Rewriting a journal day's saved versions, for words that must not stay in
 * them (VAN-0031). A passage moved to a restricted area is cut from every
 * version (VAN-2025); a passage struck is replaced by a mark in every
 * version once the day no longer holds it. Either way the old text leaves
 * the page store when no version names it any more. The audit log keeps
 * that a strike happened, never the words.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { badRequest } from '../http.ts';
import { sha256Bytes } from '../crypto.ts';
import { assetKey } from '../documents/assets.ts';
import { whoOf } from '../decisions/write.ts';
import { STRUCK } from '../decisions/strike.ts';
import { journalWorkspace } from './text.ts';
import { dayText, isDay, journalRevision } from './store.ts';
import { dayNotes, strikeNotes } from './notes.ts';

/**
 * Applies `change` to the text of every version of a day and stores what changed. Answers the versions
 * changed. An old text no version names any more leaves the page store.
 */
export async function rewriteVersions(ctx: AppContext, home: Pick<AccessibleWorkspace, 'id' | 'org_id'>, day: string, change: (text: string) => string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; hash: string }>('select id, hash from journal_versions where workspace_id = $1 and day = $2', [home.id, day]);
  const released = new Set<string>();
  let n = 0;
  for (const v of rows) {
    const bytes = await ctx.blob.get(assetKey(home.org_id, v.hash));
    if (!bytes) continue;
    const before = new TextDecoder().decode(bytes);
    const after = change(before);
    if (after === before) continue;
    const data = new TextEncoder().encode(after);
    const hash = await sha256Bytes(data);
    await ctx.blob.put(assetKey(home.org_id, hash), data, 'text/markdown');
    await ctx.db.query('update journal_versions set hash = $2, size = $3, revision = $4 where id = $1', [v.id, hash, data.byteLength, journalRevision(after)]);
    released.add(v.hash);
    n++;
  }
  for (const hash of released) {
    const named = await ctx.db.query('select 1 from journal_versions where org_id = $1 and hash = $2 limit 1', [home.org_id, hash]);
    if (!named.length) await ctx.blob.delete(assetKey(home.org_id, hash));
  }
  return n;
}

export interface DayStrike {
  readonly address: string;
  /** How many versions and notes held each passage, in the order sent. */
  readonly found: readonly number[];
  readonly versions: number;
  /** How many of the day's notes held one. */
  readonly notes: number;
}

/** Strikes passages from every saved version of a journal day that its author may write, once the day no longer holds them. */
export async function strikeDay(ctx: AppContext, p: Principal, slug: string, day: string, texts: readonly string[]): Promise<DayStrike> {
  if (!isDay(day)) throw badRequest('a strike names a journal day: <space>/journal/YYYY-MM-DD');
  const passages = texts.map((t) => t.trim());
  if (!passages.length || passages.length > 20 || passages.some((t) => t.length < 3 || t.length > 4000)) throw badRequest('a strike takes 1 to 20 passages of 3 to 4000 characters each');
  const home = await journalWorkspace(ctx, p, slug, 'author');
  const address = `${home.slug}/journal/${day}`;
  const now = await dayText(ctx, home, day);
  const held = passages.flatMap((t, i) => (now.text.includes(t) ? [`text[${i}]`] : []));
  if (held.length) throw badRequest(`${address} still holds ${held.join(', ')}: take it off the page first, then strike it from the saved versions`);
  const found = passages.map(() => 0);
  const rows = await ctx.db.query<{ hash: string }>('select hash from journal_versions where workspace_id = $1 and day = $2', [home.id, day]);
  for (const v of rows) {
    const bytes = await ctx.blob.get(assetKey(home.org_id, v.hash));
    const text = bytes ? new TextDecoder().decode(bytes) : '';
    passages.forEach((t, i) => {
      if (text.includes(t)) found[i]!++;
    });
  }
  const inNotes = await dayNotes(ctx.db, home.id, day);
  passages.forEach((t, i) => {
    found[i]! += inNotes.filter((x) => x.text.includes(t) || x.subject.includes(t)).length;
  });
  const missing = found.flatMap((n, i) => (n ? [] : [`text[${i}]`]));
  if (missing.length) throw badRequest(`no saved version or note of ${address} holds ${missing.join(', ')}: copy each passage exactly as an old version reads (vantage_history, then vantage_read with the version) or as a note does (vantage_read ${address}#notes)`);
  const versions = await rewriteVersions(ctx, home, day, (text) => passages.reduce((s, t) => s.split(t).join(STRUCK), text));
  const notes = await strikeNotes(ctx.db, home.id, day, passages);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: whoOf(p), what: 'journal.strike', surface: p.surface, target: `journal:${home.id}/${day}`, details: { day, passages: passages.length, versions, notes } });
  return { address, found, versions, notes };
}

export const dayStrikeText = (r: DayStrike): string =>
  `Struck ${r.found.length} passage${r.found.length === 1 ? '' : 's'} from ${r.versions} saved version${r.versions === 1 ? '' : 's'} and ${r.notes} note${r.notes === 1 ? '' : 's'} of ${r.address}; each reads ${STRUCK} now.`;
