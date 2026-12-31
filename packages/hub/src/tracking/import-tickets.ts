/**
 * Work comes in from another tracker once, item by item (VAN-3027). A
 * reader hands tickets in the one ticket shape; the mapping file places
 * each; this checks the places against the hub's kinds, people, and
 * scopes, and on a real run makes each ticket an item in one write: its
 * state, owner, labels, body, comments as notes, and a link back to the
 * ticket. A ticket whose state the mapping leaves out makes no item, and a
 * link to it links back to the ticket, as to any ticket that stays. Links
 * between tickets come in a second pass, once every item of
 * the import is there. The ticket's key is the item's ref, so a second run
 * finds what the first made and makes nothing twice. A link to a ticket an
 * earlier import already made an item of, in a kind this mapping imports
 * into, is a link between items too, so projects moved one call at a time
 * link to each other; a re-run turns a link back to such a ticket into the
 * link to its item. A dry run answers the same counts and writes nothing.
 */
import { mint } from './codes.ts';
import type { Ticket, TicketPerson } from '@vantage/connectors';
import { EMPTY_COUNTS, type ImportAnswer, type ImportCounts } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { randomId } from '../crypto.ts';
import type { Audience } from './audience.ts';
import { classOf, kindNamed, onPeopleWork, stateOf, takesPart, type KindRow } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { commit, saveBody } from './write.ts';
import { checkScope, defaultsFor, ownerOf } from './owner.ts';
import { connectorBySlug, keptTicket } from './tickets.ts';
import { isWorked } from './worked.ts';
import { stateById } from './store.ts';
import { COPIED_NOTE_MAX, TITLE_MAX, type EventData, type ItemState, type LabelValue, type LinkRel, type Owner } from './state.ts';
import { closedState, commentAudience, doneByWord, followed, followersOf } from './import-desk.ts';
import { inKindTerms } from './import-kinds.ts';
import { withRequired } from './labels.ts';
import { addUnmapped, keepLabels, personKey, placeTicket, type Mapping, type Section, type Unmapped } from './import-map.ts';
import { plainMapping } from './import-plain.ts';
import { trackedOf, trackerPeople } from './tracker-people.ts';
import { BLOCKING } from '@vantage/mcp';

export interface TicketImport {
  /** The kind a ticket goes to when the mapping picks no other. */
  readonly kind: string;
  /** Where the tickets came from, in a few words: YouTrack https://tracker.example.com project SHOP. */
  readonly from: string;
  readonly mapping: Mapping;
  readonly tickets: readonly Ticket[];
  /** Every ticket key this import brings, across its batches; a link to one of them is a link between items. */
  readonly known?: readonly string[] | undefined;
  readonly phase: 'items' | 'links';
  readonly dryRun: boolean;
  /** Sent with no mapping file: its states land by their words on a kind on the base for people's work, and only there (VAN-3154). */
  readonly plain?: boolean;
}

/** Each import call reads the hub once: its kinds, its connector, and who the people and scopes it names are. */
interface Hub {
  readonly kinds: Map<string, KindRow | undefined>;
  readonly connector: string | undefined;
  readonly owners: Map<string, Owner | undefined>;
  readonly scopes: Map<string, string | undefined>;
  /** The mapping's defaults, checked: the owner and the scope a ticket takes when it places neither. */
  readonly defaults: { readonly owner: (Owner & { readonly name: string }) | undefined; readonly scope: string | undefined };
}

async function hubFor(ctx: AppContext, p: Principal, input: TicketImport, u: Unmapped): Promise<Hub> {
  // A mapping names a kind as a person would: its address, its slug in the import's own space, or a code that was its prefix.
  const first = await kindNamed(ctx.db, p.orgId, input.kind);
  const space = first?.address.slice(0, first.address.indexOf('/'));
  const prefixes = [...new Set([input.kind, ...Object.values(input.mapping.kinds)])];
  const writes = new Set((await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author').map((w) => w.id));
  const kinds = new Map<string, KindRow | undefined>();
  for (const k of prefixes) {
    const row = await kindNamed(ctx.db, p.orgId, k, space);
    if (row && !writes.has(row.workspace_id)) throw forbidden(`an import into ${k} needs the author role in the space that holds the kind`);
    if (!row) addUnmapped(u, 'kinds', k);
    kinds.set(k, row);
  }
  const home = kinds.get(input.kind);
  const connector = input.mapping.connector && home ? (await connectorBySlug(ctx.db, home.workspace_id, input.mapping.connector))?.id : undefined;
  const hub: Hub = { kinds, connector, owners: new Map(), scopes: new Map(), defaults: { owner: undefined, scope: undefined } };
  const d = input.mapping.defaults;
  const owner = d.owner !== undefined ? await ownerFor(ctx, p, hub, d.owner) : undefined;
  if (d.owner !== undefined && !owner) addUnmapped(u, 'defaults', `owner → ${d.owner} (no such person or team)`);
  const scope = d.scope !== undefined ? await scopeFor(ctx, p, hub, d.scope) : undefined;
  if (d.scope !== undefined && !scope) addUnmapped(u, 'defaults', `scope → ${d.scope} (no such scope)`);
  return { ...hub, defaults: { owner: owner && d.owner !== undefined ? { ...owner, name: d.owner } : undefined, scope } };
}

async function scopeFor(ctx: AppContext, p: Principal, hub: Hub, id: string): Promise<string | undefined> {
  if (!hub.scopes.has(id)) hub.scopes.set(id, await checkScope(ctx.db, p.orgId, id).catch(() => undefined));
  return hub.scopes.get(id);
}

async function ownerFor(ctx: AppContext, p: Principal, hub: Hub, name: string): Promise<Owner | undefined> {
  if (!hub.owners.has(name)) hub.owners.set(name, await ownerOf(ctx.db, p, name).catch((err: unknown) => (err instanceof HttpError && err.status === 404 ? undefined : Promise.reject(err))));
  return hub.owners.get(name);
}


/** A ticket's link as it comes into the hub; `held` marks one to a ticket outside this import that the hub already holds as an item. */
export interface PlannedLink {
  readonly rel: LinkRel;
  readonly key: string;
  readonly ticket: boolean;
  readonly held?: true;
}

/**
 * How a ticket's links come into the hub: between items when the other
 * ticket comes in with this import or the hub already holds its item
 * (`held`), as a link back to the ticket when it stays. A `relates` pair
 * inside one import is made once, from its lower key; one to a held item
 * is made from this side, and the link pass skips it when the other side
 * already made it.
 */
export function plannedLinks(t: Ticket, known: ReadonlySet<string>, held: ReadonlySet<string> = new Set()): PlannedLink[] {
  const out: PlannedLink[] = [];
  for (const l of t.links) {
    const inside = known.has(l.key);
    const elsewhere = !inside && held.has(l.key);
    const here = inside || elsewhere;
    const mark = elsewhere ? { held: true as const } : {};
    // A parent in a tracker that stays is never a Vantage parent: the item links back to it.
    if (l.type === 'subtask-of') out.push(here ? { rel: 'part-of', key: l.key, ticket: false, ...mark } : { rel: 'relates', key: l.key, ticket: true });
    else if (l.type === 'depends-on') out.push({ rel: 'waits-on', key: l.key, ticket: !here, ...mark });
    else if (l.type === 'duplicates') out.push({ rel: 'duplicates', key: l.key, ticket: !here, ...mark });
    else if (l.type === 'relates') {
      if (!inside || t.key < l.key) out.push({ rel: 'relates', key: l.key, ticket: !here, ...mark });
    } else if (!here) out.push({ rel: 'relates', key: l.key, ticket: true });
  }
  return out;
}

/** The relations an import links a ticket by; one of them to a ticket the hub now holds as an item is stale once the item link is made. */
const TICKET_LINK_RELS: readonly LinkRel[] = ['waits-on', 'relates', 'duplicates'];

/** What the counts call a link to a ticket outside the import that resolved to the hub's item of it. */
const RESOLVED = 'resolved to items';

/** The tickets this batch links to that are not in the import but are items of the kinds the mapping imports into, by key. */
async function heldElsewhere(ctx: AppContext, hub: Hub, tickets: readonly Ticket[], known: ReadonlySet<string>): Promise<Map<string, { id: string; key: string }>> {
  const outside = [...new Set(tickets.flatMap((t) => t.links.map((l) => l.key)).filter((k) => !known.has(k)))];
  return outside.length ? existing(ctx, hub, [], outside) : new Map();
}

const count = (r: Record<string, number>, k: string, n = 1): void => {
  r[k] = (r[k] ?? 0) + n;
};

/** The longest body an imported item keeps; the text before where it came from is cut to fit. */
const BODY_MAX = 200_000;

/** The body an imported item keeps: the ticket's text, then each section the mapping fills under its heading, then where it came from. */
export function bodyOf(t: Ticket, from: string, sections: readonly Section[] = []): string {
  const dates = `opened ${t.created.slice(0, 10)}${t.resolved ? `, closed ${t.resolved.slice(0, 10)}` : ''}`;
  const aka = t.formerKeys?.length ? ` It was ${t.formerKeys.join(', ')} before it moved.` : '';
  const foot = `---\nCame from [${t.key}](${t.url}) in ${from}, ${dates}.${aka}\n`;
  const text = [t.body.trim(), ...sections.map((s) => `## ${s.heading}\n\n${s.text}`)].filter((x) => x.length).join('\n\n');
  return `${text ? `${text.slice(0, BODY_MAX - foot.length - 2)}\n\n` : ''}${foot}`.slice(0, BODY_MAX);
}

/** The items tickets already came from, by every key a ticket has had. */
async function existing(ctx: AppContext, hub: Hub, tickets: readonly Ticket[], also: readonly string[] = []): Promise<Map<string, { id: string; key: string }>> {
  const kindIds = [...hub.kinds.values()].flatMap((k) => (k ? [k.id] : []));
  const refs = [...new Set([...tickets.flatMap((t) => [t.key, ...(t.formerKeys ?? [])]), ...also])];
  if (!kindIds.length || !refs.length) return new Map();
  const rows = await ctx.db.query<{ id: string; key: string; ref: string }>('select id, key, ref from item_rows where kind_id = any($1::text[]) and ref = any($2::text[])', [kindIds, refs]);
  const byRef = new Map(rows.map((r) => [r.ref, { id: r.id, key: r.key }]));
  const out = new Map<string, { id: string; key: string }>();
  for (const t of tickets) {
    const hit = [t.key, ...(t.formerKeys ?? [])].map((k) => byRef.get(k)).find((x) => x !== undefined);
    if (hit) out.set(t.key, hit);
  }
  for (const k of also) if (byRef.has(k) && !out.has(k)) out.set(k, byRef.get(k)!);
  return out;
}

/** Runs one batch of an import: the items pass or the links pass, dry or real. */
export async function importTickets(ctx: AppContext, caller: Principal, given: TicketImport): Promise<ImportAnswer> {
  // What an import writes is the import's (VAN-3102): the history it brings already happened, and the caller only ran it.
  const p: Principal = { ...caller, importing: true };
  if (!given.tickets.length) throw badRequest('an import needs tickets; a reader yields them');
  // The kind the import names, and each its mapping names, by address from here on.
  const first = await kindNamed(ctx.db, p.orgId, given.kind);
  if (given.plain && !given.dryRun && !(first && onPeopleWork(first.definition))) throw badRequest(`a real run needs its mapping file, unless its kind is on people-work; dry-run without one to see what to map`);
  const terms = (await inKindTerms(ctx.db, p.orgId, given.mapping, first?.address.split('/')[0])).mapping;
  const input: TicketImport = { ...given, kind: first?.address ?? given.kind, mapping: plainMapping(terms, first, given.tickets) };
  const u: Unmapped = {};
  const hub = await hubFor(ctx, p, input, u);
  // A ticket left out by its state never comes in, so a link to it is a link back to the ticket.
  const leftOut = input.tickets.filter((t) => placeTicket(input.mapping, t, input.kind, {}).state === null).map((t) => t.key);
  const known = new Set(input.known ?? input.tickets.map((t) => t.key));
  for (const k of leftOut) known.delete(k);
  const held = new Set((await heldElsewhere(ctx, hub, input.tickets, known)).keys());
  if (input.phase === 'links') return linkPass(ctx, p, input, hub, known, held, u, leftOut);
  const resolved: Unmapped = {};
  // Each person a ticket names is a hub person; a dry run only counts the ones its real run would make (VAN-3090).
  const people = trackerPeople(ctx, p, input.mapping, u, { make: !input.dryRun });
  const counts = { ...EMPTY_COUNTS, left: {}, kinds: {}, states: {}, owners: {}, links: {} } as { -readonly [K in keyof ImportCounts]: ImportCounts[K] };
  const left = counts.left as Record<string, number>;
  const kinds = counts.kinds as Record<string, number>;
  const states = counts.states as Record<string, number>;
  const owners = counts.owners as Record<string, number>;
  const links = counts.links as Record<string, number>;
  const here = await existing(ctx, hub, input.tickets);
  // A ticket already here may link to a held item by a link back to its ticket: the links pass turns it, and the count says so.
  const turned = (await planLinks(ctx, hub, known, held, input.tickets.filter((t) => here.has(t.key) && t.links.some((l) => held.has(l.key))), {})).links[RESOLVED];
  if (turned) count(links, RESOLVED, turned);
  const ready: { t: Ticket; write: () => Promise<{ id: string; key: string }> }[] = [];
  for (const t of input.tickets) {
    counts.tickets++;
    if (here.has(t.key)) {
      counts.kept++;
      continue;
    }
    const placed = placeTicket(input.mapping, t, input.kind, u, resolved, (k, state) => closedState(hub.kinds.get(k)?.definition, state));
    if (placed.state === null) {
      count(left, `${placed.kind} ${placed.from}`);
      continue;
    }
    const kind = hub.kinds.get(placed.kind);
    if (!kind) {
      if (!hub.kinds.has(placed.kind)) addUnmapped(u, 'kinds', placed.kind);
      continue;
    }
    const def = kind.definition;
    let state = placed.state;
    if (state !== undefined && !stateOf(def, state)) {
      addUnmapped(u, `state ${placed.kind}`, `${placed.from} → ${state} (no such state)`);
      state = undefined;
    } else if (state !== undefined && isWorked(def) && classOf(def, state) === 'done' && !doneByWord(def, state)) {
      addUnmapped(u, `state ${placed.kind}`, `${placed.from} → ${state} (a ${placed.kind} item is done only by its proof; map it to reported)`);
      state = undefined;
    }
    const labels = withRequired(def, keepLabels(def, placed.labels, t.key, u));
    let scope: string | null = null;
    if (placed.scope) {
      scope = (await scopeFor(ctx, p, hub, placed.scope.id)) ?? null;
      if (!scope) addUnmapped(u, 'scopes', `${placed.scope.from} → ${placed.scope.id}`);
    }
    scope ??= hub.defaults.scope ?? null;
    const owner = (await people(placed.owner, t.url)) ?? hub.defaults.owner;
    const holders: string[] = [];
    for (const h of placed.holders) {
      const o = await people(h, t.url);
      if (o?.kind === 'user') holders.push(o.id);
    }
    const asker = await people(t.reporter, t.url);
    const said: { by: string | null; name: string; at: string; text: string; audience: Audience | undefined }[] = [];
    for (const c of t.comments) {
      const by = await people(c.author, t.url);
      said.push({ by: by?.kind === 'user' ? by.id : null, name: c.author?.name ?? (c.author ? personKey(c.author) : 'someone'), at: c.at, text: c.text.length > COPIED_NOTE_MAX ? `${c.text.slice(0, COPIED_NOTE_MAX - 80)}\n\n(cut here; the whole comment is on ${t.url})` : c.text, audience: commentAudience(def, t, c, u) });
    }
    const followers = new Set<string>();
    for (const f of t.followers ?? []) {
      const o = await people(f, t.url);
      if (o?.kind === 'user') followers.add(o.id);
    }
    const tracked = await trackedOf(people, t, input.from.split(' ')[0] ?? 'its tracker');
    const planned = plannedLinks(t, known, held);
    if (!hub.connector && (planned.some((l) => l.ticket) || input.mapping.connector)) addUnmapped(u, 'connector', input.mapping.connector ?? '(none named; a link back to each ticket needs one)');
    if (state === undefined) continue;
    counts.create++;
    count(kinds, placed.kind);
    count(states, `${placed.kind} ${state}`);
    count(owners, owner?.name ?? 'nobody');
    for (const l of planned) count(links, l.ticket ? `${l.rel} ticket` : l.rel);
    for (const l of planned) if (l.held) count(links, RESOLVED);
    if (hub.connector) count(links, 'came-from ticket');
    counts.notes += said.length;
    counts.public = (counts.public ?? 0) + said.filter((s) => s.audience === 'public').length;
    counts.files += t.attachments.length;
    const stateId = state;
    ready.push({
      t,
      write: async () => {
        const members = await membersOf(ctx.db, p.orgId, def);
        const at = await defaultsFor(ctx.db, p.orgId, kind.workspace_id, scope);
        // A ticket that names no owner takes its scope's steward, then whoever asked for it (VAN-0014).
        const askerId = asker?.kind === 'user' ? asker.id : at.person?.id ?? p.userId;
        const id = randomId();
        const answer = await commit({ ctx, p, key: undefined, quiet: true }, undefined, async (tx) => {
          const { series, number, key: itemKey } = await mint(tx, kind);
          const bodyId = def.owner ? null : await saveBody(tx, p.orgId, id, bodyOf(t, input.from, placed.sections));
          const title = (t.title.trim() || t.key).slice(0, TITLE_MAX);
          const events: { id: string; data: EventData }[] = [
            { id, data: { type: 'created', key: itemKey, number, series, kindId: kind.id, workspaceId: kind.workspace_id, ref: t.key, title, state: stateId, class: classOf(def, stateId)!, askerId, labels, revision: null, bodyId, owner: owner ? { kind: owner.kind, id: owner.id } : (at.steward ?? { kind: 'user', id: askerId }), scope: at.scope, imported: { ticket: t.key, url: t.url, opened: t.created, ...(t.resolved ? { closed: t.resolved } : {}), ...(t.updated ? { updated: t.updated } : {}) } } },
            ...holders.map((userId) => ({ id, data: { type: 'held' as const, userId } })),
            ...(asker?.kind === 'user' && followed(def, stateId) ? [{ id, data: { type: 'watched' as const, userId: asker.id, asked: true as const } }] : []),
            ...followersOf(def, stateId, [...followers].filter((u) => u !== askerId)).map((data) => ({ id, data })),
            ...said.map((s) => ({ id, data: { type: 'noted' as const, text: s.text, said: { by: s.by, name: s.name, at: s.at }, ...(s.audience === 'public' ? { audience: s.audience } : {}) } })),
            ...tracked.map((h) => ({ id, data: { type: 'tracked' as const, said: h.said, changes: h.changes } })),
            ...(hub.connector ? [{ id, data: { type: 'linked' as const, rel: 'came-from' as const, target: keptTicket(hub.connector, t.key) } }] : []),
          ];
          return { events, line: `created ${itemKey} from ${t.key}`, key: itemKey, named: (s) => namedBy(def, s, members) };
        });
        return { id, key: answer.key };
      },
    });
  }
  const blocked = Object.keys(u).filter(BLOCKING);
  if (!input.dryRun && blocked.length) throw new HttpError(409, `nothing was written: the mapping must place ${blocked.join(', ')} first; a dry run lists every value`, { unmapped: u });
  const items: ImportAnswer['items'][number][] = [];
  for (const [ticket, item] of here) items.push({ ticket, item: item.key, files: await filesOn(ctx, item.id) });
  if (!input.dryRun) for (const r of ready) items.push({ ticket: r.t.key, item: (await r.write()).key, files: [] });
  return { dryRun: input.dryRun, phase: 'items', kind: input.kind, counts, unmapped: u, items, linked: 0, kindStates: statesOf(hub), resolved, leftOut };
}

const statesOf = (hub: Hub): Record<string, string[]> => Object.fromEntries([...hub.kinds].flatMap(([k, row]) => (row ? [[k, row.definition.states.map((x) => x.id)]] : [])));

async function filesOn(ctx: AppContext, itemId: string): Promise<string[]> {
  return (await ctx.db.query<{ name: string }>('select name from item_files where item_id = $1 order by name', [itemId])).map((r) => r.name);
}

/** An item the link pass changes: its state as read, its kind, and the events it gets. */
interface LinkWrite {
  readonly s: ItemState;
  readonly kind: KindRow;
  readonly events: { id: string; data: EventData }[];
}

const hasLink = (w: LinkWrite, rel: LinkRel, target: string): boolean => w.s.links.some((x) => x.rel === rel && x.target === target) || w.events.some((e) => e.data.type === 'linked' && e.data.rel === rel && e.data.target === target);

/** Drops one of the item's links, once; whether it did. */
function unlink(w: LinkWrite, rel: LinkRel, target: string): boolean {
  if (!w.s.links.some((x) => x.rel === rel && x.target === target) || w.events.some((e) => e.data.type === 'unlinked' && e.data.rel === rel && e.data.target === target)) return false;
  w.events.push({ id: w.s.id, data: { type: 'unlinked', rel, target } });
  return true;
}

/**
 * The links of the tickets' items, as events per item: each to the item of
 * the ticket it names, or back to the ticket that stays. Making a link to
 * an item drops the item's link back to that ticket, and for a `relates`
 * pair to a held item, the other item's link back to this one's ticket;
 * the pair is made once.
 */
async function planLinks(ctx: AppContext, hub: Hub, known: ReadonlySet<string>, held: ReadonlySet<string>, tickets: readonly Ticket[], u: Unmapped): Promise<{ writes: Map<string, LinkWrite>; links: Record<string, number> }> {
  const wanted = tickets.flatMap((t) => plannedLinks(t, known, held).filter((l) => !l.ticket).map((l) => l.key));
  const here = await existing(ctx, hub, tickets, wanted);
  const links: Record<string, number> = {};
  const kindOf = new Map([...hub.kinds.values()].flatMap((k) => (k ? [[k.id, k] as const] : [])));
  const writes = new Map<string, LinkWrite>();
  const seen = new Set<string>();
  const load = async (id: string): Promise<LinkWrite | undefined> => {
    if (!seen.has(id)) {
      seen.add(id);
      const s = await stateById(ctx.db, id);
      const kind = s ? kindOf.get(s.kindId) : undefined;
      if (s && kind) writes.set(id, { s, kind, events: [] });
    }
    return writes.get(id);
  };
  for (const t of tickets) {
    const mine = here.get(t.key);
    const w = mine ? await load(mine.id) : undefined;
    if (!w) continue;
    for (const l of plannedLinks(t, known, held)) {
      let rel = l.rel;
      let target: string | undefined;
      let other: LinkWrite | undefined;
      let turned = false;
      if (l.ticket) target = hub.connector ? keptTicket(hub.connector, l.key) : undefined;
      else {
        const found = here.get(l.key);
        if (!found) {
          addUnmapped(u, 'links to tickets that did not come in', `${t.key} → ${l.key}`);
          continue;
        }
        target = found.id;
        other = await load(found.id);
        if (rel === 'part-of') {
          if (!other || !takesPart(other.kind, w.kind)) {
            addUnmapped(u, 'parts', `${other?.kind.address ?? 'its parent\'s kind'} takes no ${w.kind.address} parts, so ${t.key} relates to ${l.key}`);
            rel = 'relates';
          } else if (w.s.links.some((x) => x.rel === 'part-of')) target = undefined;
        }
        if (hub.connector) for (const r of TICKET_LINK_RELS) turned = unlink(w, r, keptTicket(hub.connector, l.key)) || turned;
        // A pair recorded from both ends: the other item drops its link back to this ticket, and one of the two holds the pair.
        if (l.held && rel === 'relates' && other) {
          if (hub.connector) turned = unlink(other, 'relates', keptTicket(hub.connector, t.key)) || turned;
          if (hasLink(other, 'relates', w.s.id)) target = undefined;
        }
      }
      if (target) {
        count(links, l.ticket ? `${rel} ticket` : rel);
        if (!hasLink(w, rel, target)) {
          w.events.push({ id: w.s.id, data: { type: 'linked', rel, target } });
          turned = true;
        }
      }
      if (l.held && turned) count(links, RESOLVED);
    }
  }
  return { writes, links };
}

/** The second pass: each item's links to the items of the tickets it names, or back to the tickets that stay. */
async function linkPass(ctx: AppContext, p: Principal, input: TicketImport, hub: Hub, known: ReadonlySet<string>, held: ReadonlySet<string>, u: Unmapped, leftOut: readonly string[]): Promise<ImportAnswer> {
  const { writes, links } = await planLinks(ctx, hub, known, held, input.tickets, u);
  let linked = 0;
  for (const w of writes.values()) {
    if (input.dryRun || !w.events.length) continue;
    const members = await membersOf(ctx.db, p.orgId, w.kind.definition);
    await commit({ ctx, p, key: undefined, quiet: true }, w.s.id, async () => ({ events: w.events, line: `linked ${w.s.key}`, key: w.s.key, named: (x) => namedBy(w.kind.definition, x, members) }));
    linked += w.events.filter((e) => e.data.type === 'linked').length;
  }
  return { dryRun: input.dryRun, phase: 'links', kind: input.kind, counts: { ...EMPTY_COUNTS, tickets: input.tickets.length, links }, unmapped: u, items: [], linked, kindStates: statesOf(hub), resolved: {}, leftOut };
}
