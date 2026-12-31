/**
 * The hub's own text, kept true when a rename takes a retired code again
 * (VAN-3144). Taking the code ends the old keys it still found, and each
 * then names another item, or none. So before they end, every place the
 * hub keeps words that name one of them is written again with the key its
 * item carries after the rename: an item's title and body, a note, a
 * comment, a document and its pages, a decision record, and a journal day.
 * Each is a normal change of its own kind (an event, a version, a
 * revision), so its history says what it said before. Text outside the hub
 * is not ours to change. A place the caller may not write, or that will
 * not save, is answered as a place it could not change, never a failure.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { updateComment } from '../comments.ts';
import { rewriteDocument } from '../decisions/move.ts';
import { remember, whoOf } from '../decisions/write.ts';
import { fieldsOf, placedById, updateDecisionRow } from '../decisions/repo.ts';
import { dayText, writeDay } from '../journal/store.ts';
import type { JournalHome } from '../journal/writers.ts';
import { membersOf, namedBy } from './gate.ts';
import type { KindRow } from './kinds.ts';
import { noteText as noteOf } from './note-sql.ts';
import type { EventData } from './state.ts';
import { append, HUB, stateById } from './store.ts';
import { saveBody } from './write.ts';

/** How many places of each kind were written again, and the ones that could not be. */
export interface KeyTextReport {
  readonly items: number;
  readonly notes: number;
  readonly comments: number;
  readonly documents: number;
  readonly records: number;
  readonly days: number;
  readonly cannot: readonly string[];
}

const KEY = /(?<![A-Za-z0-9_-])([A-Z][A-Z0-9]{1,11}-\d{1,9})(?![A-Za-z0-9_]|-\d)/g;

/** Text with each key the map names swapped for the key it maps to, in one pass, so two keys may trade places. */
export function rewriteKeys(text: string, keys: ReadonlyMap<string, string>): string {
  return text.replace(KEY, (k: string) => keys.get(k) ?? k);
}

/** SQL: a column that names a key under the code, as the regex the pass reads. */
const NAMES = (code: string): string => `(^|[^A-Za-z0-9_-])${code}-[0-9]`;

/**
 * The keys a retake of `code` ends, each with the key its item carries
 * once the space whose series is `series` takes the code: that space's
 * items take the code with their own number, and any other item keeps
 * the key it has.
 */
export async function endingKeys(db: Db, orgId: string, code: string, series: string): Promise<Map<string, string>> {
  const rows = await db.query<{ key: string; now: string; series_id: string; number: number }>(
    "select k.key, i.key as now, i.series_id, i.number from item_keys k join item_rows i on i.id = k.item_id where k.org_id = $1 and k.key like $2 || '-%'",
    [orgId, code],
  );
  return new Map(rows.map((r) => [r.key, r.series_id === series ? `${code}-${r.number}` : r.now]));
}

/** Writes every place the hub keeps words that name one of these keys, as the caller. */
export async function rewriteKeyText(ctx: AppContext, p: Principal, code: string, keys: ReadonlyMap<string, string>): Promise<KeyTextReport> {
  if (!keys.size) return { items: 0, notes: 0, comments: 0, documents: 0, records: 0, days: 0, cannot: [] };
  const re = NAMES(code);
  const r = (t: string): string => rewriteKeys(t, keys);
  const message = `old ${code} keys name their items by the keys they carry now`;
  const cannot: string[] = [];
  const items = await itemText(ctx.db, p.orgId, re, r);
  const notes = await noteText(ctx.db, p.orgId, re, r);
  let comments = 0;
  for (const c of await ctx.db.query<{ id: string; document_id: string | null; decision_id: string | null; text: string }>('select id, document_id, decision_id, text from comments where org_id = $1 and text ~ $2', [p.orgId, re])) {
    const subject = c.document_id ? { kind: 'document' as const, id: c.document_id } : { kind: 'record' as const, id: c.decision_id! };
    await updateComment(ctx.db, ctx.log, { orgId: p.orgId, userId: p.userId, who: whoOf(p), surface: p.surface }, subject, c.id, r(c.text));
    comments++;
  }
  let documents = 0;
  // A page is a file the search text may not hold yet, so every document's head is read.
  for (const d of await ctx.db.query<{ id: string; name: string }>('select id, name from documents where org_id = $1 and head_version_id is not null order by id', [p.orgId])) {
    const done = await rewriteDocument(ctx, p, d.id, r, message).catch((err: unknown) => (err as Error).message);
    if (typeof done === 'string') cannot.push(`${d.name}: ${done}`);
    else if (done) documents++;
  }
  const records = await recordText(ctx, p, re, r, message);
  for (const x of await ctx.db.query<{ id: string; text: string }>('select id, text from journal_notes where org_id = $1', [p.orgId])) {
    const next = r(x.text);
    if (next !== x.text) await ctx.db.query('update journal_notes set text = $2 where id = $1', [x.id, next]);
  }
  let days = 0;
  for (const d of await ctx.db.query<{ workspace_id: string; day: string }>('select workspace_id, day from journal_days where org_id = $1 order by workspace_id, day', [p.orgId])) {
    const ws = await maybe<Omit<JournalHome, 'role'>>(ctx.db, 'select id, org_id, slug, kind, owner_user_id, settings, area_of from workspaces where id = $1', [d.workspace_id]);
    if (!ws) continue;
    const now = await dayText(ctx, ws, d.day);
    const next = r(now.text);
    if (next === now.text) continue;
    const done = await writeDay(ctx, p, { ...ws, role: 'author' }, d.day, next, { revision: now.revision, surface: p.surface, message, partOf: true }).catch((err: unknown) => (err as Error).message);
    if (typeof done === 'string' || done.status === 'moved') cannot.push(`${ws.slug} journal ${d.day}: ${typeof done === 'string' ? done : 'it changed while the pass ran'}`);
    else days++;
  }
  ctx.log.info('key.text.rewritten', { code, keys: keys.size, items, notes, comments, documents, records, days, cannot: cannot.length });
  return { items, notes, comments, documents, records, days, cannot };
}

/** Kinds' members, read once each in the caller's transaction, for the people an event names. */
function namer(orgId: string): (tx: Db, kindId: string) => Promise<(s: Parameters<typeof namedBy>[1]) => ReturnType<typeof namedBy>> {
  const seen = new Map<string, (s: Parameters<typeof namedBy>[1]) => ReturnType<typeof namedBy>>();
  return async (tx, kindId) => {
    let f = seen.get(kindId);
    if (!f) {
      const def = (await maybe<Pick<KindRow, 'definition'>>(tx, 'select definition from item_kinds where id = $1', [kindId]))!.definition;
      const members = await membersOf(tx, orgId, def);
      f = (s) => namedBy(def, s, members);
      seen.set(kindId, f);
    }
    return f;
  };
}

/** Items whose title or body names a key: one `changed` event each. */
async function itemText(db: Db, orgId: string, re: string, r: (t: string) => string): Promise<number> {
  const ids = await db.query<{ id: string }>('select i.id from item_rows i left join item_bodies b on b.id = i.body_id where i.org_id = $1 and (i.title ~ $2 or b.text ~ $2)', [orgId, re]);
  const named = namer(orgId);
  let n = 0;
  for (const { id } of ids) {
    await db.transaction(async (tx) => {
      const s = await stateById(tx, id, true);
      if (!s) return;
      const body = s.bodyId ? (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text : undefined;
      const title = r(s.title);
      const text = body === undefined ? undefined : r(body);
      if (title === s.title && text === body) return;
      const bodyId = text !== undefined && text !== body ? await saveBody(tx, orgId, id, text) : undefined;
      await append(tx, { orgId, itemId: id, before: s, data: { type: 'changed', ...(title !== s.title ? { title } : {}), ...(bodyId ? { bodyId } : {}) }, actor: HUB, key: undefined, answer: `${s.key} names its items by the keys they carry now`, named: await named(tx, s.kindId) });
      n++;
    });
  }
  return n;
}

/**
 * Notes whose words now name a key: one `note-edited` event each, which
 * keeps what they said. The log is read item by item, a thousand at a
 * time, never searched by content across items (VAN-3122).
 */
async function noteText(db: Db, orgId: string, re: string, r: (t: string) => string): Promise<number> {
  const names = new RegExp(re);
  const ids = (await db.query<{ id: string }>('select id from item_rows where org_id = $1 order by id', [orgId])).map((x) => x.id);
  const named = namer(orgId);
  let n = 0;
  for (let at = 0; at < ids.length; at += 1000) {
    const events = await db.query<{ item_id: string; position: string | number; type: string; data: EventData }>(
      "select item_id, position, type, data from item_events where item_id = any($1::text[]) and type in ('noted', 'attested', 'moved', 'measured', 'note-edited', 'note-retracted') order by item_id, position",
      [ids.slice(at, at + 1000)],
    );
    const said = new Map<string, { item: string; position: number; text: string }>();
    for (const e of events) {
      const d = e.data;
      if (d.type === 'note-edited' || d.type === 'note-retracted') {
        const k = `${e.item_id}/${d.note}`;
        if (d.type === 'note-retracted') said.delete(k);
        else if (said.has(k)) said.set(k, { ...said.get(k)!, text: d.text });
        continue;
      }
      const text = noteOf(d);
      if (text !== undefined) said.set(`${e.item_id}/${e.position}`, { item: e.item_id, position: Number(e.position), text });
    }
    for (const note of said.values()) {
      if (!names.test(note.text)) continue;
      await db.transaction(async (tx) => {
        const s = (await stateById(tx, note.item, true))!;
        await append(tx, { orgId, itemId: note.item, before: s, data: { type: 'note-edited', note: note.position, text: r(note.text), was: note.text }, actor: HUB, key: undefined, answer: `a note on ${s.key} names its items by the keys they carry now`, named: await named(tx, s.kindId) });
      });
      n++;
    }
  }
  return n;
}

/** Records whose words name a key: a revision each, as wording that changes nothing they decide. */
async function recordText(ctx: AppContext, p: Principal, re: string, r: (t: string) => string, message: string): Promise<number> {
  const ids = await ctx.db.query<{ id: string }>('select id from decisions where org_id = $1 and (title ~ $2 or context ~ $2 or decision ~ $2 or design ~ $2 or consequences ~ $2 or alternatives::text ~ $2)', [p.orgId, re]);
  for (const { id } of ids) {
    await ctx.db.transaction(async (tx) => {
      const row = (await placedById(tx, p.orgId, id))!;
      const f = fieldsOf(row);
      await updateDecisionRow(tx, id, { ...f, title: r(f.title), context: r(f.context), decision: r(f.decision), design: r(f.design), consequences: r(f.consequences), alternatives: f.alternatives.map((a) => ({ option: r(a.option), rejected: r(a.rejected) })) }, true);
      await remember(ctx, tx, p, id, message, 'decision.update');
    });
  }
  return ids.length;
}
