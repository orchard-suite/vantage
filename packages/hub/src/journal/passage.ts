/**
 * A passage moves from a day of a person's journal into the same day of
 * their restricted area (VAN-2024), in one act: the hub cuts the passage,
 * exactly as it reads and found once, from the open day and puts it on the
 * area's day as its own block. The mover never reads the area. Putting it
 * back is the reverse: the block leaves the area's day and returns after
 * the words it followed, or at the end when those are gone. The move also
 * cuts the passage from every earlier version of the open day, and keeps
 * where it sat so its person's journal page shows it in place (VAN-2025).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Surface } from '../audit.ts';
import { requireWorkspace, requireWorkspaceById, type AccessibleWorkspace } from '../authz.ts';
import { badRequest, HttpError } from '../http.ts';
import { maybe } from '../db/db.ts';
import { journalWorkspace } from './text.ts';
import { dayText, isDay, journalRevision, writeDay } from './store.ts';
import { randomId, sha256Bytes } from '../crypto.ts';
import { assetKey } from '../documents/assets.ts';

/** What puts a moved passage back. */
export interface PassageBack {
  readonly from: string;
  readonly day: string;
  readonly text: string;
  /** The words just before it on the day it left, to put it back after. */
  readonly anchor: string;
}

/** How much of what came before a passage is kept to find its place again. */
const ANCHOR = 120;

const block = (text: string, add: string): string => `${text.trimEnd()}${text.trim() ? '\n\n' : ''}${add.trim()}\n`;

async function write(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, day: string, text: string, revision: string, surface: Surface, message: string): Promise<void> {
  const w = await writeDay(ctx, p, ws, day, text, { revision, surface, message, partOf: true });
  if (w.status === 'moved') throw new HttpError(409, `${ws.slug}'s day ${day} changed while the passage moved; read it and move it again`);
}

const cut = (text: string, at: number, length: number): string => {
  const left = `${text.slice(0, at).trimEnd()}${text.slice(0, at).trim() && text.slice(at + length).trim() ? '\n\n' : ''}${text.slice(at + length).trimStart()}`;
  return left.trim() ? `${left.trimEnd()}\n` : '';
};

/** Cuts a moved passage from every version of the open day that still holds it, so no version of the open journal keeps it (VAN-2025). */
async function scrub(ctx: AppContext, home: AccessibleWorkspace, day: string, passage: string): Promise<number> {
  const rows = await ctx.db.query<{ id: string; hash: string }>('select id, hash from journal_versions where workspace_id = $1 and day = $2', [home.id, day]);
  let n = 0;
  for (const v of rows) {
    const bytes = await ctx.blob.get(assetKey(home.org_id, v.hash));
    if (!bytes) continue;
    let text = new TextDecoder().decode(bytes);
    if (!text.includes(passage)) continue;
    for (let at = text.indexOf(passage); at >= 0; at = text.indexOf(passage)) text = cut(text, at, passage.length);
    const data = new TextEncoder().encode(text);
    const hash = await sha256Bytes(data);
    await ctx.blob.put(assetKey(home.org_id, hash), data, 'text/markdown');
    await ctx.db.query('update journal_versions set hash = $2, size = $3, revision = $4 where id = $1', [v.id, hash, data.byteLength, journalRevision(text)]);
    n++;
  }
  return n;
}

/** A passage in a person's area with where it sat on the open day. */
export interface PlacedPassage {
  readonly text: string;
  readonly anchor: string;
}

/** The passages that moved into an area on a day, in the order they moved. */
export async function placedPassages(ctx: Pick<AppContext, 'db'>, areaId: string, day: string): Promise<PlacedPassage[]> {
  return ctx.db.query<PlacedPassage>('select text, anchor from area_passages where area_id = $1 and day = $2 order by created_at, id', [areaId, day]);
}

/** Moves a passage of a personal journal day into its person's area. Answers the area and what puts it back. */
export async function movePassage(ctx: AppContext, p: Principal, from: string, day: string, passage: string, to?: string): Promise<{ area: AccessibleWorkspace; back: PassageBack }> {
  if (!isDay(day)) throw badRequest('a passage moves from a journal day: <workspace>/journal/YYYY-MM-DD');
  // The passage leaves the open day for the area, which the run's mark allows; the area is checked as the write.
  const home = await journalWorkspace(ctx, p, from, 'author', { leaving: true });
  const named = to ?? (await maybe<{ slug: string }>(ctx.db, 'select slug from workspaces where area_of = $1 and disabled_at is null', [home.id]))?.slug;
  if (!named) throw badRequest(`${home.slug} has no restricted area for a passage to move into`);
  const area = await requireWorkspace(ctx.db, p, named, 'author');
  if (area.area_of !== home.id) throw badRequest(`a journal passage moves only into its person's restricted area; ${area.slug} is not ${home.slug}'s`);
  const now = await dayText(ctx, home, day);
  const at = now.text.indexOf(passage);
  if (!passage.trim() || at < 0) throw badRequest(`the passage is not on ${home.slug}'s day ${day} as written; give it exactly as it reads there`);
  if (now.text.indexOf(passage, at + 1) >= 0) throw badRequest('the passage reads the same in two places on that day; give more of it so it is found once');
  const there = await dayText(ctx, area, day);
  // The area takes it first: a failure after that leaves the passage in both places, never in neither.
  await write(ctx, p, area, day, block(there.text, passage), there.revision, p.surface, 'a passage moved in');
  await write(ctx, p, home, day, cut(now.text, at, passage.length), now.revision, p.surface, 'a passage moved to the restricted area');
  const anchor = now.text.slice(Math.max(0, at - ANCHOR), at).trimEnd();
  await ctx.db.query('insert into area_passages (id, org_id, area_id, day, text, anchor) values ($1, $2, $3, $4, $5, $6)', [randomId(), area.org_id, area.id, day, passage.trim(), anchor]);
  const scrubbed = await scrub(ctx, home, day, passage);
  ctx.log.info('journal.passage.moved', { from: home.id, to: area.id, day, chars: passage.length, scrubbed });
  return { area, back: { from: home.id, day, text: passage, anchor } };
}

/** Puts a moved passage back on the day it left, as its person's own act. */
export async function passageBack(ctx: AppContext, p: Principal, areaId: string, b: PassageBack): Promise<AccessibleWorkspace> {
  const area = await requireWorkspaceById(ctx.db, p, areaId, 'author');
  const home = await requireWorkspaceById(ctx.db, p, b.from, 'author');
  const there = await dayText(ctx, area, b.day);
  const at = there.text.indexOf(b.text.trim());
  if (at < 0) throw new HttpError(409, `the passage no longer reads in ${area.slug}'s day ${b.day} as it was moved, so it was left there; move it back by hand`);
  const now = await dayText(ctx, home, b.day);
  const after = b.anchor ? now.text.indexOf(b.anchor) : -1;
  const cut = after >= 0 && now.text.indexOf(b.anchor, after + 1) < 0 ? after + b.anchor.length : -1;
  const back = cut >= 0 ? `${now.text.slice(0, cut)}\n\n${b.text.trim()}${now.text.slice(cut).trim() ? `\n\n${now.text.slice(cut).trimStart()}` : '\n'}` : block(now.text, b.text);
  await write(ctx, p, home, b.day, back, now.revision, p.surface, 'a passage moved back from the restricted area');
  const rest = `${there.text.slice(0, at).trimEnd()}${there.text.slice(0, at).trim() && there.text.slice(at + b.text.trim().length).trim() ? '\n\n' : ''}${there.text.slice(at + b.text.trim().length).trimStart()}`;
  await write(ctx, p, area, b.day, rest.trim() ? `${rest.trimEnd()}\n` : '', there.revision, p.surface, 'a passage moved back out');
  await ctx.db.query('delete from area_passages where area_id = $1 and day = $2 and text = $3', [area.id, b.day, b.text.trim()]);
  ctx.log.info('journal.passage.back', { from: area.id, to: home.id, day: b.day });
  return home;
}
