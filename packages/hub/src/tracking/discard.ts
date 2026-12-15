/**
 * Discard an item made by mistake (VAN-3109): it is kept whole, with its
 * history, read only, and left out of every view; a read of its key
 * answers one line. Its kind's workspace owner, its owner, or a Platform admin
 * discards it, by their own hand or their agent's in a session, never a
 * background run. Only a closed item nothing needs is discarded: a live
 * item's part-of, waits-on, toward, or proof link to it refuses it. A
 * relates, duplicates, came-from, or follows link stays and reads as discarded, and
 * a record or a document that cites its key is history: it stays as
 * written, never blocks, and reads as the pointer. Restore is the undo, by
 * the same people. Both are events (VAN-3006).
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { citesKey } from '@vantage/model';
import { maybe } from '../db/db.ts';
import { readAttachments, type Attachment } from '../documents/assets.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { findItem, reachOf, requireNotManaged, visibleWhere, type Found } from './access.ts';
import { membersOf, namedBy } from './gate.ts';
import { NOTE_MAX, type EventData, type LinkRel } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import { overrides } from '../roles.ts';

/** The links from a live item that need what they point at: the only thing that refuses a discard. */
export const NEEDS: readonly LinkRel[] = ['part-of', 'waits-on', 'toward', 'proof'];
/** The links from a live item that only mention it: they stay, and read as discarded. */
export const MENTIONS: readonly LinkRel[] = ['relates', 'duplicates', 'came-from', 'follows'];

export interface DiscardInput {
  readonly note: string;
  /** The item that replaced it, by key. */
  readonly to?: string | undefined;
  /** Say what it would hide, what blocks it, and what cites it, and change nothing. */
  readonly dryRun?: boolean | undefined;
}

/** Why a caller may not discard or restore this item, or undefined when they may. */
async function refusal(ctx: AppContext, p: Principal, f: Found, verb: 'discard' | 'restore'): Promise<string | undefined> {
  if (p.background || p.module || p.connector || p.mirror || p.importing || p.viewAs || p.token?.kind === 'automation') return `a background run, an app, or an automation token never ${verb}s an item; a person does, or their agent in a session`;
  if (overrides(p)) return undefined;
  const owner = f.item.owner;
  if (owner && (owner.kind === 'user' ? owner.id === p.userId : p.teamIds.includes(owner.id))) return undefined;
  const ws = await maybe<{ owner: string | null }>(ctx.db, 'select owner_user_id as owner from workspaces where id = $1', [f.kind.workspace_id]);
  if (ws?.owner === p.userId) return undefined;
  return `only ${f.item.key}'s owner, the owner of its kind's space, or a Platform admin ${verb}s it`;
}

/** The most documents a dry run reads for a key's citations; past it, it says how many more the search named. */
const CITE_READS = 50;

/** The links from items to it, as the caller may name them: the ones that need it, and the ones that only mention it. */
async function linksTo(ctx: AppContext, p: Principal, f: Found): Promise<{ needs: string[]; mentions: string[] }> {
  const vis = visibleWhere(await reachOf(ctx, p), 3);
  const links = await ctx.db.query<{ key: string; rel: LinkRel; seen: boolean }>(
    `select i.key, l.rel, ${vis.sql} as seen from item_links l join items i on i.id = l.item_id where l.target = $1 and l.rel = any($2::text[]) order by i.key`,
    [f.item.id, [...NEEDS, ...MENTIONS], ...vis.params],
  );
  const named = (rows: typeof links): string[] => {
    const hidden = rows.filter((r) => !r.seen).length;
    return [...rows.filter((r) => r.seen).map((r) => `${r.key} (${r.rel})`), ...(hidden ? [`${hidden} item${hidden === 1 ? '' : 's'} you may not see`] : [])];
  };
  return { needs: named(links.filter((l) => NEEDS.includes(l.rel))), mentions: named(links.filter((l) => MENTIONS.includes(l.rel))) };
}

/**
 * The records and documents that cite its key, whole (`citesKey`), as the
 * caller may name them. A citation is history and never blocks a discard:
 * the dry run names them, and each reads as the pointer after it.
 */
async function citationsOf(ctx: AppContext, p: Principal, key: string): Promise<string[]> {
  const open = [...(await reachOf(ctx, p)).roles.keys()];
  // Postgres narrows by the key's letters; the one matcher keeps only a whole key.
  const records = await ctx.db.query<{ ref: string; seen: boolean; text: string }>(
    `select g.prefix || '-' || lpad(d.number::text, 4, '0') as ref, g.workspace_id = any($3::text[]) as seen, t.text from decisions d join decision_registries g on g.id = d.registry_id,
       lateral (select concat_ws(' ', d.title, d.context, d.decision, d.design, d.consequences, d.alternatives::text, d.related::text) as text) t
      where d.org_id = $1 and strpos(t.text, $2) > 0 order by 1`,
    [p.orgId, key, open],
  );
  const docs = await ctx.db.query<{ name: string; seen: boolean; yaml: string; attachments: Attachment[] }>(
    `select w.slug || '/' || d.slug as name, d.workspace_id = any($3::text[]) as seen, v.yaml, v.attachments from documents d join workspaces w on w.id = d.workspace_id join versions v on v.id = d.head_version_id
      where d.org_id = $1 and (d.search @@ plainto_tsquery('english', $2) or strpos(v.yaml, $2) > 0) order by 1 limit ${CITE_READS + 1}`,
    [p.orgId, key, open],
  );
  const cited: { name: string; seen: boolean }[] = records.filter((r) => citesKey(r.text, key)).map((r) => ({ name: r.ref, seen: r.seen }));
  for (const d of docs.slice(0, CITE_READS)) {
    const pages = await readAttachments(ctx, p.orgId, d.attachments.filter((a) => /\.md$/i.test(a.path)));
    const words = [d.yaml, ...Object.values(pages).map((b) => new TextDecoder().decode(b))];
    if (words.some((w) => citesKey(w, key))) cited.push({ name: d.name, seen: d.seen });
  }
  const unseen = cited.filter((c) => !c.seen).length;
  return [
    ...cited.filter((c) => c.seen).map((c) => c.name),
    ...(unseen ? [`${unseen} record${unseen === 1 ? '' : 's'} or document${unseen === 1 ? '' : 's'} you may not open`] : []),
    ...(docs.length > CITE_READS ? ['and more documents the search names'] : []),
  ];
}

async function event(ctx: AppContext, p: Principal, f: Found, data: EventData, line: string, key: string | undefined): Promise<WriteAnswer> {
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  // Nobody is told: a discarded item is in no notice, and its restore is the undo of a mistake.
  return commit({ ctx, p, key, quiet: true }, f.item.id, async () => ({ events: [{ id: f.item.id, data }], line, key: f.item.key, named: (x) => namedBy(f.kind.definition, x, members) }));
}

/** Discards a closed item nothing needs, with a note and the item that replaced it; a dry run says what it would hide, what blocks it, and what cites it. */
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
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a discard's note is at most ${NOTE_MAX} characters`));
  if (s.class !== 'done' && s.class !== 'parked') throw new HttpError(409, `${s.key} is ${s.state}, which is open; only a closed item (done, dropped, declined, and the like) is discarded. Close it first`);
  const to = input.to ? (await findItem(ctx, p, input.to)).item : undefined;
  if (to?.id === s.id) throw badRequest(`${s.key} cannot be replaced by itself; to names the item that replaced it`);
  const h = await linksTo(ctx, p, f);
  const block = h.needs.length ? `live items need it: ${h.needs.join(', ')}; unlink them, or discard them first` : undefined;
  const pointer = `"${s.key} (discarded${to ? `, see ${to.key}` : ''})"`;
  const stays = h.mentions.length ? `; these links to it stay and read ${pointer}: ${h.mentions.join(', ')}` : '';
  if (input.dryRun) {
    const cites = await citationsOf(ctx, p, s.key);
    const cited = cites.length ? `; these cite it, stay as written, and read ${pointer}: ${cites.join(', ')}` : '';
    const would = `dry run: discarding ${s.key} (${s.title}) hides it from every list, search, query, count, queue, rollup, roadmap, goals page, and Room, and its key answers one line${to ? ` naming ${to.key}` : ''}${stays}${cited}`;
    return { status: 'unchanged', line: block ? `${would}. It is refused now: ${block}` : `${would}. Nothing blocks it`, key: s.key };
  }
  if (block) throw new HttpError(409, `${s.key} is not discarded: ${block}`);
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
  if (note && note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a restore's note is at most ${NOTE_MAX} characters`));
  return event(ctx, p, f, { type: 'restored', by: p.userId, ...(note ? { note } : {}) }, `${f.item.key} restored; it is ${f.item.state}, as it was`, key);
}
