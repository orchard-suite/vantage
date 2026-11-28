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
 * finds what the first made and makes nothing twice. A dry run answers the
 * same counts and writes nothing.
 */
import type { Ticket, TicketPerson } from '@vantage/connectors';
import { EMPTY_COUNTS, type ImportAnswer, type ImportCounts } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { randomId } from '../crypto.ts';
import { classOf, kindByPrefix, stateOf, type KindRow } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { checkLabels, commit, saveBody } from './write.ts';
import { checkScope, defaultsFor, ownerOf } from './owner.ts';
import { connectorBySlug, keptTicket } from './tickets.ts';
import { isWorked } from './worked.ts';
import { stateById } from './store.ts';
import { NOTE_MAX, TITLE_MAX, type EventData, type LabelValue, type LinkRel, type Owner } from './state.ts';
import { addUnmapped, mappedPerson, personKey, placeTicket, type Mapping, type Unmapped } from './import-map.ts';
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
  const prefixes = [...new Set([input.kind, ...Object.values(input.mapping.kinds)].map((k) => k.toUpperCase()))];
  const writes = new Set((await accessibleWorkspaces(ctx.db, p)).filter((w) => w.role === 'author').map((w) => w.id));
  const kinds = new Map<string, KindRow | undefined>();
  for (const k of prefixes) {
    const row = await kindByPrefix(ctx.db, p.orgId, k);
    if (row && !writes.has(row.workspace_id)) throw forbidden(`an import into ${k} needs the author role in the workspace that holds the kind`);
    if (!row) addUnmapped(u, 'kinds', k);
    kinds.set(k, row);
  }
  const home = kinds.get(input.kind.toUpperCase());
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

/** The hub owner a ticket person maps to; undefined, and counted, when the mapping places them nowhere. */
async function personFor(ctx: AppContext, p: Principal, hub: Hub, m: Mapping, who: TicketPerson | undefined, u: Unmapped): Promise<(Owner & { readonly name: string }) | undefined> {
  if (!who) return undefined;
  const name = mappedPerson(m, who);
  if (name === null) return undefined;
  const found = name !== undefined ? await ownerFor(ctx, p, hub, name) : undefined;
  if (!found) addUnmapped(u, 'people', name !== undefined && name !== who.email ? `${personKey(who)} → ${name}` : personKey(who));
  return found && name !== undefined ? { ...found, name } : undefined;
}

/** How a ticket's links come into the hub: between items when both tickets come in, as a link back to the ticket when the other stays. */
export function plannedLinks(t: Ticket, known: ReadonlySet<string>): { rel: LinkRel; key: string; ticket: boolean }[] {
  const out: { rel: LinkRel; key: string; ticket: boolean }[] = [];
  for (const l of t.links) {
    const here = known.has(l.key);
    // A parent in a tracker that stays is never a Vantage parent: the item links back to it.
    if (l.type === 'subtask-of') out.push(here ? { rel: 'part-of', key: l.key, ticket: false } : { rel: 'relates', key: l.key, ticket: true });
    else if (l.type === 'depends-on') out.push({ rel: 'waits-on', key: l.key, ticket: !here });
    else if (l.type === 'duplicates') out.push({ rel: 'duplicates', key: l.key, ticket: !here });
    else if (l.type === 'relates') {
      if (!here || t.key < l.key) out.push({ rel: 'relates', key: l.key, ticket: !here });
    } else if (!here) out.push({ rel: 'relates', key: l.key, ticket: true });
  }
  return out;
}

const count = (r: Record<string, number>, k: string, n = 1): void => {
  r[k] = (r[k] ?? 0) + n;
};

/** The body an imported item keeps: the ticket's text, then where it came from. */
function bodyOf(t: Ticket, from: string): string {
  const dates = `opened ${t.created.slice(0, 10)}${t.resolved ? `, closed ${t.resolved.slice(0, 10)}` : ''}`;
  const aka = t.formerKeys?.length ? ` It was ${t.formerKeys.join(', ')} before it moved.` : '';
  return `${t.body.trim() ? `${t.body.trim()}\n\n` : ''}---\nCame from [${t.key}](${t.url}) in ${from}, ${dates}.${aka}\n`.slice(0, 200_000);
}

/** The items tickets already came from, by every key a ticket has had. */
async function existing(ctx: AppContext, hub: Hub, tickets: readonly Ticket[], also: readonly string[] = []): Promise<Map<string, { id: string; key: string }>> {
  const kindIds = [...hub.kinds.values()].flatMap((k) => (k ? [k.id] : []));
  const refs = [...new Set([...tickets.flatMap((t) => [t.key, ...(t.formerKeys ?? [])]), ...also])];
  if (!kindIds.length || !refs.length) return new Map();
  const rows = await ctx.db.query<{ id: string; key: string; ref: string }>('select id, key, ref from items where kind_id = any($1::text[]) and ref = any($2::text[])', [kindIds, refs]);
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
export async function importTickets(ctx: AppContext, p: Principal, input: TicketImport): Promise<ImportAnswer> {
  if (!input.tickets.length) throw badRequest('an import needs tickets; a reader yields them');
  const u: Unmapped = {};
  const hub = await hubFor(ctx, p, input, u);
  // A ticket left out by its state never comes in, so a link to it is a link back to the ticket.
  const leftOut = input.tickets.filter((t) => placeTicket(input.mapping, t, input.kind, {}).state === null).map((t) => t.key);
  const known = new Set(input.known ?? input.tickets.map((t) => t.key));
  for (const k of leftOut) known.delete(k);
  if (input.phase === 'links') return linkPass(ctx, p, input, hub, known, u, leftOut);
  const resolved: Unmapped = {};
  const counts = { ...EMPTY_COUNTS, left: {}, kinds: {}, states: {}, owners: {}, links: {} } as { -readonly [K in keyof ImportCounts]: ImportCounts[K] };
  const left = counts.left as Record<string, number>;
  const kinds = counts.kinds as Record<string, number>;
  const states = counts.states as Record<string, number>;
  const owners = counts.owners as Record<string, number>;
  const links = counts.links as Record<string, number>;
  const here = await existing(ctx, hub, input.tickets);
  const ready: { t: Ticket; write: () => Promise<{ id: string; key: string }> }[] = [];
  for (const t of input.tickets) {
    counts.tickets++;
    if (here.has(t.key)) {
      counts.kept++;
      continue;
    }
    const placed = placeTicket(input.mapping, t, input.kind, u, resolved);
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
    } else if (state !== undefined && isWorked(def) && classOf(def, state) === 'done') {
      addUnmapped(u, `state ${placed.kind}`, `${placed.from} → ${state} (a ${placed.kind} item is done only by its proof; map it to reported)`);
      state = undefined;
    }
    const labels: Record<string, LabelValue> = {};
    for (const [name, value] of Object.entries(placed.labels)) {
      try {
        Object.assign(labels, checkLabels(def, { [name]: value }));
      } catch {
        addUnmapped(u, `${placed.kind} label ${name}`, String(value));
      }
    }
    let scope: string | null = null;
    if (placed.scope) {
      scope = (await scopeFor(ctx, p, hub, placed.scope.id)) ?? null;
      if (!scope) addUnmapped(u, 'scopes', `${placed.scope.from} → ${placed.scope.id}`);
    }
    scope ??= hub.defaults.scope ?? null;
    const owner = (await personFor(ctx, p, hub, input.mapping, placed.owner, u)) ?? hub.defaults.owner;
    const holders: string[] = [];
    for (const h of placed.holders) {
      const o = await personFor(ctx, p, hub, input.mapping, h, u);
      if (o?.kind === 'user') holders.push(o.id);
    }
    const asker = await personFor(ctx, p, hub, input.mapping, t.reporter, u);
    const said: { by: string | null; name: string; at: string; text: string }[] = [];
    for (const c of t.comments) {
      const by = c.author && !c.author.system ? await personFor(ctx, p, hub, input.mapping, c.author, u) : undefined;
      said.push({ by: by?.kind === 'user' ? by.id : null, name: c.author?.name ?? (c.author ? personKey(c.author) : 'someone'), at: c.at, text: c.text.length > NOTE_MAX ? `${c.text.slice(0, NOTE_MAX - 80)}\n\n(cut here; the whole comment is on ${t.url})` : c.text });
    }
    const planned = plannedLinks(t, known);
    if (!hub.connector && (planned.some((l) => l.ticket) || input.mapping.connector)) addUnmapped(u, 'connector', input.mapping.connector ?? '(none named; a link back to each ticket needs one)');
    if (state === undefined) continue;
    counts.create++;
    count(kinds, placed.kind);
    count(states, `${placed.kind} ${state}`);
    count(owners, owner?.name ?? 'nobody');
    for (const l of planned) count(links, l.ticket ? `${l.rel} ticket` : l.rel);
    if (hub.connector) count(links, 'came-from ticket');
    counts.notes += said.length;
    counts.files += t.attachments.length;
    const stateId = state;
    ready.push({
      t,
      write: async () => {
        const members = await membersOf(ctx.db, p.orgId, def);
        const at = await defaultsFor(ctx.db, p.orgId, kind.workspace_id, scope);
        const id = randomId();
        const answer = await commit({ ctx, p, key: undefined, quiet: true }, undefined, async (tx) => {
          const n = await tx.query<{ number: number }>('update item_kinds set next_number = next_number + 1 where id = $1 returning next_number - 1 as number', [kind.id]);
          const number = Number(n[0]!.number);
          const itemKey = `${kind.prefix}-${number}`;
          const bodyId = def.owner ? null : await saveBody(tx, id, bodyOf(t, input.from));
          const title = (t.title.trim() || t.key).slice(0, TITLE_MAX);
          const events: { id: string; data: EventData }[] = [
            { id, data: { type: 'created', key: itemKey, number, kindId: kind.id, workspaceId: kind.workspace_id, ref: t.key, title, state: stateId, class: classOf(def, stateId)!, askerId: asker?.kind === 'user' ? asker.id : p.userId, labels, revision: null, bodyId, owner: owner ? { kind: owner.kind, id: owner.id } : at.steward, scope: at.scope, imported: { ticket: t.key, url: t.url, opened: t.created, ...(t.resolved ? { closed: t.resolved } : {}) } } },
            ...holders.map((userId) => ({ id, data: { type: 'held' as const, userId } })),
            ...said.map((s) => ({ id, data: { type: 'noted' as const, text: s.text, said: { by: s.by, name: s.name, at: s.at } } })),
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
  return { dryRun: input.dryRun, phase: 'items', counts, unmapped: u, items, linked: 0, kindStates: statesOf(hub), resolved, leftOut };
}

const statesOf = (hub: Hub): Record<string, string[]> => Object.fromEntries([...hub.kinds].flatMap(([k, row]) => (row ? [[k, row.definition.states.map((x) => x.id)]] : [])));

async function filesOn(ctx: AppContext, itemId: string): Promise<string[]> {
  return (await ctx.db.query<{ name: string }>('select name from item_files where item_id = $1 order by name', [itemId])).map((r) => r.name);
}

/** The second pass: each item's links to the items of the tickets it names, or back to the tickets that stay. */
async function linkPass(ctx: AppContext, p: Principal, input: TicketImport, hub: Hub, known: ReadonlySet<string>, u: Unmapped, leftOut: readonly string[]): Promise<ImportAnswer> {
  const wanted = input.tickets.flatMap((t) => plannedLinks(t, known).filter((l) => !l.ticket).map((l) => l.key));
  const here = await existing(ctx, hub, input.tickets, wanted);
  const links: Record<string, number> = {};
  let linked = 0;
  const kindOf = new Map([...hub.kinds.values()].flatMap((k) => (k ? [[k.id, k] as const] : [])));
  for (const t of input.tickets) {
    const mine = here.get(t.key);
    if (!mine) continue;
    const s = await stateById(ctx.db, mine.id);
    const kind = s ? kindOf.get(s.kindId) : undefined;
    if (!s || !kind) continue;
    const events: { id: string; data: EventData }[] = [];
    for (const l of plannedLinks(t, known)) {
      let rel = l.rel;
      let target: string | undefined;
      if (l.ticket) target = hub.connector ? keptTicket(hub.connector, l.key) : undefined;
      else {
        const other = here.get(l.key);
        if (!other) {
          addUnmapped(u, 'links to tickets that did not come in', `${t.key} → ${l.key}`);
          continue;
        }
        target = other.id;
        if (rel === 'part-of') {
          const parent = await stateById(ctx.db, other.id);
          const parentKind = parent ? kindOf.get(parent.kindId) : undefined;
          if (!parentKind?.definition.parts.includes(kind.prefix)) {
            addUnmapped(u, 'parts', `${parentKind?.prefix ?? 'its parent\'s kind'} takes no ${kind.prefix} parts, so ${t.key} relates to ${l.key}`);
            rel = 'relates';
          } else if (s.links.some((x) => x.rel === 'part-of')) continue;
        }
      }
      if (!target) continue;
      count(links, l.ticket ? `${rel} ticket` : rel);
      if (!s.links.some((x) => x.rel === rel && x.target === target) && !events.some((e) => e.data.type === 'linked' && e.data.rel === rel && e.data.target === target)) events.push({ id: s.id, data: { type: 'linked', rel, target } });
    }
    if (input.dryRun || !events.length) continue;
    const members = await membersOf(ctx.db, p.orgId, kind.definition);
    await commit({ ctx, p, key: undefined, quiet: true }, s.id, async () => ({ events, line: `linked ${s.key}`, key: s.key, named: (x) => namedBy(kind.definition, x, members) }));
    linked += events.length;
  }
  return { dryRun: input.dryRun, phase: 'links', counts: { ...EMPTY_COUNTS, tickets: input.tickets.length, links }, unmapped: u, items: [], linked, kindStates: statesOf(hub), resolved: {}, leftOut };
}
