/**
 * A tracker mirror writes its workspace (VAN-3076). A batch's tickets come
 * from the workspace's own mirror connector; each is placed by the
 * import's mapping file (`tracking/import-map.ts`) and written as the
 * connector's app, the one writer a live mirror's lock lets through
 * (`tracking/write.ts`). A ticket the workspace has no item of yet becomes
 * one, numbered as in the tracker when its key carries the kind's prefix;
 * one it has gets a `mirrored` event with what changed, its new comments
 * as notes, its new history entries as `tracked` events, and its new
 * attachments as files, each once, by its id in the tracker. Every person a
 * ticket names is a hub person, pending until they sign in (VAN-3090). Its
 * links and its parent are `mirror-links.ts`. What a service desk's ticket
 * says besides is `mirror-desk.ts`, and a customer's contact details on one
 * `mirror-contacts.ts`. A ticket deleted
 * in the tracker is never read again and stays as it was.
 */
import { parseDocument } from 'yaml';
import { mint } from '../tracking/codes.ts';
import { once } from '../load/loader.ts';
import { mappedFields, masksIn, mediaType, type Ticket } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { classOf, kindById, kindNamed, startState, stateOf, type KindRow } from '../tracking/kinds.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { commit, saveBody } from '../tracking/write.ts';
import { defaultsFor, ownerOf } from '../tracking/owner.ts';
import { trackedOf, trackerPeople, type Tracked, type TrackerPeople } from '../tracking/tracker-people.ts';
import { isWorked } from '../tracking/worked.ts';
import { isWiki, trackerName } from '../tracking/mirrored.ts';
import { bodyOf } from '../tracking/import-tickets.ts';
import { inKindTerms } from '../tracking/import-kinds.ts';
import { addUnmapped, keepLabels, parseMapping, personKey, placeTicket, type Mapping, type Unmapped } from '../tracking/import-map.ts';
import { COPIED_NOTE_MAX, TITLE_MAX, type EventData, type ItemState, type LabelValue, type Owner } from '../tracking/state.ts';
import { connectorFileKey } from '../api/push.ts';
import type { SourceRow } from './repo.ts';
import { declareMissingLabels, STANDARD_LABELS, staleLeftOut, withStandardLabels } from './mirror-kind.ts';
import type { MirrorSetup } from './mirror-setup.ts';
import { keepLinks, reconcileLinks, settleParents } from './mirror-links.ts';
import { missedChanges, readHeard } from './mirror-heard.ts';
import { maskMirror } from './mirror-mask.ts';
import { contactFields, contactMapping, seenContacts, splitContacts } from './mirror-contacts.ts';
import { askerOf, deskLabels, type MirrorDesk } from './mirror-desk.ts';
import { closedState, commentAudience, followed, followersOf } from '../tracking/import-desk.ts';
import { holdsContacts, keepContacts, type Contacts } from '../tracking/contacts.ts';
import { AUDIENCE_NOW, EDITED } from '../tracking/note-sql.ts';
import type { Audience, NoteFile } from '../tracking/audience.ts';
import { embeddedIn } from '../tracking/file-names.ts';
import { workspaceById } from '../workspace-by-id.ts';

export interface MirrorRow {
  readonly workspace_id: string;
  readonly org_id: string;
  readonly source_id: string | null;
  readonly tracker: 'jira' | 'youtrack' | 'confluence';
  readonly site: string;
  readonly project: string;
  /** The type its items take; a Confluence mirror whose mapping makes no item has none. */
  readonly kind_id: string | null;
  readonly mapping: string;
  readonly live: boolean;
  readonly started_by: string | null;
  readonly started_at: Date;
  readonly cut_by: string | null;
  readonly cut_at: Date | null;
  readonly unmapped: Unmapped;
  /** A copy (VAN-3078): what follows once every ticket is read and every file sent: cut over or cut over and archived; null for a mirror that stays live. */
  readonly once: 'cut' | 'archive' | null;
  /** A copy whose push failed for good: its connector reads every ticket again until a run that did finishes it (VAN-3078). */
  readonly read_all: boolean;
  /** What the mirror kept of its tracker's setup (VAN-3052): when it read it, and what did not come across. */
  readonly setup: MirrorSetup;
  /** When its connector was last served the net: a read of every ticket changed since the net before (mirror-heard.ts). */
  readonly net_at: Date | null;
  /** The version of the secret guard's rules its stored text last passed (VANW-909). */
  readonly masked_rules: number;
  /** The labels its items are known to carry: each read across every ticket, by a full read or a fill that reached the last (mirror-fill.ts). */
  readonly carried: string[];
  /** The tracker's own fields its mapping was written knowing the hub carries as standard labels (mirror-kind.ts). */
  readonly standard: string[];
  /** Of the things its team uses in the tracker, how many come across, and how many there are (move-report.ts); null until a report is kept. */
  readonly uses_across: number | null;
  readonly uses_total: number | null;
  /** When its things began to move into its team's space, and who asked (VAN-3209); null for a mirror that stays. */
  readonly folding_at: Date | null;
  readonly folding_by: string | null;
  /** Its things are moving: its connector writes nothing more. */
  readonly fold_moving: boolean;
  /** What stopped the move, for its owner to settle. */
  readonly fold_error: string | null;
}

export const mirrorOfWorkspace = (db: Db, workspaceId: string): Promise<MirrorRow | undefined> => once(`mirror\n${workspaceId}`, ['workspace_mirrors'], () => maybe<MirrorRow>(db, 'select * from workspace_mirrors where workspace_id = $1', [workspaceId]));

/** What one batch did to the mirror's workspace. */
export interface MirrorResult {
  readonly created: number;
  readonly changed: number;
  readonly unchanged: number;
  readonly left: number;
  readonly notes: number;
  readonly files: number;
  readonly linked: number;
  readonly unmapped: Unmapped;
  /** The tickets it wrote as changed that no tracker event named (mirror-heard.ts). */
  readonly missed: readonly string[];
  readonly warnings: readonly string[];
}

/** The tracker's own words for where the mirror reads, as an item's body says it came from. */
export const mirrorFrom = (m: Pick<MirrorRow, 'tracker' | 'site' | 'project'>): string => `${trackerName(m.tracker)} ${m.site} ${isWiki(m.tracker) ? 'space' : 'project'} ${m.project}`;

/** The connector's app, writing its own workspace: the one writer a live mirror takes. */
export function writerOf(source: Pick<SourceRow, 'id' | 'org_id'>, m: MirrorRow): Principal {
  return { userId: m.started_by ?? `connector:${source.id}`, orgId: source.org_id, subject: `connector:${source.id}`, teamIds: [], surface: 'worker', via: 'none', mirror: { sourceId: source.id, workspaceId: m.workspace_id } };
}

/** A service desk whose setup no run has read yet. */
const NEW_DESK: MirrorDesk = { names: {}, tickets: {}, requests: {} };

interface Run {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly m: MirrorRow;
  readonly mapping: Mapping;
  readonly home: KindRow;
  readonly kinds: Map<string, KindRow | undefined>;
  readonly people: TrackerPeople;
  /** The mapping's default owner, once read. */
  readonly defaults: Map<string, Owner | undefined>;
  readonly u: Unmapped;
  readonly source: SourceRow;
  /** A template page's maker owns its item when its owner field places no one, as a page has no assignee (VAN-3202). */
  readonly askerOwns: boolean;
  /** What it keeps of its service desk; absent for a project that is none. */
  readonly desk: MirrorDesk | undefined;
  /** Whether its space may hold a customer's contact details. */
  readonly holds: boolean;
}

async function kindFor(r: Run, prefix: string): Promise<KindRow | undefined> {
  if (!r.kinds.has(prefix)) {
    const k = await kindNamed(r.ctx.db, r.m.org_id, prefix, r.home.address.split('/')[0]);
    // A mirror writes only its own workspace: a kind elsewhere is a value the mapping must place again.
    r.kinds.set(prefix, k && k.workspace_id === r.m.workspace_id ? k : undefined);
    if (!r.kinds.get(prefix)) addUnmapped(r.u, 'kinds', `${prefix} (not a kind of this space)`);
  }
  return r.kinds.get(prefix);
}

/** The owner the mapping gives a ticket that names none: a person or a team the hub has, by its email or team:<slug>. */
async function defaultOwner(r: Run): Promise<Owner | undefined> {
  const name = r.mapping.defaults.owner;
  if (name === undefined) return undefined;
  if (!r.defaults.has(name)) {
    r.defaults.set(name, await ownerOf(r.ctx.db, r.p, name).catch((err: unknown) => (err instanceof HttpError && err.status === 404 ? undefined : Promise.reject(err))));
    if (!r.defaults.get(name)) addUnmapped(r.u, 'defaults', `owner → ${name} (no such person or team)`);
  }
  return r.defaults.get(name);
}

const ownerKey = (o: Owner): Owner => ({ kind: o.kind, id: o.id });

/** What a ticket says the item is, checked against its kind; undefined when the mapping leaves the ticket out. */
interface Wanted {
  readonly kind: KindRow;
  readonly title: string;
  readonly state: string | undefined;
  readonly labels: Record<string, LabelValue>;
  readonly owner: Owner | null;
  readonly holders: readonly string[];
  /** Who asked: the ticket's reporter, as a hub person. */
  readonly asker: string | null;
  readonly body: string;
  readonly comments: readonly { readonly ref: string; readonly by: string | null; readonly name: string; readonly at: string; /** The tracker says its words changed since it was written. */ readonly edited: boolean; readonly text: string; readonly audience?: Audience | undefined }[];
  /** Who follows the ticket beside its asker, as hub people. */
  readonly followers: readonly string[];
  readonly history: readonly Tracked[];
  /** Its contact details, where its space may hold them. */
  readonly contacts: Contacts | undefined;
}

async function wanted(r: Run, given: Ticket): Promise<Wanted | undefined> {
  const { ticket: t, contacts } = splitContacts(r.mapping, r.desk?.names ?? {}, given, r.desk !== undefined);
  const placed = placeTicket(r.mapping, t, r.home.address, r.u, {}, (k, state) => closedState(r.kinds.get(k)?.definition, state));
  if (placed.state === null) return undefined;
  const kind = await kindFor(r, placed.kind);
  if (!kind) return undefined;
  const def = kind.definition;
  let state = placed.state;
  if (state !== undefined && !stateOf(def, state)) {
    addUnmapped(r.u, `state ${kind.address}`, `${placed.from} → ${state} (no such state)`);
    state = undefined;
  } else if (state !== undefined && isWorked(def) && classOf(def, state) === 'done') {
    addUnmapped(r.u, `state ${kind.address}`, `${placed.from} → ${state} (a ${kind.address} item is done only by its proof)`);
    state = undefined;
  }
  // A value that does not fit its label is cut or left out, never the ticket: the item lands, and the run says what it lost.
  const labels = keepLabels(def, r.desk && def.types ? { ...Object.fromEntries(Object.entries(placed.labels).filter(([name]) => name !== 'type')), ...deskLabels(def, r.mapping, r.desk, t) } : placed.labels, t.key, r.u);
  const placedOwner = await r.people(placed.owner, t.url);
  const reporter = await r.people(askerOf(r.mapping, given), t.url);
  const asker = reporter?.kind === 'user' && r.askerOwns ? ownerKey(reporter) : undefined;
  const owner = (placedOwner ? ownerKey(placedOwner) : undefined) ?? (await defaultOwner(r)) ?? asker ?? null;
  const holders: string[] = [];
  for (const h of placed.holders) {
    const o = await r.people(h, t.url);
    if (o?.kind === 'user') holders.push(o.id);
  }
  const userOf = async (who: Ticket['reporter']): Promise<string | null> => {
    const o = await r.people(who, t.url);
    return o?.kind === 'user' ? o.id : null;
  };
  const nameOf = (who: Ticket['reporter']): string => who?.name ?? (who ? personKey(who) : 'someone');
  const comments = [];
  for (const c of t.comments) {
    const text = c.text.length > COPIED_NOTE_MAX ? `${c.text.slice(0, COPIED_NOTE_MAX - 80)}\n\n(cut here; the whole comment is on ${t.url})` : c.text;
    comments.push({ ref: c.id, by: await userOf(c.author), name: nameOf(c.author), at: c.at, edited: c.edited !== undefined, text, audience: commentAudience(def, t, c, r.u) });
  }
  const followers: string[] = [];
  for (const f of t.followers ?? []) {
    const id = await userOf(f);
    if (id && id !== (reporter?.kind === 'user' ? reporter.id : null) && !followers.includes(id)) followers.push(id);
  }
  const history = await trackedOf(r.people, t, trackerName(r.m.tracker));
  return { kind, title: (t.title.trim() || t.key).slice(0, TITLE_MAX), state, labels, owner, holders, asker: reporter?.kind === 'user' ? reporter.id : null, body: bodyOf(t, mirrorFrom(r.m), placed.sections), comments, followers, history, contacts: r.holds ? contacts : undefined };
}

const sameLabels = (a: Readonly<Record<string, LabelValue>>, b: Readonly<Record<string, LabelValue>>): boolean => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const sameOwner = (a: Owner | null, b: Owner | null): boolean => a?.kind === b?.kind && a?.id === b?.id;

/** Stores the bytes of each attachment the item does not have yet and the connector already sent; answers the events that name them, and the attachments that have not arrived. */
async function filesFor(r: Run, t: Ticket, itemId: string): Promise<{ events: EventData[]; rows: { id: string; name: string; type: string; size: number; key: string; ref: string }[]; missing: Ticket['attachments'] }> {
  const held = new Set((await r.ctx.db.query<{ ref: string }>('select ref from item_files where item_id = $1 and ref is not null', [itemId])).map((x) => x.ref));
  const events: EventData[] = [];
  const rows = [];
  const missing: Ticket['attachments'][number][] = [];
  for (const a of t.attachments) {
    if (held.has(a.id)) continue;
    if (!a.sha256) {
      missing.push(a);
      continue;
    }
    // The item names the file where the connector dropped it: content addressed and never rewritten, so it is stored once.
    const key = connectorFileKey(r.m.org_id, r.source.id, a.sha256);
    const size = await r.ctx.blob.size(key);
    if (size === undefined) {
      missing.push(a);
      continue;
    }
    const id = randomId();
    const name = a.name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || a.id;
    const type = mediaType(a.contentType);
    rows.push({ id, name, type, size, key, ref: a.id });
    events.push({ type: 'attached', fileId: id, name, size, contentType: type });
  }
  return { events, rows, missing };
}

/** An item's body says which of its ticket's attachments have not arrived, so a ticket whose content is only a file never reads as empty (VANW-909). */
export function withMissing(body: string, missing: readonly { readonly name: string }[], url: string): string {
  if (!missing.length) return body;
  return `${body.trimEnd()}\n\n## Attachments not here yet\n\n${missing.map((a) => `- ${a.name.replace(/[\r\n]+/g, ' ')}: on [the ticket](${url}), not yet carried to the hub`).join('\n')}\n`;
}

/** The notes the hub keeps for the team that the tracker's asker reads too, by their events: ones an earlier run wrote before it knew who reads them. */
async function openedNotes(db: Db, itemId: string, comments: Wanted['comments']): Promise<number[]> {
  const open = comments.filter((c) => c.audience === 'public').map((c) => c.ref);
  if (!open.length) return [];
  const rows = await db.query<{ position: string }>(`select e.position from item_events e where e.item_id = $1 and e.type = 'noted' and e.data -> 'said' ->> 'ref' = any($2::text[]) and coalesce(${AUDIENCE_NOW('e')}, e.data ->> 'audience', 'team') <> 'public'`, [itemId, open]);
  return rows.map((x) => Number(x.position));
}

/** The notes whose comments the tracker says were reworded, each with what the hub holds of it, where the two differ. */
async function rewordedNotes(db: Db, itemId: string, comments: Wanted['comments']): Promise<{ readonly note: number; readonly was: string; readonly text: string }[]> {
  const edited = new Map(comments.filter((c) => c.edited).map((c) => [c.ref, c.text]));
  if (!edited.size) return [];
  const rows = await db.query<{ position: string; ref: string; was: string }>(`select e.position, e.data -> 'said' ->> 'ref' as ref, coalesce(${EDITED('e')}, e.data ->> 'text') as was from item_events e where e.item_id = $1 and e.type = 'noted' and e.data -> 'said' ->> 'ref' = any($2::text[])`, [itemId, [...edited.keys()]]);
  return rows.flatMap((x) => (edited.get(x.ref) !== x.was ? [{ note: Number(x.position), was: x.was, text: edited.get(x.ref)! }] : []));
}

/** Writes one ticket: a new item, or the changes to the one it has. */
async function writeTicket(r: Run, t: Ticket, w: Wanted, itemId: string | undefined, out: { created: number; changed: number; unchanged: number; notes: number; files: number }): Promise<void> {
  const def = w.kind.definition;
  const members = await membersOf(r.ctx.db, r.m.org_id, def);
  const named = (s: ItemState): ReturnType<typeof namedBy> => namedBy(def, s, members);
  const id = itemId ?? randomId();
  const files = await filesFor(r, t, id);
  const body = withMissing(w.body, files.missing, t.url);
  // A ticket whose text the guard masked flags its item once (VANW-909).
  const masked = masksIn(t);
  const flag = masked > 0 && !(itemId && (await r.ctx.db.query('select 1 from item_events where item_id = $1 and type = $2 limit 1', [id, 'masked'])).length);
  const said = itemId ? new Set((await r.ctx.db.query<{ ref: string | null }>("select data -> 'said' ->> 'ref' as ref from item_events where item_id = $1 and type in ('noted', 'tracked')", [id])).map((x) => x.ref)) : new Set<string | null>();
  const notes = w.comments.filter((c) => !said.has(c.ref));
  const opened = itemId ? await openedNotes(r.ctx.db, itemId, w.comments) : [];
  const reworded = itemId ? await rewordedNotes(r.ctx.db, itemId, w.comments) : [];
  // A note names the files it draws, so whoever reads it reads them.
  const held = [...(itemId ? await r.ctx.db.query<NoteFile>('select id, name from item_files where item_id = $1 order by created_at', [itemId]) : []), ...files.rows];
  const drawn = (text: string): { files?: NoteFile[] } => {
    const named = embeddedIn(text, held).map(({ id: file, name }) => ({ id: file, name }));
    return named.length ? { files: named } : {};
  };
  const tracked = w.history.filter((h) => !said.has(h.said.ref));
  const watches = (userId: string): { id: string; data: EventData } => ({ id, data: { type: 'watched', userId, asked: true } });
  await commit({ ctx: r.ctx, p: r.p, key: undefined, quiet: true }, itemId, async (tx, before) => {
    for (const f of files.rows) await tx.query('insert into item_files (id, item_id, name, content_type, size, blob_key, ref) values ($1, $2, $3, $4, $5, $6, $7)', [f.id, id, f.name, f.type, f.size, f.key, f.ref]);
    const after: { id: string; data: EventData }[] = [
      ...notes.map((s) => ({ id, data: { type: 'noted' as const, text: s.text, ...drawn(s.text), ...(s.audience ? { audience: s.audience } : {}), said: { by: s.by, name: s.name, at: s.at, ref: s.ref } } })),
      ...reworded.map(({ note, was, text }) => ({ id, data: { type: 'note-edited' as const, note, text, was, ...drawn(text) } })),
      ...opened.map((note) => ({ id, data: { type: 'note-audience' as const, note, audience: 'public' as const } })),
      ...tracked.map((h) => ({ id, data: { type: 'tracked' as const, said: h.said, changes: h.changes } })),
      ...files.events.map((data) => ({ id, data })),
      ...followersOf(def, w.state ?? before?.state ?? startState(def).id, w.followers, before).map((data) => ({ id, data })),
      ...(flag ? [{ id, data: { type: 'masked' as const, count: masked } }] : []),
    ];
    const told = w.contacts ? await keepContacts(tx, id, w.contacts) : [];
    if (!before) {
      const state = w.state ?? startState(def).id;
      // The item takes the ticket's own number when its key carries the series' code and the number is free (VAN-3052).
      const { series, number, key } = await mint(tx, w.kind, t.key);
      const at = await defaultsFor(tx, r.m.org_id, r.m.workspace_id, null, w.asker);
      const bodyId = def.owner ? null : await saveBody(tx, r.m.org_id, id, body);
      const created: EventData = { type: 'created', key, number, series, kindId: w.kind.id, workspaceId: r.m.workspace_id, ref: t.key, title: w.title, state, class: classOf(def, state)!, askerId: w.asker, labels: w.labels, revision: null, bodyId, owner: w.owner ?? at.owner, scope: at.scope, imported: { ticket: t.key, url: t.url, opened: t.created, tracker: r.m.tracker, ...(t.resolved ? { closed: t.resolved } : {}), ...(t.updated ? { updated: t.updated } : {}) } };
      out.created++;
      return { events: [{ id, data: created }, ...w.holders.map((userId) => ({ id, data: { type: 'held' as const, userId } })), ...(w.asker && followed(def, state) ? [watches(w.asker)] : []), ...after], line: `mirrored ${key} from ${t.key}`, key, named };
    }
    const follows = w.asker && !before.watchers.includes(w.asker) && w.asker !== before.askerId && followed(def, w.state ?? before.state) ? [watches(w.asker)] : [];
    const had = before.bodyId ? (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [before.bodyId]))?.text : undefined;
    const change = {
      ...(w.title !== before.title ? { title: w.title } : {}),
      ...(w.state !== undefined && w.state !== before.state ? { state: w.state, class: classOf(def, w.state)! } : {}),
      ...(!sameLabels(w.labels, before.labels) ? { labels: w.labels } : {}),
      // An item keeps the owner its tracker last named until the tracker names another: no fallback ever takes it (VAN-3090).
      ...(w.owner && !sameOwner(w.owner, before.owner) ? { owner: w.owner } : {}),
      ...(w.asker && w.asker !== before.askerId ? { askerId: w.asker } : {}),
      ...(!def.owner && had !== body ? { bodyId: await saveBody(tx, r.m.org_id, id, body) } : {}),
      ...(told.length ? { contacts: told } : {}),
    };
    // The tracker's own last change is kept whenever it moved, so the item's activity is the tracker's and never this read's (VAN-3076).
    const trackerTime = t.updated && (!before.trackedAt || Date.parse(t.updated) !== Date.parse(before.trackedAt)) ? { tracked: t.updated } : {};
    const events = [...(Object.keys(change).length || 'tracked' in trackerTime ? [{ id, data: { type: 'mirrored' as const, at: t.updated ?? new Date().toISOString(), ...trackerTime, ...change } }] : []), ...follows, ...after];
    // Learning only when the tracker last changed it is no change to the item.
    if (Object.keys(change).length || after.length) out.changed++;
    else out.unchanged++;
    return { events, line: `mirrored ${before.key} from ${t.key}`, key: before.key, named };
  });
  out.notes += notes.length;
  out.files += files.rows.length;
}

/** What a mirror keeps of what its mapping could not place: every value met since the mapping changed, each with its newest count. */
export function keptUnmapped(before: Unmapped, run: Unmapped): Unmapped {
  const out: Unmapped = Object.fromEntries(Object.entries(before ?? {}).map(([k, v]) => [k, { ...v }]));
  for (const [what, values] of Object.entries(run)) out[what] = { ...(out[what] ?? {}), ...values };
  return out;
}

/** The live mirror a source writes, if it is one; none once its things began to move into its team's space (mirror-fold.ts). */
export const liveMirrorBySource = (db: Db, sourceId: string): Promise<MirrorRow | undefined> => maybe<MirrorRow>(db, 'select * from workspace_mirrors where source_id = $1 and live and not fold_moving', [sourceId]);

/** The mapping a mirror writes its tickets by: its own, and for a mirror of tickets the standard labels it leaves out, with every contact field taken from its labels. */
export function mirrorMapping(m: Pick<MirrorRow, 'tracker' | 'mapping' | 'standard' | 'setup'>, desk = m.setup?.desk): Mapping {
  if (isWiki(m.tracker)) return parseMapping(m.mapping);
  return contactMapping(withStandardLabels(parseMapping(m.mapping), m.standard), desk && { names: desk.names, fields: m.setup?.contacts?.fields ?? [] });
}

/**
 * Brings a mirror's mapping up to the standard labels the hub carries,
 * once each: a ~ on one, written before the mapping knew of it, is taken out
 * of the mapping's text, so the mapping says what the mirror does, and the
 * mirror then knows every standard field. Answers the fields it took out.
 */
export async function settleStandard(ctx: AppContext, source: Pick<SourceRow, 'id'>): Promise<string[]> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  const all = Object.keys(STANDARD_LABELS);
  if (!m || isWiki(m.tracker) || all.every((f) => m.standard.includes(f))) return [];
  const stale = staleLeftOut(parseMapping(m.mapping), m.standard);
  let text = m.mapping;
  if (stale.length) {
    const doc = parseDocument(m.mapping);
    for (const field of stale) doc.deleteIn(['labels', field]);
    text = String(doc);
  }
  await ctx.db.query('update workspace_mirrors set mapping = $2, standard = $3 where workspace_id = $1 and mapping = $4', [m.workspace_id, text, all, m.mapping]);
  ctx.log.info('mirror.standard.settled', { workspaceId: m.workspace_id, sourceId: source.id, cleared: stale, standard: all });
  return stale;
}

/** Every tracker field the source's live mirror's mapping names, custom fields among them, for its connector to read; none when it writes no live mirror. */
export async function mirrorFields(db: Db, sourceId: string): Promise<string[]> {
  const m = await liveMirrorBySource(db, sourceId);
  if (!m || isWiki(m.tracker)) return [];
  const mapping = mirrorMapping(m);
  // A space that may hold no contact detail reads none: they stay in the tracker.
  return mappedFields(holdsContacts((await workspaceById(db, m.workspace_id))?.level) ? mapping : { ...mapping, contacts: {} });
}

/**
 * Brings a mirror's kinds and items up to what the hub carries now,
 * for a run that brought no ticket: a label new to the mirror reaches its
 * kinds, its kinds take each other's items as parts, and an item whose
 * tracker's parent it is not yet part of becomes its part, however quiet the
 * project. Answers what it declared and how many items gained their parent.
 */
export async function keepMirror(ctx: AppContext, source: SourceRow): Promise<{ readonly declared: readonly string[]; readonly linked: number }> {
  const m = await liveMirrorBySource(ctx.db, source.id);
  const home = m && !isWiki(m.tracker) && m.kind_id ? await kindById(ctx.db, m.kind_id) : undefined;
  if (!m || !home) return { declared: [], linked: 0 };
  const p = writerOf(source, m);
  const { mapping } = await inKindTerms(ctx.db, m.org_id, mirrorMapping(m), home.address.split('/')[0]);
  const declared = await declareMissingLabels(ctx, p, m.workspace_id, home, mapping, []);
  return { declared, linked: await settleParents({ ctx, p, m }) };
}

/**
 * Writes one batch of a mirror's tickets into its workspace (VAN-3076), read by a run that began at `observed`:
 * each ticket a tracker event named is read, and each change no event named is reported as missed.
 * A Confluence mirror's template pages come as tickets too, each placed by its rule's own mapping (VAN-3202).
 */
export async function mirrorTickets(ctx: AppContext, source: SourceRow, tickets: readonly Ticket[], observed = new Date().toISOString(), rule?: Mapping): Promise<MirrorResult> {
  const empty = { created: 0, changed: 0, unchanged: 0, left: 0, notes: 0, files: 0, linked: 0, unmapped: {}, missed: [] };
  const m = await liveMirrorBySource(ctx.db, source.id);
  if (!m) return { ...empty, warnings: [`${source.slug} sent ${tickets.length} tickets, but it writes no live mirror; they were not written`] };
  const found = m.kind_id ? await kindById(ctx.db, m.kind_id) : undefined;
  if (!found || !m.kind_id) return { ...empty, warnings: [`the mirror's kind is gone; ${tickets.length} tickets were not written`] };
  const p = writerOf(source, m);
  const desk = rule ? undefined : (m.setup?.desk ?? (tickets.some((t) => t.desk) ? NEW_DESK : undefined));
  const { mapping: known } = await inKindTerms(ctx.db, m.org_id, rule ?? mirrorMapping(m, desk), found.address.split('/')[0]);
  const seen = desk ? seenContacts(known, tickets) : [];
  const mapping = seen.length ? contactMapping(known, { names: desk!.names, fields: seen }) : known;
  if (seen.length) await ctx.db.query("update workspace_mirrors set setup = jsonb_set(setup, '{contacts}', coalesce(setup -> 'contacts', '{}'::jsonb) || jsonb_build_object('fields', $2::jsonb)) where workspace_id = $1", [m.workspace_id, JSON.stringify([...new Set([...(m.setup?.contacts?.fields ?? []), ...seen])])]);
  const warnings: string[] = [];
  // A label the kinds lack is declared before any ticket is written with it: a custom field's by the first value Jira sends for it.
  const declared = await declareMissingLabels(ctx, p, m.workspace_id, found, mapping, tickets, !isWiki(m.tracker)).catch((err: unknown) => (warnings.push(`labels not declared: ${(err as Error).message}`), []));
  if (declared.length) ctx.log.info('mirror.labels.declared', { workspaceId: m.workspace_id, declared });
  const home = declared.length ? ((await kindById(ctx.db, m.kind_id)) ?? found) : found;
  const u: Unmapped = {};
  // What earlier runs copied passes the guard's rules of today before this batch lands (VANW-909).
  await maskMirror(ctx, p, m).catch((err: unknown) => warnings.push(`stored text was not masked: ${(err as Error).message}`));
  const r: Run = { ctx, p, m, mapping, home, kinds: new Map([[home.address, home]]), people: trackerPeople(ctx, p, mapping, u, { make: true }), defaults: new Map(), u, source, askerOwns: rule !== undefined, desk, holds: (desk !== undefined || contactFields(mapping).length > 0) && holdsContacts((await workspaceById(ctx.db, m.workspace_id))?.level) };
  const out = { created: 0, changed: 0, unchanged: 0, left: 0, notes: 0, files: 0 };
  const refs = tickets.flatMap((t) => [t.key, ...(t.formerKeys ?? [])]);
  const rows = await ctx.db.query<{ id: string; ref: string }>('select id, ref from item_rows where workspace_id = $1 and ref = any($2::text[])', [m.workspace_id, refs]);
  const byRef = new Map(rows.map((x) => [x.ref, x.id]));
  const moved: Ticket[] = [];
  for (const t of tickets) {
    const w = await wanted(r, t);
    if (!w) {
      out.left++;
      continue;
    }
    const itemId = [t.key, ...(t.formerKeys ?? [])].map((k) => byRef.get(k)).find((x) => x !== undefined);
    const was = out.created + out.changed;
    try {
      await writeTicket(r, t, w, itemId, out);
    } catch (err) {
      warnings.push(`${t.key}: ${(err as Error).message}`);
    }
    if (out.created + out.changed > was) moved.push(t);
  }
  // Only Jira tells the hub of its changes as they happen, so only its tickets are heard of.
  const missed = m.tracker === 'jira' ? await missedChanges(ctx.db, m.workspace_id, moved) : [];
  if (m.tracker === 'jira') await readHeard(ctx.db, m.workspace_id, tickets.map((t) => t.key), observed);
  if (missed.length) {
    warnings.push(`${missed.length} changed tickets were read with no tracker event naming them: ${missed.slice(0, 10).join(', ')}`);
    ctx.log.warn('mirror.events.missed', { workspaceId: m.workspace_id, sourceId: source.id, missed: missed.length, keys: missed.slice(0, 20) });
  }
  await keepLinks(ctx.db, m.workspace_id, tickets);
  const linked = (await reconcileLinks(r, tickets.map((t) => t.key))) + (await settleParents(r));
  // What the mapping could not place stays said until the mapping changes: each value with the count from the last run that met it.
  if (!rule) await ctx.db.query("update workspace_mirrors set unmapped = $2 where workspace_id = $1", [m.workspace_id, JSON.stringify(keptUnmapped(m.unmapped, r.u))]);
  ctx.log.info('mirror.written', { workspaceId: m.workspace_id, sourceId: source.id, tickets: tickets.length, ...out, linked, unmapped: Object.keys(r.u).length, failed: warnings.length });
  return { ...out, linked, unmapped: r.u, missed, warnings };
}
