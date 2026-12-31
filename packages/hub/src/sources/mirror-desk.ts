/**
 * A service desk's mirror is a request kind (VAN-3155 point 18). Its home
 * kind builds on `request` and keeps the desk's own statuses as its states.
 * Each ticket type placed there and each request type is a type of the kind,
 * and a ticket is its request type, else its ticket type. Whoever staff
 * filed a ticket for is its asker, and whoever approves it is named on it.
 * The times the desk promises are its lanes' targets in working hours, and
 * each queue is a saved view. A tracker says nothing of what sort of ask a
 * type is, so the words of its name do.
 */
import { CHOICE_HINT_MAX, LanesSchema, TARGET_HOURS_MAX, type LaneTargets, type RequestNature, type RequestTypeBlock } from '@vantage/model';
import type { SetupBoard, SetupTarget, Ticket, TicketPerson, TrackerSetup } from '@vantage/connectors';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { openDoor } from '../filers.ts';
import { mappedPerson, personKey, type Mapping } from '../tracking/import-map.ts';
import { kindById, rootOf, type KindDef } from '../tracking/kinds.ts';
import { spaceLanes, type LanedSpace } from '../tracking/lanes.ts';
import { typeNamed } from '../tracking/request-types.ts';
import { LIST_SEPARATOR, type LabelValue } from '../tracking/state.ts';
import { queueTargets } from '../tracking/target-queue.ts';
import type { JqlLabel } from './jql.ts';
import type { FieldNames } from './mirror-contacts.ts';

/** What the mirror of a service desk keeps between its runs. Every name is in lower case, as a ticket's or a filter's is matched. */
export interface MirrorDesk {
  /** The site's name for each custom field, by its id. */
  readonly names: FieldNames;
  /** Each ticket type and each request type, to the kind's type it is. */
  readonly tickets: Readonly<Record<string, string>>;
  readonly requests: Readonly<Record<string, string>>;
  /** The targets it wrote on each lane, by its name, so the next run tells them from an owner's. */
  readonly targets?: Readonly<Record<string, LaneTargets>>;
}

/** The text label that names who approves a request. */
export const APPROVERS_LABEL = 'approvers';

const TITLE = 60;
const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most - 3)}...` : text);

const PROBLEM = /\b(?:incidents?|problems?|bugs?|outages?|faults?|broken|errors?|defects?)\b/i;
const QUESTION = /\b(?:questions?|help|how|informations?|info|enquir\w*|inquir\w*|advice)\b/i;

/** What sort of ask a type is by its name, else by the ticket type it makes; a change when neither says. */
export function natureByName(name: string, of?: string): RequestNature {
  for (const n of [name, of ?? '']) {
    if (PROBLEM.test(n)) return 'problem';
    if (QUESTION.test(n)) return 'question';
  }
  return 'change';
}

/** The types a desk gives its kind, and which of them each ticket type and each request type is. */
export interface DeskTypes {
  readonly types: readonly RequestTypeBlock[];
  readonly tickets: Readonly<Record<string, string>>;
  readonly requests: Readonly<Record<string, string>>;
}

const typeId = (name: string, n: number): string => {
  const id = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  return !id ? `type-${n}` : /^[a-z]/.test(id) ? id : `type-${id}`;
};

/**
 * The kind's types: the ticket types `isOf` places in it, then the desk's
 * request types; two of one name are one type. A type its items still hold
 * stays, however the desk names its types now, and so do the request types
 * of the last read when this one could not read them.
 */
export function deskTypes(setup: TrackerSetup, def: KindDef, isOf: (type: string) => boolean, before: MirrorDesk | undefined, held: ReadonlySet<string>): DeskTypes {
  const was = rootOf(def) === 'request' ? (def.types ?? []) : [];
  const types = new Map<string, RequestTypeBlock>();
  const byName = new Map<string, string>();
  const add = (name: string, more: { about?: string | undefined; of?: string | undefined } = {}): string => {
    const known = byName.get(name.toLowerCase());
    if (known) {
      if (more.about && !types.get(known)!.hint) types.set(known, { ...types.get(known)!, hint: cut(more.about, CHOICE_HINT_MAX) });
      return known;
    }
    const base = typeId(name, types.size + 1);
    let id = base;
    for (let n = 2; types.has(id); n++) id = `${base}-${n}`;
    byName.set(name.toLowerCase(), id);
    types.set(id, { name: id, title: cut(name, TITLE), ...(more.about ? { hint: cut(more.about, CHOICE_HINT_MAX) } : {}), nature: natureByName(name, more.of) });
    return id;
  };
  const line = (about: string | undefined): string | undefined => about?.split(/[\r\n]/).map((l) => l.trim()).find(Boolean);
  const tickets: Record<string, string> = {};
  const requests: Record<string, string> = {};
  for (const t of new Set(setup.statuses.flatMap((s) => s.types))) if (isOf(t)) tickets[t.toLowerCase()] = add(t);
  for (const r of setup.desk?.types ?? []) requests[r.name.toLowerCase()] = add(r.name, { about: line(r.about), of: r.of });
  // A ticket type kept as a plain label before the kind was a request kind may be one the project has dropped since.
  if (!was.length) for (const t of def.labels.find((l) => l.name === 'type')?.choices ?? []) if (isOf(t) && held.has(t)) tickets[t.toLowerCase()] ??= add(t);
  const unread = !setup.desk || setup.desk.unread?.some((u) => u.part === 'request types');
  const last = new Set(unread ? Object.values(before?.requests ?? {}) : []);
  for (const t of was) {
    if (types.has(t.name) || !(held.has(t.name) || last.has(t.name))) continue;
    types.set(t.name, { name: t.name, ...(t.title ? { title: t.title } : {}), ...(t.hint ? { hint: t.hint } : {}), nature: t.nature });
  }
  const kept = (map: Readonly<Record<string, string>> | undefined): [string, string][] => Object.entries(map ?? {}).filter(([, id]) => types.has(id));
  return { types: [...types.values()], tickets: { ...Object.fromEntries(kept(before?.tickets)), ...tickets }, requests: { ...Object.fromEntries(kept(before?.requests)), ...requests } };
}

/** The types with the labels a new item must name on each one's form, beside who approves it. */
export const withAsks = (types: readonly RequestTypeBlock[], required: readonly string[]): RequestTypeBlock[] => types.map((t) => ({ ...t, asks: [...new Set([...required.filter((n) => n !== 'type'), APPROVERS_LABEL])] }));

/** Whether the kind lists exactly these types already. */
export function sameTypes(def: KindDef, types: readonly RequestTypeBlock[]): boolean {
  const said = (t: { readonly name: string; readonly title?: string | undefined; readonly hint?: string | undefined; readonly nature: string; readonly asks?: readonly string[] | undefined }): string => JSON.stringify([t.name, t.title ?? null, t.hint ?? null, t.nature, t.asks ?? []]);
  return rootOf(def) === 'request' && (def.types ?? []).map(said).join() === types.map(said).join() && def.labels.some((l) => l.name === APPROVERS_LABEL);
}

/** A request type's name as a filter writes it, without the key of its portal. */
const bare = (name: string): string => name.toLowerCase().replace(/\s*\([^()]*\)$/, '').trim();

/** The type label's values on a kind that lists types: the request type, else the ticket type, else none. */
export function typeOfTicket(def: KindDef, desk: MirrorDesk, t: Ticket): string | undefined {
  const field = t.fields['Issue Type'];
  const type = field?.type === 'choice' ? field.values[0]?.toLowerCase() : undefined;
  const request = t.desk?.type?.toLowerCase();
  return [request ? desk.requests[request] : undefined, type ? desk.tickets[type] : undefined].find((x) => typeNamed(def, x) !== undefined);
}

/** The labels a desk's kind sets on a request beside the mapping's: its type, and who approves it. */
export function deskLabels(def: KindDef, m: Mapping, desk: MirrorDesk, t: Ticket): Record<string, LabelValue> {
  const type = typeOfTicket(def, desk, t);
  const approvers = (t.desk?.approvers ?? []).flatMap((p) => {
    const to = mappedPerson(m, p);
    return to === null ? [] : [to ?? p.name ?? personKey(p)];
  });
  return { ...(type ? { type } : {}), ...(approvers.length ? { [APPROVERS_LABEL]: [...new Set(approvers)].join(LIST_SEPARATOR) } : {}) };
}

/** Whom a ticket was filed for, when the mapping's field, or the desk's own, names someone the hub can hold; its reporter otherwise. */
export function askerOf(m: Mapping, t: Ticket): TicketPerson | undefined {
  const v = m.asker ? t.fields[m.asker] : undefined;
  const said = m.asker === undefined ? t.desk?.caller : v?.type === 'people' ? v.people[0] : v?.type === 'text' && /^[^\s@]+@[^\s@]+$/.test(v.value.trim()) ? { email: v.value.trim() } : undefined;
  return said && (said.login || said.email) ? said : t.reporter;
}

/** What a filter's words for a type mean on the desk: each ticket type is its own type and those of its request types, and each request type its own. */
export function deskJql(setup: TrackerSetup, desk: MirrorDesk, labels: Map<string, JqlLabel>): void {
  const of = (setup.desk?.types ?? []).flatMap((r) => (r.of ? [[r.of.toLowerCase(), desk.requests[r.name.toLowerCase()]!] as const] : []));
  const several = Object.fromEntries(Object.entries(desk.tickets).map(([name, id]) => [name, [...new Set([id, ...of.filter(([t]) => t === name).map(([, r]) => r)])]]));
  const values = Object.fromEntries(setup.statuses.flatMap((s) => s.types).flatMap((t) => (desk.tickets[t.toLowerCase()] ? [[t, desk.tickets[t.toLowerCase()]!]] : [])));
  for (const name of ['issue type', 'issuetype', 'type']) labels.set(name, { label: 'type', values, several });
  const requests = { label: 'type', several: Object.fromEntries(Object.entries(desk.requests).flatMap(([name, id]) => [[name, [id]], [bare(name), [id]]])) };
  const names = ['request type', 'customer request type'];
  for (const name of [...names, ...Object.entries(desk.names).flatMap(([id, n]) => (names.includes(n.toLowerCase()) ? [id] : []))]) labels.set(name, requests);
}

/** A queue as a board: what is to do, under way, and done, over its query. */
export function queueBoards(setup: TrackerSetup): SetupBoard[] {
  const of = (cls: TrackerSetup['statuses'][number]['class']): string[] => setup.statuses.filter((s) => s.class === cls).map((s) => s.id);
  const columns = [{ name: 'To do', statuses: of('not-started') }, { name: 'In progress', statuses: of('in-progress') }, { name: 'Done', statuses: of('done') }].filter((c) => c.statuses.length);
  return (setup.desk?.queues ?? []).map((q) => ({ id: `queue-${q.id}`, name: q.name, type: 'queue', columns, ...(q.query ? { filter: q.query } : { unread: 'the tracker gave no query for it' }) }));
}

/** What became of one time the desk promises. */
export interface TargetOutcome {
  readonly name: string;
  readonly answer: 'comes across' | 'comes across in part' | 'no answer yet';
  readonly says: string;
}

const round = (hours: number): number => Math.round(hours * 100) / 100;

/** A goal in the organization's working hours: what its clock counts, and for a clock that runs day and night, the working time in as many days. */
export function workingHours(t: Pick<SetupTarget, 'minutes' | 'around'>, dayHours: number): number {
  const hours = t.minutes / 60;
  if (!t.around) return round(hours);
  return round(hours < 24 ? Math.min(hours, dayHours) : (hours / 24) * dayHours);
}

const WORDS = { answer: 'the first answer', resolve: 'the resolve' } as const;

/** What the desk promises as a lane's targets: one clock for the first answer and one for the resolve, the ones most tickets carry. */
export function deskTargets(targets: readonly SetupTarget[], dayHours: number): { readonly promised: LaneTargets; readonly became: readonly TargetOutcome[] } {
  const promised: { answer?: number; resolve?: number } = {};
  const from: { answer?: string; resolve?: string } = {};
  const became = new Map<string, TargetOutcome>();
  for (const t of [...targets].sort((a, b) => b.tickets - a.tickets)) {
    const put = (answer: TargetOutcome['answer'], says: string): void => void became.set(t.name, { name: t.name, answer, says });
    const what = t.measures;
    if (!what) {
      put('no answer yet', "It times a step inside the work, and a lane here promises a first answer and a resolve.");
      continue;
    }
    if (promised[what] !== undefined) {
      put('no answer yet', `A lane promises one time for ${WORDS[what]}, and ${from[what]!} is it, as more tickets carry it.`);
      continue;
    }
    const hours = workingHours(t, dayHours);
    if (hours <= 0 || hours > TARGET_HOURS_MAX) {
      put('no answer yet', `It is ${hours} working hours, and a lane promises at most ${TARGET_HOURS_MAX}.`);
      continue;
    }
    promised[what] = hours;
    from[what] = t.name;
    const lost = [...(t.around ? [`its clock runs day and night in the tracker, and here a day is ${dayHours} working hours`] : []), ...(t.others?.length ? [`some of its tickets carry another goal (${t.others.map((m) => `${round(m / 60)}h`).join(', ')}), and a lane has one`] : [])];
    put(lost.length ? 'comes across in part' : 'comes across', `Every lane promises ${WORDS[what]} in ${hours} working hours.${lost.length ? ` In part, as ${lost.join('; ')}.` : ''}`);
  }
  return { promised, became: targets.map((t) => became.get(t.name)!) };
}

/** Puts the desk's targets on each lane of the space, but over one its owner set; answers what the mirror wrote on each, for the next run. */
export async function keepTargets(db: Db, workspaceId: string, promised: LaneTargets, before: MirrorDesk['targets']): Promise<NonNullable<MirrorDesk['targets']>> {
  return db.transaction(async (tx) => {
    const space = await maybe<LanedSpace>(tx, "select kind, coalesce(settings, '{}'::jsonb) as settings from workspaces where id = $1 for update", [workspaceId]);
    // A person's own space promises nothing: its one lane is not kept in its settings.
    if (space?.kind === 'personal') return {};
    const lanes = spaceLanes(space);
    const wrote: Record<string, LaneTargets> = {};
    const next = lanes.map((l) => {
      const targets: { answer?: number; resolve?: number } = {};
      for (const what of ['answer', 'resolve'] as const) {
        const has = l.targets?.[what];
        const mine = has === undefined || has === before?.[l.name]?.[what];
        const now = mine ? promised[what] : has;
        if (now !== undefined) targets[what] = now;
        if (mine && now !== undefined) wrote[l.name] = { ...wrote[l.name], [what]: now };
      }
      const { targets: _, ...rest } = l;
      return { ...rest, ...(Object.keys(targets).length ? { targets } : {}) };
    });
    if (JSON.stringify(next) !== JSON.stringify(lanes)) await tx.query("update workspaces set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{lanes}', $2::jsonb) where id = $1", [workspaceId, JSON.stringify(LanesSchema.parse(next))]);
    return wrote;
  });
}

/** Opens a mirrored desk as its space takes over: the organization may file in it, and its open requests' targets are watched from now. */
export async function takeOverDesk(tx: Db, m: { readonly org_id: string; readonly workspace_id: string; readonly kind_id: string | null }): Promise<void> {
  const home = m.kind_id ? await kindById(tx, m.kind_id) : undefined;
  if (!home || rootOf(home.definition) !== 'request') return;
  if (!(await maybe(tx, 'select 1 as x from filers where workspace_id = $1 limit 1', [m.workspace_id]))) await openDoor(tx, m.org_id, m.workspace_id);
  await queueTargets(tx, m.org_id, m.workspace_id);
}
