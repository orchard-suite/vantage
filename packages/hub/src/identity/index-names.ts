/**
 * Writes what a text names into the one link index (VAN-3045): the items
 * and records its keys name, the pages and people its addresses name, and
 * the glossary terms and people it names in plain words (VANW-267). It
 * runs in the write that saves the text, so a list of what links here
 * changes as a link is written or taken away. A key that names nothing yet
 * waits for the item or record that takes it.
 */
import { normalAddress } from '../auth/address.ts';
import { people } from '../shared/facts.ts';
import type { Db } from '../db/db.ts';
import { itemsByKey } from '../tracking/keys.ts';
import { parseDecisionRef, qualifiedRef, termKey, wordFinder } from '@vantage/model';
import type { PlaceNames } from './names-in.ts';
import { resolveRecords } from './records.ts';
import { resolve } from './resolve.ts';

/** The rels this file alone writes. */
export const NAMED = ['page', 'names', 'person', 'term', 'word'] as const;
type Rel = (typeof NAMED)[number];

export interface NameSource {
  readonly kind: 'document' | 'record' | 'item' | 'day';
  readonly id: string;
  readonly version?: string;
  /** When it first said a name the index does not hold yet, where that is not now: the time of the version read. */
  readonly since?: Date;
}

interface Row {
  readonly kind: PlaceNames['kind'];
  readonly place: string;
  readonly rel: Rel;
  readonly target: string | null;
  readonly ref: string;
  readonly written: string;
}

/** A page of a hub, by its path: `/w/shop/guide#returns`, `/w/shop/work/SHOP-12`, `/x/<id>`, `/people/<id>`. */
const HUB_PATH = /^(?:https?:\/\/[^/]+)?\/(w\/[^?\s]+|x\/[^?#\s]+|people\/[^?#\s]+)$/i;

/** What a web address on a hub names, as an address the resolver reads; undefined for any other. */
export function hubAddress(url: string): { readonly address: string } | { readonly person: string } | undefined {
  const path = HUB_PATH.exec(url)?.[1];
  if (!path) return undefined;
  let whole: string;
  try {
    whole = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  if (whole.startsWith('people/')) return { person: whole.slice('people/'.length) };
  if (whole.startsWith('x/')) return { address: whole };
  const [at, part] = whole.slice(2).split('#') as [string, string | undefined];
  const [space, second, third, ...rest] = at.replace(/\/+$/, '').split('/');
  if (!space || !second || rest.length) return undefined;
  if (third !== undefined) return second === 'work' || second === 'decisions' ? { address: third } : undefined;
  return { address: `${space}/${second}${part ? `#${part}` : ''}` };
}

/** A key as the index holds it: a record's in its full number, so one that waits is found by the record that takes it. */
const keyRef = (key: string): string => {
  const r = parseDecisionRef(key);
  return r?.kind === 'qualified' ? qualifiedRef(r.prefix, r.number) : key;
};

/** The document and the part of it a web address names, as a link into it is kept: its view, or nothing for the page it opens on. */
async function documentPart(db: Db, orgId: string, address: string): Promise<{ readonly id: string; readonly ref: string } | { readonly thing: string } | undefined> {
  const [head, part] = address.split('#') as [string, string | undefined];
  const found = await resolve(db, orgId, head);
  const t = found?.thing;
  if (!t || t.deleted_at) return undefined;
  if (t.kind === 'document') return { id: t.id, ref: part ?? '' };
  if (t.kind === 'item' || t.kind === 'record') return { thing: t.id };
  if (t.kind === 'view') return { id: t.home_id, ref: t.name };
  if (t.kind !== 'page') return undefined;
  const view = (await db.query<{ name: string }>("select name from things where home_id = $1 and kind = 'view' and path = $2 and deleted_at is null limit 1", [t.home_id, t.name]))[0];
  return { id: t.home_id, ref: view?.name ?? '' };
}

/** The names this organization's texts are read for: its glossaries' words, and its people by full name. */
async function dictionary(db: Db, orgId: string): Promise<{ readonly find: ReturnType<typeof wordFinder>; readonly people: ReadonlyMap<string, string> }> {
  const terms = await db.query<{ word: string }>('select name as word from glossary_terms where org_id = $1 union select unnest(aliases) from glossary_terms where org_id = $1', [orgId]);
  const named = new Map<string, string>();
  for (const x of (await people(db, orgId)).byId.values()) if (!x.disabled && x.displayName?.includes(' ')) named.set(x.displayName.trim().replace(/\s+/g, ' '), x.id);
  return { find: wordFinder([...terms.map((t) => t.word), ...named.keys()]), people: named };
}

/** Writes what a source names now, in place of what it named before. A name it held keeps when the source first said it, which says whether a page is out of date (VAN-3047). */
export async function indexNames(db: Db, orgId: string, source: NameSource, places: readonly PlaceNames[]): Promise<void> {
  const rows: Row[] = [];
  const keys: { p: PlaceNames; key: string }[] = [];
  const urls: { p: PlaceNames; url: string; at: NonNullable<ReturnType<typeof hubAddress>> }[] = [];
  const mail: { p: PlaceNames; address: string }[] = [];
  const words = places.some((p) => p.text) ? await dictionary(db, orgId) : undefined;
  for (const p of places) {
    const add = (rel: Rel, target: string | null, ref: string, written: string): void => void rows.push({ kind: p.kind, place: p.id, rel, target, ref, written });
    for (const v of p.views) add('page', source.id, v, v);
    for (const n of p.names) {
      if (/^term:/.test(n)) add('term', null, termKey(n.slice('term:'.length)), n.slice('term:'.length));
      else if (/^item:/.test(n)) keys.push({ p, key: n.slice('item:'.length).toUpperCase() });
      else if (/^mailto:/i.test(n)) mail.push({ p, address: n.slice('mailto:'.length).split('?')[0]! });
      else {
        const at = hubAddress(n);
        if (at) urls.push({ p, url: n, at });
      }
    }
    const found = new Set(words && p.text ? words.find(p.text).map((h) => h.word) : []);
    for (const w of found) {
      const person = words?.people.get(w);
      if (person) add('person', person, person, w);
      else add('word', null, termKey(w), w);
    }
    for (const a of p.acronyms) if (!found.has(a)) add('word', null, termKey(a), a);
  }
  // A key names an item first, as every surface links it, and a record next.
  const asked = [...new Set(keys.map((k) => k.key))];
  const items = await itemsByKey(db, orgId, asked);
  const left = asked.filter((k) => !items.has(k));
  const records = left.length ? await resolveRecords(db, orgId, left) : new Map<string, never>();
  for (const { p, key } of keys) rows.push({ kind: p.kind, place: p.id, rel: 'names', target: items.get(key) ?? records.get(key)?.row.id ?? null, ref: keyRef(key), written: key });
  const byMail = await addressed(db, orgId, [...mail.map((m) => m.address), ...urls.flatMap((u) => ('person' in u.at ? [u.at.person] : []))]);
  for (const m of mail) {
    const id = byMail(m.address);
    if (id) rows.push({ kind: m.p.kind, place: m.p.id, rel: 'person', target: id, ref: id, written: m.address });
  }
  for (const u of urls) {
    if ('person' in u.at) {
      const id = byMail(u.at.person);
      if (id) rows.push({ kind: u.p.kind, place: u.p.id, rel: 'person', target: id, ref: id, written: u.url });
      continue;
    }
    const to = await documentPart(db, orgId, u.at.address);
    if (!to) continue;
    if ('thing' in to) rows.push({ kind: u.p.kind, place: u.p.id, rel: 'names', target: to.thing, ref: u.at.address, written: u.url });
    else rows.push({ kind: u.p.kind, place: u.p.id, rel: 'page', target: to.id, ref: to.ref, written: u.url });
  }
  // A thing never lists itself; a page of a document lists the document's other pages.
  const kept = rows.filter((r) => r.rel === 'page' || r.target !== source.id);
  await db.query(
    `with gone as (delete from links where source_id = $3 and rel = any($6::text[]) returning rel, target_ref, since)
     insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as, since)
       select distinct $1, $2, $3, $4, r.kind, r.place, r.rel, r.target, r.ref, r.written, coalesce((select min(g.since) from gone g where g.rel = r.rel and g.target_ref = r.ref), $7::timestamptz, now()) from jsonb_to_recordset($5::jsonb) as r(kind text, place text, rel text, target text, ref text, written text)`,
    [orgId, source.kind, source.id, source.version ?? null, JSON.stringify(kept), [...NAMED], source.since?.toISOString() ?? null],
  );
}

/** Who each address names: a mail address, or a person's id in the address of their page. */
async function addressed(db: Db, orgId: string, raws: readonly string[]): Promise<(raw: string) => string | undefined> {
  if (!raws.length) return () => undefined;
  const all = await people(db, orgId);
  return (raw) => {
    const a = normalAddress(raw);
    const id = (a ? all.byAddress.get(a) : undefined) ?? (all.byId.has(raw) ? raw : undefined);
    return id && !all.byId.get(id)?.disabled ? id : undefined;
  };
}
