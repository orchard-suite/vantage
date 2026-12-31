/**
 * What a line rests on, read by its id (VAN-3221): where an address leads,
 * the words that stand there now, and the version they have. A thing of
 * the hub is kept by its id, so a source that is renamed or moved is still
 * the source. Nothing here decides who may read it (reach.ts does).
 */
import { squash } from '@vantage/model';
import { markdownRange } from '@vantage/mcp';
import { createHash } from 'node:crypto';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { recordFields } from '../decisions/citations.ts';
import { pathLines } from '../documents/edit.ts';
import { loadStored } from '../documents/model.ts';
import { readPage } from '../documents/pages.ts';
import { versionsById, type VersionRow } from '../documents/repo.ts';
import { resolve } from '../identity/resolve.ts';
import { thingsById, type Thing } from '../identity/things.ts';
import { connectorIn } from '../sources/repo.ts';
import { scopeKey } from '../standards/model.ts';
import { editionOf } from '../standards/repo.ts';
import type { NewLine, Source, SourceKind } from './lines.ts';

/** A thing of the hub a line may name by an id of its own. */
export const HUB_KINDS: readonly SourceKind[] = ['record', 'item', 'thing'];

const NONE: Source = { source_kind: null, source: null, part: null };
const STANDARD = /^standard\/([^#@]+)(?:@\d+)?(?:#(.+))?$/;
const ENTITY = /^([a-z0-9][a-z0-9-]*):(\S.*)$/;

/** Where an address leads: the source it names, or undefined when nothing of the hub has it. `home` is the space and the registry a short name is read in. */
export async function sourceOf(db: Db, orgId: string, from: string, home: { readonly workspaceId: string | null; readonly registry?: string | undefined }): Promise<Source | undefined> {
  const text = from.trim();
  if (/^https?:\/\//i.test(text)) return { source_kind: 'web', source: text, part: null };
  const standard = STANDARD.exec(text);
  if (standard) {
    const edition = await editionOf(db, orgId, scopeKey(standard[1]!));
    const ref = standard[2]?.toUpperCase();
    if (!ref || !edition) return edition && { source_kind: 'standard', source: scopeKey(standard[1]!), part: null };
    // A line of a standard is the record that sets it: what the record rests on stands behind the line.
    const record = edition.body.lines.some((l) => l.ref === ref) ? await resolve(db, orgId, ref) : undefined;
    return record && { source_kind: 'record', source: record.thing.id, part: 'position' };
  }
  const found = await resolve(db, orgId, text, { home: home.registry });
  if (found && found.thing.deleted_at === null) {
    const { id, kind } = found.thing;
    if (kind === 'workspace' || kind === 'comment' || kind === 'bundle') return undefined;
    return { source_kind: kind === 'record' || kind === 'item' ? kind : 'thing', source: await pageOf(db, orgId, found.thing) ?? id, part: found.part ?? null };
  }
  const entity = ENTITY.exec(text);
  const connector = entity && home.workspaceId ? await connectorIn(db, home.workspaceId, entity[1]!) : undefined;
  if (!connector) return undefined;
  return (await db.query('select 1 as x from observed_entities where source_id = $1 and key = $2', [connector.id, entity![2]!])).length ? { source_kind: 'entity', source: connector.id, part: entity![2]! } : undefined;
}

export const noSource = NONE;

/** A view that shows a page is that page: both names are one thing to rest on. */
export async function pageOf(db: Db, orgId: string, t: Pick<Thing, 'kind' | 'path' | 'home_id'>): Promise<string | undefined> {
  if (t.kind !== 'view' || !t.path) return undefined;
  return (await db.query<{ id: string }>("select id from things where org_id = $1 and home_id = $2 and kind = 'page' and name = $3 and deleted_at is null", [orgId, t.home_id, t.path]))[0]?.id;
}

/** One source as a map names it. */
export const keyOf = (s: Source): string => `${s.source_kind}\0${s.source}\0${s.part ?? ''}`;

const hashOf = (text: string): string => createHash('sha256').update(squash(text)).digest('hex').slice(0, 16);

/** The lines of a Markdown text a heading names. */
function section(text: string, part: string): string | undefined {
  const r = markdownRange(text, part);
  return r && text.split('\n').slice(r.from - 1, r.to).join('\n');
}

function yamlPart(yaml: string, path: string): string | undefined {
  const r = pathLines(yaml, path);
  return r && yaml.split('\n').slice(r.from - 1, r.to).join('\n');
}

interface RecordWords {
  readonly id: string;
  readonly title: string;
  readonly context: string;
  readonly decision: string;
  readonly design: string;
  readonly consequences: string;
  readonly alternatives: { option: string; rejected: string }[];
  readonly line: string | null;
}

/** What a record says, or one part of it: never the words of its person, which only its deciders read (VAN-0030). */
function recordWords(r: RecordWords, part: string | null): string | undefined {
  const fields = new Map<string, string>([...recordFields(r), ['design', r.design], ['position', r.line ?? '']]);
  if (part === null) return [...fields.values()].join('\n');
  const name = part.toLowerCase();
  if (fields.has(name)) return fields.get(name);
  for (const text of fields.values()) {
    const s = section(text, part);
    if (s !== undefined) return s;
  }
  return undefined;
}

/** What each source says now, by its key (`keyOf`); one that is gone, or that has no such part, has none. */
export async function wordsOf(ctx: AppContext, db: Db, orgId: string, sources: readonly Source[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const wanted = new Map(sources.filter((s) => s.source !== null).map((s) => [keyOf(s), s]));
  const of = (kind: SourceKind): Source[] => [...wanted.values()].filter((s) => s.source_kind === kind);
  const ids = (list: readonly Source[]): string[] => [...new Set(list.map((s) => s.source!))];
  const keep = (s: Source, text: string | undefined): void => {
    if (text !== undefined) out.set(keyOf(s), text);
  };
  const records = of('record');
  if (records.length) {
    const rows = new Map((await db.query<RecordWords>("select id, title, context, decision, design, consequences, alternatives, position ->> 'line' as line from decisions where org_id = $1 and id = any($2::text[])", [orgId, ids(records)])).map((r) => [r.id, r]));
    for (const s of records) keep(s, rows.has(s.source!) ? recordWords(rows.get(s.source!)!, s.part) : undefined);
  }
  const items = of('item');
  if (items.length) {
    const rows = new Map((await db.query<{ id: string; title: string; text: string | null }>('select i.id, i.title, b.text from items i left join item_bodies b on b.id = i.body_id where i.org_id = $1 and i.id = any($2::text[])', [orgId, ids(items)])).map((r) => [r.id, r]));
    for (const s of items) {
      const r = rows.get(s.source!);
      keep(s, r && (s.part === null ? `${r.title}\n${r.text ?? ''}` : section(r.text ?? '', s.part)));
    }
  }
  for (const s of of('standard')) {
    const lines = (await editionOf(db, orgId, s.source!))?.body.lines;
    keep(s, lines?.length ? lines.map((l) => `${l.ref} ${l.title}\n${l.position.line}`).join('\n') : undefined);
  }
  const entities = of('entity');
  if (entities.length) {
    const rows = await db.query<{ source_id: string; key: string; data: unknown }>('select source_id, key, data from observed_entities where source_id = any($1::text[]) and key = any($2::text[])', [ids(entities), entities.map((s) => s.part ?? '')]);
    for (const r of rows) out.set(keyOf({ source_kind: 'entity', source: r.source_id, part: r.key }), JSON.stringify(r.data));
  }
  await thingWords(ctx, db, orgId, of('thing'), keep);
  return out;
}

/** The words of the parts of documents: each document's head is read once. */
async function thingWords(ctx: AppContext, db: Db, orgId: string, sources: readonly Source[], keep: (s: Source, text: string | undefined) => void): Promise<void> {
  if (!sources.length) return;
  const things = new Map((await thingsById(db, orgId, sources.map((s) => s.source!))).map((t) => [t.id, t]));
  const homes = [...things.values()].filter((t) => t.kind === 'section').map((t) => t.home_id);
  if (homes.length) for (const t of await thingsById(db, orgId, homes)) things.set(t.id, t);
  const docOf = (t: Thing): string => (t.kind === 'document' ? t.id : t.kind === 'section' ? (things.get(t.home_id)?.home_id ?? '') : t.home_id);
  const live = sources.flatMap((s) => {
    const t = things.get(s.source!);
    return t && t.deleted_at === null ? [{ s, t, doc: docOf(t) }] : [];
  });
  if (!live.length) return;
  const heads = await db.query<{ id: string; head: string }>('select id, head_version_id as head from documents where id = any($1::text[]) and head_version_id is not null', [[...new Set(live.map((x) => x.doc))]]);
  const versions = await versionsById(db, heads.map((h) => h.head));
  const headOf = new Map(heads.map((h) => [h.id, versions.get(h.head)]));
  for (const { s, t, doc } of live) {
    const v = headOf.get(doc);
    if (v) keep(s, await partWords(ctx, v, t, things, s.part));
  }
}

async function partWords(ctx: AppContext, v: VersionRow, t: Thing, things: ReadonlyMap<string, Thing>, part: string | null): Promise<string | undefined> {
  /** The Markdown a view shows: its file, or its own text. */
  const viewText = async (view: Thing): Promise<string | undefined> => {
    if (view.path) return readPage(ctx, v, view.path);
    const own = loadStored(v.yaml, v.imports).model?.views.find((x) => x.id === view.name);
    return own && 'text' in own && typeof own.text === 'string' ? own.text : yamlPart(v.yaml, `views.${view.name}`);
  };
  const cut = (text: string | undefined): string | undefined => (text === undefined || part === null ? text : section(text, part));
  switch (t.kind) {
    case 'page':
      return cut(await readPage(ctx, v, t.name));
    case 'view':
      return cut(await viewText(t));
    case 'section': {
      const home = things.get(t.home_id);
      const text = home?.kind === 'page' ? await readPage(ctx, v, home.name) : home ? await viewText(home) : undefined;
      return text === undefined ? undefined : section(text, t.name);
    }
    case 'box': {
      const n = loadStored(v.yaml, v.imports).model?.nodes.get(t.name);
      return n && [n.name, n.subtitle, n.description, n.value, n.note, ...(n.bullets ?? []), JSON.stringify(n.facts ?? {})].filter((x) => x !== undefined && x !== '').join('\n');
    }
    case 'claim':
      return loadStored(v.yaml, v.imports).model?.claims.find((c) => `claims.${c.id}` === t.name)?.says;
    case 'document': {
      if (part !== null) return yamlPart(v.yaml, part);
      const pages = await Promise.all(v.attachments.filter((a) => /\.md$/i.test(a.path)).map((a) => readPage(ctx, v, a.path)));
      return [v.yaml, ...pages].join('\n');
    }
    default:
      return undefined;
  }
}

/** The version of a source that a read of one row says, without its words: null where only its words can say. */
export interface Stand {
  readonly live: boolean;
  readonly v: string | null;
}

/**
 * How each source stands, by its key: whether it is there, and its version.
 * A thing named whole answers from its own row; a part of one, and a page,
 * by a hash of the words it says.
 */
export async function standOf(ctx: AppContext, db: Db, orgId: string, sources: readonly Source[]): Promise<Map<string, Stand>> {
  const out = new Map<string, Stand>();
  const known = sources.filter((s) => s.source !== null);
  if (!known.length) return out;
  const ids = (kind: SourceKind): string[] => [...new Set(known.filter((s) => s.source_kind === kind).map((s) => s.source!))];
  const rows = await db.query<{ k: SourceKind; id: string; v: string | null; words: boolean; live: boolean }>(
    `select 'record' as k, id, substance as v, false as words, true as live from decisions where org_id = $1 and id = any($2::text[])
     union all select 'item', id, body_id, false, true from items where org_id = $1 and id = any($3::text[])
     union all select 'thing', id, hash, kind in ('page', 'section', 'view'), deleted_at is null from things where org_id = $1 and id = any($4::text[])
     union all select 'standard', scope, max(version)::text, false, true from standard_editions where org_id = $1 and scope = any($5::text[]) and state = 'published' group by scope`,
    [orgId, ids('record'), ids('item'), ids('thing'), ids('standard')],
  );
  const by = new Map(rows.map((r) => [`${r.k}\0${r.id}`, r]));
  const read: Source[] = [];
  for (const s of known) {
    if (s.source_kind === 'web' || s.source_kind === 'code') out.set(keyOf(s), { live: true, v: null });
    else if (s.source_kind === 'entity') read.push(s);
    else {
      const r = by.get(`${s.source_kind}\0${s.source}`);
      if (!r?.live) out.set(keyOf(s), { live: false, v: null });
      else if (r.words || s.part !== null) read.push(s);
      else out.set(keyOf(s), { live: true, v: r.v });
    }
  }
  if (read.length) {
    const words = await wordsOf(ctx, db, orgId, read);
    // What a watched entity says moves with every sync: a line rests on it being there, and on the words it quotes.
    for (const s of read) out.set(keyOf(s), { live: words.has(keyOf(s)), v: words.has(keyOf(s)) && s.source_kind !== 'entity' ? hashOf(words.get(keyOf(s))!) : null });
  }
  return out;
}

/** The version of each line's source as it stands, for a line judged now. */
export async function versionsNow(ctx: AppContext, db: Db, orgId: string, lines: readonly NewLine[]): Promise<(string | null)[]> {
  const src = lines.map((l): Source => ({ source_kind: l.source_kind ?? null, source: l.source ?? null, part: l.part ?? null }));
  const stand = await standOf(ctx, db, orgId, src);
  // A line on some words of a record keeps whether the record held then: one it cites as history never goes out of date for being history.
  const worded = src.filter((s, i) => s.source_kind === 'record' && s.source !== null && (s.part !== null || (lines[i]!.quote ?? null) !== null)).map((s) => s.source!);
  const holds = new Set(worded.length ? (await db.query<{ id: string }>("select id from decisions where org_id = $1 and id = any($2::text[]) and status in ('proposed', 'accepted')", [orgId, worded])).map((r) => r.id) : []);
  return src.map((s, i) => {
    const v = stand.get(keyOf(s))?.v ?? null;
    return s.source_kind === 'record' && (s.part !== null || (lines[i]!.quote ?? null) !== null) && v !== null ? `${holds.has(s.source!) ? HELD : ''}${v}` : v;
  });
}

const HELD = 'held:';
/** A line's version without whether its record held: what its words are compared by. */
export const wordsOfVersion = (v: string): string => (v.startsWith(HELD) ? v.slice(HELD.length) : v);
