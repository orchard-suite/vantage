/**
 * The history of a request, or of a roadmap item its space's stakeholders
 * read, as its public view shows it (VAN-3155): the events everyone who
 * reads that view may see, each one built again from the
 * fields named here. An event type, or a field, this file does not name is
 * never shown, so a new one is hidden until someone lists it. The history,
 * the notes, the timeline, and the change feed of a public reader all come
 * from this one stream, and draw it with the words they draw every event
 * with.
 */
import type { BaseKind } from '@vantage/model';
import type { Db } from '../db/db.ts';
import { isAsker } from './asker-shape.ts';
import { PUBLIC_BODY, type Audience, type NoteFile } from './audience.ts';
import { kindById, rootOf, type KindDef } from './kinds.ts';
import { noteText } from './note-sql.ts';
import { typeNamed } from './request-types.ts';
import type { EventData, EventType, ItemState, LabelValue, Owner, Question } from './state.ts';

/** The only event types a public reader ever sees. */
export const PUBLIC_EVENTS = ['created', 'changed', 'moved', 'noted', 'note-edited', 'note-retracted', 'note-audience', 'note-settled', 'note-reopened', 'attached', 'detached', 'asked', 'reworded', 'answered', 'withdrawn', 'opened', 'joined'] as const satisfies readonly EventType[];

/** The kinds with a public view: a request, and a roadmap item. */
const PUBLIC_ROOTS: ReadonlySet<BaseKind | undefined> = new Set(['request', 'roadmap-item']);

/** Who asked, as the public view knows an asker: a request's. Any other item was filed by its team. */
export const askingOf = (def: Pick<KindDef, 'base' | 'root'>, item: Pick<ItemState, 'askerId' | 'askers'>): Pick<ItemState, 'askerId' | 'askers'> => (rootOf(def) === 'request' ? item : { askerId: null, askers: [] });

/** Who reads the stream: a question asked of them is theirs to see. */
export interface PublicReader {
  readonly userId: string;
  readonly teamIds: readonly string[];
}

/** One event as the public reads it. */
export interface PublicEvent {
  readonly position: number;
  readonly at: string;
  readonly actorId: string | null;
  readonly agent: boolean;
  /** Who wrote it in the tracker it was imported from, by the name they had there. */
  readonly name?: string;
  readonly data: EventData;
  /** On a note: whether its words are an edit's. */
  readonly edited?: true;
}

interface Logged {
  readonly item_id: string;
  readonly position: string;
  readonly at: Date;
  readonly actor_id: string | null;
  readonly agent_id: string | null;
  readonly data: EventData;
  /** A digest of the public part of the body the event wrote. */
  readonly words: string | null;
}

/** The labels the public view shows: the type, and what the type's form asked (VAN-3155 point 12). */
export function shownLabels(def: Pick<KindDef, 'types'>, labels: Readonly<Record<string, LabelValue | null>>, type: LabelValue | null | undefined = labels['type']): Record<string, LabelValue> {
  const names = new Set(['type', ...(typeNamed(def, type)?.asks ?? [])]);
  return Object.fromEntries(Object.entries(labels).flatMap(([k, v]) => (names.has(k) && v !== null ? [[k, v] as const] : [])));
}

/** Whether a question is one the public view shows: it is put to the reader, or by someone to one of the request's askers. One the hub asks is read by whom it asks alone. */
export const askedOfPublic = (q: { readonly to: readonly Owner[]; readonly by: string | null }, s: Pick<ItemState, 'askerId' | 'askers'>, r: PublicReader): boolean => q.to.some((o) => (o.kind === 'user' ? o.id === r.userId || (isAsker(s, o.id) && q.by !== null) : r.teamIds.includes(o.id)));

/** What the whole log says of each note, file, and question now: an old event is shown by what holds today. */
interface Now {
  readonly notes: ReadonlyMap<number, { readonly audience: Audience; readonly text: string; readonly edited: boolean; readonly retracted: boolean; readonly files: readonly NoteFile[]; /** Who sent it, when it waited as a draft, and when. */ readonly sent?: Pick<PublicEvent, 'at' | 'actorId'> }>;
  /** The settlings said while their thread was public, by position: one said for the team keeps its words with the team. */
  readonly said: ReadonlySet<number>;
  readonly files: ReadonlySet<string>;
  readonly questions: ReadonlySet<string>;
  /** The questions the public view shows, by the position each was asked at. */
  readonly asks: ReadonlySet<number>;
}

function nowOf(rows: readonly Logged[], s: Pick<ItemState, 'askerId' | 'askers'>, r: PublicReader): Now {
  const notes = new Map<number, { audience: Audience; text: string; edited: boolean; retracted: boolean; files: readonly NoteFile[]; sent?: Pick<PublicEvent, 'at' | 'actorId'> }>();
  const files = new Set<string>();
  const questions = new Set<string>();
  const asks = new Set<number>();
  const said = new Set<number>();
  for (const { position, at, actor_id, data: d } of rows) {
    const words = noteText(d);
    if ((d.type === 'noted' || d.type === 'moved') && words !== undefined) notes.set(Number(position), { audience: d.audience ?? 'team', text: words, edited: false, retracted: false, files: d.type === 'noted' ? (d.files ?? []) : [] });
    const note = d.type === 'note-edited' || d.type === 'note-retracted' || d.type === 'note-audience' ? notes.get(d.note) : undefined;
    if (note && d.type === 'note-edited') Object.assign(note, { text: d.text, edited: true, ...(d.files ? { files: d.files } : {}) });
    if (note && d.type === 'note-retracted') note.retracted = true;
    if (note && d.type === 'note-audience') Object.assign(note, { audience: d.audience, ...(d.sent ? { sent: { at: new Date(at).toISOString(), actorId: actor_id } } : {}) });
    if (d.type === 'asked' && askedOfPublic(d, s, r)) questions.add(d.id), asks.add(Number(position));
    if (d.type === 'note-settled' && (asks.has(d.note) || notes.get(d.note)?.audience === 'public')) said.add(Number(position));
    if (d.type === 'attached' && d.note !== undefined) {
      const its = notes.get(d.note);
      if (its) its.files = [...its.files, { id: d.fileId, name: d.name }];
    }
    if (d.type === 'attached' && d.audience === 'public') files.add(d.fileId);
    if (d.type === 'answered' && questions.has(d.asked)) for (const f of d.files ?? []) files.add(f.id);
  }
  for (const n of notes.values()) if (n.audience === 'public' && !n.retracted) for (const f of n.files) files.add(f.id);
  return { notes, asks, said, files, questions };
}

/** A question as its writer put it: its header, why it is asked, and what it may be answered with. What the hub adds for the team is not among them. */
export const asWritten = (q: Pick<Question, 'header' | 'why' | 'options' | 'choices' | 'multi' | 'words' | 'fields'>): Pick<Question, 'header' | 'why' | 'options' | 'choices' | 'multi' | 'words' | 'fields'> => ({
  ...(q.header ? { header: q.header } : {}),
  ...(q.why ? { why: q.why } : {}),
  ...(q.options ? { options: q.options } : {}),
  ...(q.choices ? { choices: q.choices.map((c) => ({ label: c.label, line: c.line, ...(c.pick ? { pick: true as const } : {}), ...(c.because ? { because: c.because } : {}) })) } : {}),
  ...(q.multi ? { multi: true as const } : {}),
  ...(q.words ? { words: true as const } : {}),
  ...(q.fields?.length ? { fields: q.fields } : {}),
});

/** Whether the thread that began at an event is on the public view: a public note that stands, or a question it shows. */
const onView = (now: Now, root: number): boolean => now.asks.has(root) || (now.notes.get(root)?.audience === 'public' && now.notes.get(root)?.retracted === false);

/** One event as the public reads it, or none. */
function shown(x: Logged, now: Now, def: KindDef, type: LabelValue | undefined, bodyMoved: boolean, r: PublicReader): EventData | undefined {
  const d = x.data;
  const own = now.notes.get(Number(x.position));
  const open = own?.audience === 'public' && !own.retracted;
  switch (d.type) {
    case 'created':
      return { type: 'created', key: d.key, number: d.number, kindId: d.kindId, workspaceId: d.workspaceId, ref: null, title: d.title, state: d.state, class: d.class, askerId: null, labels: shownLabels(def, d.labels, type), revision: null, bodyId: null };
    case 'changed': {
      const labels = shownLabels(def, d.labels ?? {}, type);
      const labelled = Object.keys(labels).length > 0;
      if (d.title === undefined && !labelled && !bodyMoved) return undefined;
      return { type: 'changed', ...(d.title !== undefined ? { title: d.title } : {}), ...(labelled ? { labels } : {}), ...(bodyMoved && d.bodyId ? { bodyId: d.bodyId } : {}) };
    }
    case 'moved':
      return { type: 'moved', from: d.from, to: d.to, class: d.class, ...(d.quiet ? { quiet: true as const } : {}), ...(open ? { note: own.text, audience: 'public' as const } : {}) };
    case 'noted':
      return open ? { type: 'noted', text: own.text, audience: 'public', ...(d.answer ? { answer: d.answer.map((x) => ({ page: x.page, title: x.title })) } : {}), ...(own.files.length ? { files: own.files.map((f) => ({ id: f.id, name: f.name })) } : {}), ...(d.re !== undefined && onView(now, d.re) ? { re: d.re } : {}), ...(d.replaces !== undefined && now.notes.get(d.replaces)?.audience === 'public' ? { replaces: d.replaces } : {}), ...(d.names?.includes(r.userId) ? { names: [r.userId] } : {}) } : undefined;
    // What came of a thread is public with the thread; words said while it was the team's stay the team's.
    case 'note-settled':
      return onView(now, d.note) ? { type: 'note-settled', note: d.note, outcome: now.said.has(Number(x.position)) ? d.outcome : '' } : undefined;
    case 'note-reopened':
      return onView(now, d.note) ? { type: 'note-reopened', note: d.note } : undefined;
    case 'note-edited':
    case 'note-retracted':
    case 'note-audience': {
      const of = now.notes.get(d.note);
      if (of?.audience !== 'public') return undefined;
      if (d.type === 'note-retracted') return { type: 'note-retracted', note: d.note };
      if (of.retracted) return undefined;
      // What a note said before may have been for the team, so only its words now are shown.
      if (d.type === 'note-edited') return { type: 'note-edited', note: d.note, text: of.text, was: '' };
      return d.audience === 'public' ? { type: 'note-audience', note: d.note, audience: 'public' } : undefined;
    }
    case 'attached':
      return now.files.has(d.fileId) ? { type: 'attached', fileId: d.fileId, name: d.name, size: d.size, contentType: d.contentType } : undefined;
    case 'detached':
      return now.files.has(d.fileId) ? { type: 'detached', fileId: d.fileId, name: d.name, note: '' } : undefined;
    case 'asked':
      return now.questions.has(d.id) ? { type: 'asked', id: d.id, text: d.text, to: [], by: null, ...asWritten(d) } : undefined;
    case 'reworded':
      return now.questions.has(d.asked) ? { type: 'reworded', asked: d.asked, text: d.text, ...asWritten(d) } : undefined;
    case 'answered':
      return now.questions.has(d.asked) ? { type: 'answered', asked: d.asked, ...(d.answer !== undefined ? { answer: d.answer } : {}), ...(d.picks ? { picks: d.picks } : {}), ...(d.text ? { text: d.text } : {}), ...(d.values ? { values: d.values } : {}), ...(d.files ? { files: d.files.map((f) => ({ id: f.id, name: f.name })) } : {}) } : undefined;
    case 'withdrawn':
      return now.questions.has(d.asked) ? { type: 'withdrawn', asked: d.asked, note: d.note } : undefined;
    case 'opened':
      return { type: 'opened', open: d.open };
    // Who else asked is their own and the team's to know: the public reads that one more person did.
    case 'joined':
      return { type: 'joined', userId: d.userId === r.userId ? d.userId : '', ...(d.how ? { how: d.how } : {}) };
    default:
      return undefined;
  }
}

/** Whose an event is when an import only carried it (VAN-3027): the asker opened the request, and each comment is its writer's, all at the tracker's time. */
function broughtBy(d: EventData): Partial<Pick<PublicEvent, 'at' | 'actorId' | 'agent' | 'name'>> {
  if (d.type === 'created' && d.imported) return { at: d.imported.opened, actorId: d.askerId, agent: false };
  // What Vantage answered by itself is its own, whoever's agent the job runs as.
  if (d.type === 'noted' && d.answer) return { actorId: null, agent: false };
  if (d.type === 'noted' && d.said) return { at: d.said.at, actorId: d.said.by, agent: false, name: d.said.name };
  return {};
}

export interface PublicLog {
  readonly events: readonly PublicEvent[];
  /** The files a public reader may open, by id. */
  readonly files: ReadonlySet<string>;
}

type Logs = Pick<ItemState, 'id' | 'kindId' | 'askerId' | 'askers' | 'labels'>;

/** Each item's public stream, oldest first, read together. An item of a kind with no public view has none. */
export async function publicLogs(db: Db, items: readonly Logs[], r: PublicReader): Promise<Map<string, PublicLog>> {
  if (!items.length) return new Map();
  const rows = await db.query<Logged>(
    `select e.item_id, e.position, e.at, e.actor_id, e.agent_id, e.data, md5(rtrim(${PUBLIC_BODY('b.text')}, E' \\t\\r\\n')) as words
       from item_events e left join item_bodies b on b.id = e.data ->> 'bodyId' and e.type in ('created', 'changed')
      where e.item_id = any($1::text[]) and e.type = any($2::text[]) order by e.position`,
    [items.map((i) => i.id), [...PUBLIC_EVENTS]],
  );
  const by = new Map<string, Logged[]>();
  for (const x of rows) by.set(x.item_id, [...(by.get(x.item_id) ?? []), x]);
  const out = new Map<string, PublicLog>();
  for (const i of items) {
    const def = (await kindById(db, i.kindId))?.definition;
    if (!def || !PUBLIC_ROOTS.has(rootOf(def))) continue;
    const mine = by.get(i.id) ?? [];
    const now = nowOf(mine, askingOf(def, i), r);
    let words: string | null = null;
    const events = mine.flatMap((x): PublicEvent[] => {
      const moved = x.words !== null && x.words !== words;
      if (x.words !== null) words = x.words;
      const data = shown(x, now, def, i.labels['type'], moved, r);
      const position = Number(x.position);
      return data ? [{ position, at: new Date(x.at).toISOString(), actorId: x.actor_id, agent: x.agent_id !== null, ...broughtBy(x.data), ...(now.notes.get(position)?.sent ? { ...now.notes.get(position)!.sent, agent: false } : {}), data, ...(now.notes.get(position)?.edited ? { edited: true as const } : {}) }] : [];
    });
    out.set(i.id, { events, files: now.files });
  }
  return out;
}

/** One item's public stream. */
export const publicLog = async (db: Db, item: Logs, r: PublicReader): Promise<PublicLog> => (await publicLogs(db, [item], r)).get(item.id) ?? { events: [], files: new Set() };
