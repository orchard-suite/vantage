/**
 * A tracker's versions as milestones (VAN-3175 point 1). Each version the
 * mirror's setup carries is an item of one milestone kind in the mirror's
 * own space: its name, its dates, its description, and whether the tracker
 * says it was released or archived. The tracker alone says a version
 * shipped, so proof never ships one while the mirror is live
 * (`isVersionRef`). A ticket names its versions by id, and
 * `reconcileLinks` links it `toward` each it is to ship in and `relates`
 * to each it was found in.
 *
 * Milestones number in a series of their own, so none takes a number a
 * ticket still to come has in the tracker. After the cutover the space's
 * own pass gives them its code (`rekey.ts`).
 */
import { masksInText, type SetupVersion, type TrackerSetup } from '@vantage/connectors';
import type { KindLabel, StateClass } from '@vantage/model';
import { parseDocument } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { saveDocument } from '../documents/save.ts';
import { keepOwnSeries, mint } from '../tracking/codes.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { classOf, rootOf, type KindRow } from '../tracking/kinds.ts';
import { defaultsFor } from '../tracking/owner.ts';
import { TITLE_MAX, type EventData, type LabelValue } from '../tracking/state.ts';
import { versionRef, VERSION_REF } from '../tracking/version-ref.ts';
import { commit, saveBody } from '../tracking/write.ts';
import { reconcileLinks } from './mirror-links.ts';
import { mirrorFrom, type MirrorRow } from './mirror.ts';
import { declareLabels } from './mirror-kind.ts';

/** The states of the shipped milestone a version takes: due, released, and put away. */
const PLANNED = 'planned';
const SHIPPED = 'shipped';
const DROPPED = 'dropped';

/** What a version says that the shipped milestone has no label for. */
const LABELS: readonly KindLabel[] = [
  { name: 'starts', type: 'date', title: 'Starts' },
  { name: 'archived', type: 'choice', title: 'Archived', choices: ['yes'] },
];

export interface VersionsResult {
  readonly created: number;
  readonly changed: number;
  /** What did not come across, each in a line for the mirror's setup. */
  readonly lines: readonly string[];
}

/** A version's item as the hub holds it. */
interface Held {
  readonly id: string;
  readonly ref: string;
  readonly kind_id: string;
  readonly title: string;
  readonly state: string;
  readonly class: StateClass;
  readonly labels: Readonly<Record<string, LabelValue>>;
  readonly text: string | null;
}

/** The space's milestone kind its versions are items of: the one that holds them, else the first that draws the shipped states. */
async function kindOf(ctx: AppContext, m: MirrorRow, held: readonly Held[]): Promise<KindRow | undefined> {
  const kinds = await ctx.db.query<KindRow>('select * from item_kinds where workspace_id = $1 and document_id is not null order by created_at, id', [m.workspace_id]);
  const on = kinds.find((k) => k.id === held[0]?.kind_id);
  return on ?? kinds.find((k) => rootOf(k.definition) === 'milestone' && [PLANNED, SHIPPED, DROPPED].every((s) => classOf(k.definition, s) !== undefined));
}

/** Makes the space's milestone kind. */
async function makeKind(ctx: AppContext, p: Principal, m: MirrorRow): Promise<KindRow> {
  const text = parseDocument('title: Versions\n');
  text.set('description', `The versions of ${mirrorFrom(m)}, each a milestone its tickets link toward.`);
  text.set('kind', text.createNode({ name: 'Version', base: 'milestone', labels: LABELS }));
  text.set('views', text.createNode([]));
  const r = await saveDocument(ctx, {
    orgId: m.org_id,
    workspaceId: m.workspace_id,
    name: 'Versions',
    slug: 'versions',
    yaml: text.toString(),
    message: `the versions of ${mirrorFrom(m)}, as milestones`,
    authorUserId: p.userId.startsWith('connector:') ? null : p.userId,
    writer: p,
    who: p.userId,
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, 'the versions kind changed while the mirror made it; the next run writes them');
  return (await ctx.db.query<KindRow>('select * from item_kinds where document_id = $1', [r.document.id]))[0]!;
}

/** The milestone kind, with every label a version fills and a series of its own. */
async function readyKind(ctx: AppContext, p: Principal, m: MirrorRow, held: readonly Held[]): Promise<KindRow> {
  let kind = await kindOf(ctx, m, held);
  if (!kind) kind = await makeKind(ctx, p, m);
  else {
    const short = LABELS.filter((l) => !kind!.definition.labels.some((x) => x.name === l.name));
    if (short.length) await declareLabels(ctx, p, kind, short);
  }
  const id = kind.id;
  await ctx.db.transaction((tx) => keepOwnSeries(tx, id, `${m.project}V`));
  return (await ctx.db.query<KindRow>('select * from item_kinds where id = $1', [id]))[0]!;
}

const labelsOf = (v: SetupVersion): Record<string, LabelValue> => ({ ...(v.date ? { date: v.date } : {}), ...(v.start ? { starts: v.start } : {}), ...(v.archived ? { archived: 'yes' } : {}) });

/** The state the tracker gives a version; one it only calls unreleased stays planned or under way, as its items say. */
function stateOf(v: SetupVersion, had: Held | undefined): string {
  if (v.released) return SHIPPED;
  if (v.archived) return DROPPED;
  return had && had.class !== 'done' && had.class !== 'parked' ? had.state : PLANNED;
}

const sameLabels = (a: Readonly<Record<string, LabelValue>>, b: Readonly<Record<string, LabelValue>>): boolean => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** When a version came to its state: the day it was released, when that day has come, else now. */
const stateAt = (v: SetupVersion, now: Date): string => {
  const day = v.released && v.date ? new Date(`${v.date}T00:00:00.000Z`) : now;
  return (day < now ? day : now).toISOString();
};

/** Writes one version; answers whether it made the item, changed it, or found it as it was. */
async function writeVersion(ctx: AppContext, p: Principal, m: MirrorRow, kind: KindRow, v: SetupVersion, had: Held | undefined, now: Date): Promise<'created' | 'changed' | 'same'> {
  const def = kind.definition;
  const url = `${m.site}/projects/${m.project}/versions/${v.id}`;
  const title = (v.name.trim() || v.id).slice(0, TITLE_MAX);
  const body = `${v.description ? `${v.description}\n\n` : ''}---\nCame from [version ${v.id}](${url}) in ${mirrorFrom(m)}.\n`;
  const labels = labelsOf(v);
  const state = stateOf(v, had);
  const at = stateAt(v, now);
  const same = had && had.title === title && had.state === state && sameLabels(had.labels, labels) && had.text === body;
  if (same) return 'same';
  const members = await membersOf(ctx.db, m.org_id, def);
  const id = had?.id ?? randomId();
  const masked = masksInText([v.name, v.description ?? '']);
  const flag = masked > 0 && !(had && (await ctx.db.query("select 1 from item_events where item_id = $1 and type = 'masked' limit 1", [id])).length);
  await commit({ ctx, p, key: undefined, quiet: true }, had?.id, async (tx, before) => {
    const after = flag ? [{ id, data: { type: 'masked' as const, count: masked } }] : [];
    if (!before) {
      const { series, number, key } = await mint(tx, kind);
      const by = await defaultsFor(tx, m.org_id, m.workspace_id, null);
      // The tracker keeps no day a version was made: the day its work starts stands for it, never later than its release.
      const opened = v.start && `${v.start}T00:00:00.000Z` < at ? `${v.start}T00:00:00.000Z` : at;
      const data: EventData = { type: 'created', key, number, series, kindId: kind.id, workspaceId: m.workspace_id, ref: versionRef(v.id), title, state, class: classOf(def, state)!, askerId: null, labels, revision: null, bodyId: await saveBody(tx, m.org_id, id, body), owner: by.owner, scope: by.scope, imported: { ticket: `version ${v.id}`, url, opened, tracker: m.tracker, ...(v.released ? { closed: at } : {}) } };
      return { events: [{ id, data }, ...after], line: `mirrored ${key} from version ${v.id}`, key, named: (s) => namedBy(def, s, members) };
    }
    const data: EventData = {
      type: 'mirrored',
      at,
      tracked: now.toISOString(),
      ...(title !== before.title ? { title } : {}),
      ...(state !== before.state ? { state, class: classOf(def, state)! } : {}),
      ...(!sameLabels(labels, before.labels) ? { labels } : {}),
      ...(had!.text !== body ? { bodyId: await saveBody(tx, m.org_id, id, body) } : {}),
    };
    return { events: [{ id, data }, ...after], line: `mirrored ${before.key} from version ${v.id}`, key: before.key, named: (s) => namedBy(def, s, members) };
  });
  return had ? 'changed' : 'created';
}

/** Drops an open version its tracker no longer has; one that shipped stays as it was. */
async function dropGone(ctx: AppContext, p: Principal, m: MirrorRow, kind: KindRow, gone: Held, now: Date): Promise<void> {
  const def = kind.definition;
  const members = await membersOf(ctx.db, m.org_id, def);
  await commit({ ctx, p, key: undefined, quiet: true }, gone.id, async (_tx, before) => ({ events: [{ id: gone.id, data: { type: 'mirrored', at: now.toISOString(), tracked: now.toISOString(), state: DROPPED, class: classOf(def, DROPPED)! } }], line: `dropped ${before!.key}, as its tracker no longer has it`, key: before!.key, named: (s) => namedBy(def, s, members) }));
}

/**
 * Makes the mirror's milestones match its tracker's versions, and links the
 * tickets that already name a new one. A version that fails is said and the
 * rest are written. A project with no version makes no kind.
 */
export async function mirrorVersions(ctx: AppContext, p: Principal, m: MirrorRow, versions: NonNullable<TrackerSetup['versions']>): Promise<VersionsResult> {
  const lines = versions.unread ? [`versions: ${versions.unread}`] : [];
  const held = await ctx.db.query<Held>('select i.id, i.ref, i.kind_id, i.title, i.state, i.class, i.labels, b.text from item_rows i left join item_bodies b on b.id = i.body_id where i.workspace_id = $1 and starts_with(i.ref, $2) order by i.created_at, i.id', [m.workspace_id, VERSION_REF]);
  if (!held.length && !versions.list.length) return { created: 0, changed: 0, lines };
  const kind = await readyKind(ctx, p, m, held);
  const byRef = new Map(held.map((h) => [h.ref, h]));
  const now = new Date();
  const made: string[] = [];
  let changed = 0;
  for (const v of versions.list) {
    const ref = versionRef(v.id);
    try {
      const did = await writeVersion(ctx, p, m, kind, v, byRef.get(ref), now);
      if (did === 'created') made.push(ref);
      if (did === 'changed') changed++;
    } catch (err) {
      lines.push(`version ${v.name}: not written: ${(err as Error).message}`);
      ctx.log.warn('mirror.version.failed', { workspaceId: m.workspace_id, version: v.id, error: (err as Error).message });
    }
  }
  // Only a list read whole says a version is gone.
  const listed = new Set(versions.list.map((v) => versionRef(v.id)));
  for (const h of versions.unread ? [] : held) {
    if (listed.has(h.ref) || h.class === 'done' || h.class === 'parked') continue;
    await dropGone(ctx, p, m, kind, h, now);
    changed++;
  }
  const linked = made.length ? await reconcileLinks({ ctx, p, m }, made) : 0;
  ctx.log.info('mirror.versions.kept', { workspaceId: m.workspace_id, versions: versions.list.length, created: made.length, changed, linked, unread: versions.unread });
  return { created: made.length, changed, lines };
}
