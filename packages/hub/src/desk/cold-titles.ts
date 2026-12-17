/**
 * Titles, read by the cold reader as a person new to the program would
 * (VAN-0023). The daily run reads each title an agent wrote this week for
 * an open item or a record that no run has read in those words, judges it
 * on its own machine, and sends the verdict back with a title that passes.
 * A title that fails is a miss against its writer, and the hub mends it:
 * it takes the new title, and a note on the item keeps the old one. A run
 * with `all` reads every open item and every record that waits on a
 * ruling once, to rewrite a hub's backlog.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { requirePlatform } from '../roles.ts';
import { findItem } from '../tracking/access.ts';
import { recordMiss, type Writer } from '../tracking/card-misses.ts';
import { bodyOf } from '../tracking/read.ts';
import { note, put } from '../tracking/write.ts';
import { WRITTEN_TITLE_MAX } from '../tracking/state.ts';
import { updateDecision } from '../decisions/write.ts';
import { placedByRef } from '../decisions/repo.ts';
import { agentLabels } from '../auth/agents.ts';
import { writingSetting } from '../writing/settings.ts';
import { titleFaults } from '../writing/title.ts';

/** How far back a daily run looks, so a day with no run loses no title. */
const BACK_DAYS = 7;
/** The most titles one call hands over. */
export const TITLES_MAX = 60;
/** The most items one call looks at to find them. */
const CANDIDATES_MAX = 1_000;
const OPENING_MAX = 700;
const WHY_MAX = 600;

export type Titled = 'item' | 'record';

export interface DayTitle {
  readonly what: Titled;
  /** The item's key or the record's citation. */
  readonly ref: string;
  readonly title: string;
  /** The type of work and the program it belongs to: where the reader meets it. The program's own name is no inside word. */
  readonly where: string;
  /** The first lines under the title, for the reader to rewrite from. Never judged. */
  readonly opening: string;
}

const opening = (text: string | undefined): string => (text ?? '').replace(/^---[\s\S]*?\n---\n/, '').replace(/\s+/g, ' ').trim().slice(0, OPENING_MAX);

/** No run read these words; for the backlog run, none read them and passed them, so a title that failed waits until a rewrite lands. */
const unread = (all: boolean): string => `not exists (select 1 from title_reads r where r.target_id = t.id and r.title = t.title${all ? ' and r.pass' : ''})`;

/** The titles no run has read in their present words, oldest first. */
export async function dayTitles(ctx: AppContext, p: Principal, all = false): Promise<DayTitle[]> {
  requirePlatform(p);
  // An item's title counts when a person, their key, or an agent wrote its present words; a mirror's, a module's, an import's, and the hub's own are another system's.
  const candidates = await ctx.dbRead.query<{ id: string; key: string; space: string }>(
    `select t.id, t.key, s.name as space from items t join workspaces s on s.id = t.workspace_id
      where t.org_id = $1 and t.class in ('not-started', 'in-progress') and ${unread(all)} and ($2 or t.updated_at > now() - make_interval(days => $3))
      order by t.created_at limit $4`,
    [p.orgId, all, BACK_DAYS, CANDIDATES_MAX],
  );
  const items: { key: string; space: string }[] = [];
  for (const c of candidates) {
    if (items.length >= TITLES_MAX) break;
    const by = await titledBy(ctx, p.orgId, c.id);
    if (by && (by.kind === 'agent' || (all && (by.kind === 'person' || by.kind === 'token'))) && (all || by.at > Date.now() - BACK_DAYS * 86_400_000)) items.push(c);
  }
  const records = await ctx.dbRead.query<{ ref: string; title: string; space: string; context: string }>(
    `select g.prefix || '-' || lpad(t.number::text, 4, '0') as ref, t.title, s.name as space, t.context
       from decisions t join decision_registries g on g.id = t.registry_id join workspaces s on s.id = g.workspace_id
      where t.org_id = $1 and ${unread(all)} and (case when $2 then t.status = 'proposed' else t.status in ('proposed', 'accepted') and t.updated_at > now() - make_interval(days => $3) end)
      order by t.created_at limit $4`,
    [p.orgId, all, BACK_DAYS, TITLES_MAX],
  );
  const out: DayTitle[] = [];
  for (const { key, space } of items) {
    const f = await findItem(ctx, p, key).catch(() => undefined);
    if (f) out.push({ what: 'item', ref: f.item.key, title: f.item.title, where: `${f.kind.name}, in the program ${space}`, opening: opening(await bodyOf(ctx, f.item)) });
  }
  for (const r of records) out.push({ what: 'record', ref: r.ref, title: r.title, where: `a decision of the program ${r.space}`, opening: opening(r.context) });
  return out;
}

export interface TitleRead {
  readonly what: Titled;
  readonly ref: string;
  /** The title as the reader read it. */
  readonly title: string;
  readonly pass: boolean;
  readonly why: string;
  /** With a fail: a title a newcomer reads at once, to mend it with. */
  readonly rewrite?: string | undefined;
}

/** Who set an item's present title, and when: the newest event that set it. */
async function titledBy(ctx: AppContext, orgId: string, itemId: string): Promise<{ kind: string; agent: string | null; at: number } | undefined> {
  const row = (await ctx.dbRead.query<{ kind: string; agent: string | null; at: Date }>(`select actor_kind as kind, agent_id as agent, at from item_events where org_id = $1 and item_id = $2 and (type = 'created' or (type = 'changed' and data ? 'title')) order by position desc limit 1`, [orgId, itemId]))[0];
  return row && { kind: row.kind, agent: row.agent, at: row.at.getTime() };
}

/** Who wrote a title's present words: the newest event or revision that set it. */
async function writerOf(ctx: AppContext, orgId: string, what: Titled, id: string): Promise<Writer> {
  if (what === 'item') {
    const by = await titledBy(ctx, orgId, id);
    if (by?.kind !== 'agent') return { kind: 'person', name: 'a person' };
    return { kind: 'agent', name: (by.agent && (await agentLabels(ctx.db, [by.agent])).get(by.agent)) || 'an agent' };
  }
  const row = (await ctx.db.query<{ agent: string | null; surface: string }>('select agent, surface from decision_revisions where org_id = $1 and decision_id = $2 order by created_at desc limit 1', [orgId, id]))[0];
  return row && (row.agent || row.surface === 'mcp') ? { kind: 'agent', name: row.agent ?? 'an agent' } : { kind: 'person', name: 'a person' };
}

/** Why the reader keeps a title it wrote itself, as passed. */
export const MENDED_WHY = 'written by the cold reader to pass';

const keep = (ctx: AppContext, orgId: string, id: string, title: string, pass: boolean, why: string): Promise<{ id: string }[]> =>
  ctx.db.query<{ id: string }>('insert into title_reads (id, org_id, target_id, title, pass, why) values ($1, $2, $3, $4, $5, $6) on conflict (target_id, title) do update set pass = true, why = excluded.why where excluded.pass and not title_reads.pass returning id', [`tread_${randomId()}`, orgId, id, title, pass, why.slice(0, WHY_MAX)]);

/**
 * Keeps the reader's verdict on one title, once. A fail is a miss against
 * its writer; its rewrite takes the title's place when it is one a
 * newcomer can read, and the old words stay in a note and the history.
 * Answers what was done.
 */
export async function keepTitleRead(ctx: AppContext, p: Principal, read: TitleRead): Promise<{ readonly done: 'kept' | 'mended' | 'read before'; readonly refused?: string }> {
  requirePlatform(p);
  const target = read.what === 'item' ? (await findItem(ctx, p, read.ref)).item : await placedByRef(ctx.db, p.orgId, read.ref);
  if (!target) throw new HttpError(404, `no record ${read.ref}`);
  if (target.title !== read.title) throw new HttpError(409, `${read.ref}'s title changed since it was read; read it again`);
  const first = (await keep(ctx, p.orgId, target.id, read.title, read.pass, read.why)).length > 0;
  if (read.pass) return { done: first ? 'kept' : 'read before' };
  // A title is a miss once; a later read of the same words only brings a better rewrite.
  const writer = first ? await writerOf(ctx, p.orgId, read.what, target.id) : undefined;
  // Only an agent's title is judged (VAN-0023): a person's is reworded with no miss against them.
  if (writer?.kind === 'agent') await recordMiss(ctx.db, ctx.log, { orgId: p.orgId, miss: 'cold-title', writer, ...(read.what === 'item' ? { itemId: target.id } : {}) });
  const rewrite = read.rewrite?.trim();
  const done = first ? ('kept' as const) : ('read before' as const);
  if (!rewrite || rewrite === read.title) return { done };
  if (rewrite.length > WRITTEN_TITLE_MAX) return { done, refused: `the rewrite is ${rewrite.length} characters; a title is at most ${WRITTEN_TITLE_MAX}` };
  const faults = titleFaults(await writingSetting(ctx.db, p.orgId), rewrite);
  if (faults.length) return { done, refused: `the rewrite: ${faults.join('; ')}` };
  if (read.what === 'item') {
    await put(ctx, p, { item: read.ref, title: rewrite }, undefined);
    await note(ctx, p, read.ref, `A person new to the program could not read the old title, so the title was rewritten. It was: "${read.title}". ${read.why}`.slice(0, 1_000), undefined);
  } else {
    await updateDecision(ctx, p, read.ref, { title: rewrite, minor: true });
  }
  await keep(ctx, p.orgId, target.id, rewrite, true, MENDED_WHY);
  return { done: 'mended' };
}
