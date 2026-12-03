/**
 * Discard an item made by mistake (VAN-3109): it is kept whole, with its
 * history, read only, and left out of every view; a read of its key
 * answers one line. Its kind's workspace owner, its owner, or an org admin
 * discards it, by their own hand or their agent's in a session, never a
 * background run. Only a closed item nothing needs is discarded: a live
 * item's part-of, waits-on, toward, or proof link to it, or a record or a
 * document that cites it, refuses it; a relates, duplicates, or came-from
 * link stays and reads as discarded. Restore is the undo, by the same
 * people. Both are events (VAN-3006).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findItem, reachOf, requireNotManaged, visibleWhere, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { NOTE_MAX, type EventData, type LinkRel } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';

/** The links from a live item that need what they point at: a discard is refused while one stands. */
export const NEEDS: readonly LinkRel[] = ['part-of', 'waits-on', 'toward', 'proof'];
/** The links from a live item that only mention it: they stay, and read as discarded. */
export const MENTIONS: readonly LinkRel[] = ['relates', 'duplicates', 'came-from'];

export interface DiscardInput {
  readonly note: string;
  /** The item that replaced it, by key. */
  readonly to?: string | undefined;
  /** Say what it would hide and what blocks it, and change nothing. */
  readonly dryRun?: boolean | undefined;
}

/** Why a caller may not discard or restore this item, or undefined when they may. */
async function refusal(ctx: AppContext, p: Principal, f: Found, verb: 'discard' | 'restore'): Promise<string | undefined> {
  if (p.background || p.module || p.connector || p.mirror || p.importing || p.viewAs || p.token?.kind === 'automation') return `a background run, an app, or an automation token never ${verb}s an item; a person does, or their agent in a session`;
  if (p.admin) return undefined;
  const owner = f.item.owner;
  if (owner && (owner.kind === 'user' ? owner.id === p.userId : p.teamIds.includes(owner.id))) return undefined;
  const ws = await maybe<{ owner: string | null }>(ctx.db, 'select owner_user_id as owner from workspaces where id = $1', [f.kind.workspace_id]);
  if (ws?.owner === p.userId) return undefined;
  return `only ${f.item.key}'s owner, the owner of its kind's workspace, or an org admin ${verb}s it`;
}

/** The items, records, and documents that hold it, as the caller may name them: what refuses a discard, and the links that stay. */
async function holdersOf(ctx: AppContext, p: Principal, f: Found): Promise<{ needs: string[]; mentions: string[]; cites: string[] }> {
  const reach = await reachOf(ctx, p);
  const vis = visibleWhere(reach, 3);
  const links = await ctx.db.query<{ key: string; rel: LinkRel; seen: boolean }>(
    `select i.key, l.rel, ${vis.sql} as seen from item_links l join items i on i.id = l.item_id where l.target = $1 and l.rel = any($2::text[]) order by i.key`,
    [f.item.id, [...NEEDS, ...MENTIONS], ...vis.params],
  );
  const named = (rows: typeof links): string[] => {
    const hidden = rows.filter((r) => !r.seen).length;
    return [...rows.filter((r) => r.seen).map((r) => `${r.key} (${r.rel})`), ...(hidden ? [`${hidden} item${hidden === 1 ? '' : 's'} you may not see`] : [])];
  };
  const word = `\\m${f.item.key}\\M`;
  const open = [...reach.roles.keys()];
  const records = await ctx.db.query<{ ref: string; seen: boolean }>(
    `select g.prefix || '-' || lpad(d.number::text, 4, '0') as ref, g.workspace_id = any($3::text[]) as seen from decisions d join decision_registries g on g.id = d.registry_id
      where d.org_id = $1 and concat_ws(' ', d.title, d.context, d.decision, d.consequences, d.alternatives::text, d.related::text) ~ $2 order by 1`,
    [p.orgId, word, open],
  );
  const documents = await ctx.db.query<{ name: string; seen: boolean }>(
    `select w.slug || '/' || d.slug as name, d.workspace_id = any($3::text[]) as seen from documents d join workspaces w on w.id = d.workspace_id
      where d.org_id = $1 and d.search @@ plainto_tsquery('english', $2) order by 1`,
    [p.orgId, f.item.key, open],
  );
  const cited = [...records.map((r) => ({ name: r.ref, seen: r.seen })), ...documents];
  const unseen = cited.filter((c) => !c.seen).length;
  return {
    needs: named(links.filter((l) => NEEDS.includes(l.rel))),
    mentions: named(links.filter((l) => MENTIONS.includes(l.rel))),
    cites: [...cited.filter((c) => c.seen).map((c) => c.name), ...(unseen ? [`${unseen} record${unseen === 1 ? '' : 's'} or document${unseen === 1 ? '' : 's'} you may not open`] : [])],
  };
}

async function event(ctx: AppContext, p: Principal, f: Found, data: EventData, line: string, key: string | undefined): Promise<WriteAnswer> {
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  // Nobody is told: a discarded item is in no notice, and its restore is the undo of a mistake.
  return commit({ ctx, p, key, quiet: true }, f.item.id, async () => ({ events: [{ id: f.item.id, data }], line, key: f.item.key, named: (x) => namedBy(f.kind.definition, x, members) }));
}

/** Discards a closed item nothing needs, with a note and the item that replaced it; a dry run says what it would hide and what blocks it. */
export async function discard(ctx: AppContext, p: Principal, ref: string, input: DiscardInput, key: string | undefined): Promise<WriteAnswer> {
  const again = input.dryRun ? undefined : await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref, undefined, 'discarded');
  requireNotManaged(f);
  const s = f.item;
  if (s.discarded) return { status: 'unchanged', line: `unchanged: ${s.key} is discarded already`, key: s.key };
  if (f.locked) throw forbidden(f.locked);
  const refused = await refusal(ctx, p, f, 'discard');
  if (refused) throw forbidden(refused);
  const note = input.note.trim();
  if (!note) throw badRequest(`a discard says why in its note: {"item":"${s.key}","discard":{"note":"made twice by an import","to":"KEY-9"}}`);
  if (note.length > NOTE_MAX) throw badRequest(`a discard's note is at most ${NOTE_MAX} characters`);
  if (s.class !== 'done' && s.class !== 'parked') throw new HttpError(409, `${s.key} is ${s.state}, which is open; only a closed item (done, dropped, declined, and the like) is discarded. Close it first`);
  const to = input.to ? (await findItem(ctx, p, input.to)).item : undefined;
  if (to?.id === s.id) throw badRequest(`${s.key} cannot be replaced by itself; to names the item that replaced it`);
  const h = await holdersOf(ctx, p, f);
  const blocks = [...(h.needs.length ? [`live items need it: ${h.needs.join(', ')}; unlink them, or discard them first`] : []), ...(h.cites.length ? [`cited by ${h.cites.join(', ')}; take the citation out first`] : [])];
  const stays = h.mentions.length ? `; these links to it stay and read "discarded${to ? `, see ${to.key}` : ''}": ${h.mentions.join(', ')}` : '';
  if (input.dryRun) {
    const would = `dry run: discarding ${s.key} (${s.title}) hides it from every list, search, query, count, queue, rollup, roadmap, goals page, and Room, and its key answers one line${to ? ` naming ${to.key}` : ''}${stays}`;
    return { status: 'unchanged', line: blocks.length ? `${would}. It is refused now: ${blocks.join('; ')}` : `${would}. Nothing blocks it`, key: s.key };
  }
  if (blocks.length) throw new HttpError(409, `${s.key} is not discarded: ${blocks.join('; ')}`);
  return event(ctx, p, f, { type: 'discarded', by: p.userId, note, ...(to ? { to: to.id } : {}) }, `${s.key} discarded${to ? `; see ${to.key}` : ''}${stays}`, key);
}

/** Brings a discarded item back as it was, by the people who may discard it. */
export async function restore(ctx: AppContext, p: Principal, ref: string, input: { readonly note?: string | undefined }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref, undefined, 'discarded');
  requireNotManaged(f);
  if (!f.item.discarded) return { status: 'unchanged', line: `unchanged: ${f.item.key} is not discarded`, key: f.item.key };
  if (f.locked) throw forbidden(f.locked);
  const refused = await refusal(ctx, p, f, 'restore');
  if (refused) throw forbidden(refused);
  const note = input.note?.trim();
  if (note && note.length > NOTE_MAX) throw badRequest(`a restore's note is at most ${NOTE_MAX} characters`);
  return event(ctx, p, f, { type: 'restored', by: p.userId, ...(note ? { note } : {}) }, `${f.item.key} restored; it is ${f.item.state}, as it was`, key);
}
