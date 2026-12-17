/**
 * The gate into now (VAN-3164 point 5, ORC-0072). On a roadmap kind, a
 * new item lands in `later` unless its body says the cost seen in use
 * that pulls it. A move into `now` is its owner's yes: a person who owns
 * the item makes it, and anyone else's move (an agent's always) waits as
 * a proposal on the owner's Desk, which one press accepts. `now` holds at
 * most the kind's `now_limit` initiatives for a program, and a yes
 * past it waits and says why. A move out of `now` asks nobody.
 *
 * Every write passes `judgeNow` as it appends, so no door skips the gate;
 * `throughNow` turns a move the writer may not make into its proposal.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import { findItem, type Found } from './access.ts';
import { kindById, kindNamed, kindsIn, rootOf, type KindDef } from './kinds.ts';
import { isOwner, ownerLabels } from './owner.ts';
import { horizonOf } from './rank.ts';
import { bodyOf } from './read.ts';
import { parseProposal } from './proposal.ts';
import type { EventData, ItemState, LabelValue, Owner } from './state.ts';
import { put, type PutInput, type WriteAnswer } from './write.ts';

const NOW = 'now';
const LATER = 'later';

/** Whether a kind gates its now: a roadmap kind whose horizon runs from now to later. */
export function gatesNow(def: KindDef): boolean {
  const h = horizonOf(def);
  return rootOf(def) === 'roadmap-item' && !!h?.includes(NOW) && h.includes(LATER);
}

/** The words of a body's Seen in use section, up to the next heading of its level or above; empty when it has none. */
export function seenInUse(body: string): string {
  const m = /^(#{1,6})[ \t]+seen in use[ \t]*$/im.exec(body);
  if (!m) return '';
  const rest = body.slice(m.index + m[0].length);
  const end = new RegExp(`^#{1,${m[1]!.length}}[ \\t]`, 'm').exec(rest);
  return (end ? rest.slice(0, end.index) : rest).trim();
}

/** Who says yes to a move into now: a person who owns the item, never an agent or an app. */
export const saysYes = (p: Principal, owner: Owner | null): boolean => !p.module && !isAgent(p) && isOwner(owner, p);

/** A new initiative's horizon (ORC-0072 point 4): `later` unless its body names a cost seen in use. A part carries its initiative's cost, and lands where it is put. Sets it in `labels`, and answers the words the write adds. */
export function landsIn(def: KindDef, labels: Record<string, LabelValue>, body: string | undefined, part: boolean): string {
  if (part || !gatesNow(def) || labels['horizon'] === LATER || seenInUse(body ?? '')) return '';
  labels['horizon'] = LATER;
  return '; it lands in later: it names no cost seen in use (ORC-0072), so write its Seen in use section to move it up';
}

/** An item named in a title the hub writes, by its own title (VAN-0023). */
const quoteTitle = (title: string): string => `"${title.length > 50 ? `${title.slice(0, 47).trimEnd()}...` : title}"`;

/** Why a move of the item into now waits on the program's cap, if it does: the initiatives now holds, by key and title. Parts never count. */
export async function nowFull(db: Db, def: KindDef, s: { readonly id: string; readonly key: string; readonly orgId: string; readonly kindId: string; readonly scope: string | null }): Promise<string | undefined> {
  const limit = def.nowLimit ?? 0;
  if (!limit) return undefined;
  const held = await db.query<{ key: string; title: string }>(
    `select i.key, i.title from items i where i.org_id = $1 and i.kind_id = $2 and i.id <> $3 and i.parent_id is null and i.class in ('not-started', 'in-progress')
        and i.labels ->> 'horizon' = 'now' and i.scope is not distinct from $4 order by i.rank nulls last, i.key`,
    [s.orgId, s.kindId, s.id, s.scope],
  );
  if (held.length < limit) return undefined;
  const program = s.scope ?? 'its program';
  return `${s.key} waits: now holds ${held.length} initiative${held.length === 1 ? '' : 's'} for ${program} and its cap is ${limit} (VAN-3164): ${held.map((h) => `${h.key} (${h.title})`).join(', ')}. Move one out of now, and ${s.key} may go in`;
}

/**
 * The gate, as each event of a write is appended: an event that puts an
 * item of a gated kind into now passes only as its owner's yes. An
 * initiative needs a cost seen in use and a place under the cap; a part
 * carries its initiative's cost and holds no place. An import or a mirror
 * brings what already happened, and passes.
 */
export async function judgeNow(tx: Db, p: Principal, prior: ItemState | undefined, e: { readonly id: string; readonly data: EventData }, all: readonly { readonly id: string; readonly data: EventData }[], quiet: boolean | undefined): Promise<void> {
  const d = e.data;
  if (quiet || p.mirror) return;
  const into = d.type === 'created' ? d.labels['horizon'] === NOW : d.type === 'changed' && d.labels?.['horizon'] === NOW && prior?.labels['horizon'] !== NOW;
  if (!into) return;
  const s = d.type === 'created' ? { id: e.id, key: d.key, orgId: p.orgId, kindId: d.kindId, scope: d.scope ?? null, owner: d.owner ?? null, bodyId: d.bodyId, parent: false } : { ...prior!, bodyId: (d.type === 'changed' && d.bodyId) || prior!.bodyId, parent: prior!.links.some((l) => l.rel === 'part-of') };
  const def = (await kindById(tx, s.kindId))?.definition;
  if (!def || !gatesNow(def)) return;
  if (!saysYes(p, s.owner)) throw new HttpError(409, `${s.key} goes into now only on its owner's yes (VAN-3164); ${p.module || isAgent(p) ? 'an agent proposes it: set its horizon to now with vantage_item, and the hub asks its owner' : 'set its horizon to now, and the hub asks its owner'}`);
  if (s.parent || all.some((x) => x.id === e.id && x.data.type === 'linked' && x.data.rel === 'part-of')) return;
  const text = s.bodyId ? ((await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '') : '';
  if (!seenInUse(text)) throw badRequest(`${s.key} names no cost seen in use, so it may not be in now (ORC-0072); write its Seen in use section first: time a person lost, work that waited, something that broke, or something nobody was told`);
  const full = await nowFull(tx, def, s);
  if (full) throw new HttpError(409, full);
}

/**
 * A put that moves an item into now when its writer may not say yes:
 * the rest of the change lands, and the move waits as a proposal for the
 * item's owner. A new item an agent files into now lands in next, or in
 * later with no cost seen in use, and its move waits the same way.
 */
export async function throughNow(ctx: AppContext, p: Principal, input: PutInput, key: string | undefined, run: (input: PutInput) => Promise<WriteAnswer>): Promise<WriteAnswer> {
  if (input.labels?.['horizon'] !== NOW || p.mirror || input.copied) return run(input);
  const { horizon: _, ...labels } = input.labels;
  if (input.item) {
    const f = await findItem(ctx, p, input.item);
    if (!gatesNow(f.kind.definition) || f.item.labels['horizon'] === NOW || saysYes(p, f.item.owner)) return run(input);
    const rest = { ...input, labels };
    const more = (Object.keys(rest) as (keyof PutInput)[]).some((k) => k !== 'item' && rest[k] !== undefined && !(k === 'labels' && !Object.keys(labels).length));
    const a = more ? await run(rest) : undefined;
    const ask = await askNow(ctx, p, await findItem(ctx, p, f.item.key), key);
    return { status: a?.status === 'done' ? 'done' : ask.status, key: f.item.key, line: [a?.line, ask.line].filter(Boolean).join('; ') };
  }
  if (!(p.module || isAgent(p)) || !input.kind) return run(input);
  const kind = await kindNamed(ctx.db, p.orgId, input.kind);
  if (!kind || !gatesNow(kind.definition)) return run(input);
  const made = await run({ ...input, labels: { ...labels, horizon: 'next' } });
  if (made.status !== 'done' || !(input.parent || seenInUse(input.body ?? ''))) return made;
  const ask = await askNow(ctx, p, await findItem(ctx, p, made.key), key);
  return { ...made, line: `${made.line}; ${ask.line}` };
}

/** The open proposal that already asks for the item in now, if one does. */
async function asking(ctx: AppContext, f: Found): Promise<string | undefined> {
  const open = await ctx.db.query<{ key: string; text: string }>(
    `select o.key, b.text from items o join item_kinds k on k.id = o.kind_id join item_bodies b on b.id = o.body_id
      where o.org_id = $1 and o.class = 'not-started' and k.root = 'proposal'
        and exists (select 1 from item_events e where e.item_id = o.id and e.type = 'against' and e.data -> 'items' ? $2)`,
    [f.item.orgId, f.item.id],
  );
  return open.find((o) => {
    try {
      return parseProposal(o.text).changes.some((c) => c.do === 'horizon' && c.item.trim().toUpperCase() === f.item.key && c.to === NOW);
    } catch {
      return false;
    }
  })?.key;
}

/** Files the proposal that moves the item into now, for its owner to accept on their Desk; one ask at a time. */
export async function askNow(ctx: AppContext, p: Principal, f: Found, key: string | undefined): Promise<WriteAnswer> {
  const s = f.item;
  const outcome = s.links.find((l) => l.rel === 'part-of');
  const cost = outcome ? `A part of an initiative: it carries the cost its initiative names.` : seenInUse(await bodyOf(ctx, s));
  if (!cost) throw badRequest(`${s.key} names no cost seen in use, so nobody may ask for it in now (ORC-0072); write its Seen in use section, then ask again`);
  if (!s.owner) throw badRequest(`${s.key} has no owner to say yes; give it one (owner: me) before it is asked into now`);
  const already = await asking(ctx, f);
  if (already) return { status: 'unchanged', key: s.key, line: `${s.key} already waits for its owner's yes to go into now: ${already} asks them` };
  const owner = (await ownerLabels(ctx.db, [s.owner])).get(`${s.owner.kind}:${s.owner.id}`)!;
  const full = outcome ? undefined : await nowFull(ctx.db, f.kind.definition, s);
  const reason = cost.replace(/\s+/g, ' ').slice(0, 1_000);
  const body = [
    `${s.title}: it names a cost seen in use, so it asks to be worked now.${full ? `\n\n${full}.` : ''}`,
    '```proposal',
    `reason: ${JSON.stringify(reason)}`,
    `evidence: [${JSON.stringify(s.key)}]`,
    'changes:',
    `  - { id: c1, do: horizon, item: ${s.key}, to: now }`,
    '```',
  ].join('\n');
  let last: unknown;
  for (const kind of await proposalKinds(ctx, p, f)) {
    try {
      const made = await put(ctx, p, { kind, title: `Start work on ${quoteTitle(s.title)} now`, byHub: true, owner, scope: s.scope, body }, key && `${key}:now`);
      ctx.log.info('roadmap.now-asked', { item: s.key, proposal: made.key, full: !!full });
      return { status: made.status, key: s.key, line: `${s.key} waits for its owner's yes to go into now: ${made.key} asks them in their Inbox (VAN-3164)${full ? `; ${full}` : ''}` };
    } catch (err) {
      last = err;
    }
  }
  throw last ?? badRequest(`no space keeps proposals for ${s.key}`);
}

/** Where a proposal for the item is filed: its own space's proposals list, or one made there, or the writer's own space's. */
async function proposalKinds(ctx: AppContext, p: Principal, f: Found): Promise<string[]> {
  const own = (await kindsIn(ctx.db, f.item.orgId, [f.item.workspaceId])).find((k) => rootOf(k.definition) === 'proposal');
  const spaces = await ctx.db.query<{ slug: string }>(
    `select slug from workspaces where disabled_at is null and (id = $1 or (org_id = $2 and kind = 'personal' and owner_user_id = $3)) order by (id = $1) desc`,
    [f.item.workspaceId, p.orgId, p.userId],
  );
  return [...(own ? [own.address] : []), ...spaces.map((w) => `${w.slug}/proposals`)];
}
