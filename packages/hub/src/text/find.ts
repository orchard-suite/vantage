/**
 * Find: the lines that match, each with its address and its line, so the
 * agent can read around one or patch it, grouped under the link of the
 * thing they sit in. Inside one thing every line is looked at. Across a
 * workspace or the whole hub the search index picks the things first, and
 * only those are looked through. Tracked items are among them: the few the
 * index says hold every word, since a place that wide may hold thousands.
 * Across the whole hub records come first, then items, then documents and
 * their pages, the shared ones before the caller's own personal workspace;
 * other people's personal workspaces are left out, and naming one in "in"
 * looks there (VAN-5008).
 */
import { heldKeys, KEY_SHAPE } from '../tracking/keys.ts';
import { asReadThrough, workspaceForDocument } from '../bundles/door.ts';
import { narrowPage, narrowYaml, shownPages } from '../access/narrow.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import { shownDocument } from '../access/narrowing.ts';
import { timed } from '../load/work.ts';
import type { AppContext } from '../context.ts';
import { guideDoor, type Principal } from '../auth/principal.ts';
import { writingSetting } from '../writing/settings.ts';
import { guideWith } from '../writing/topic.ts';
import { readPage } from '../documents/pages.ts';
import { headVersion, listDocuments, versionsById, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import { listDecisions, listRegistries, searchDecisions } from '../decisions/read.ts';
import { searchDocuments } from '../search.ts';
import { badRequest } from '../http.ts';
import { helpThing } from '../guide/text.ts';
import { ownThings } from '../guide/own-text.ts';
import { shippedGuide } from '../guide/shipped.ts';
import { BUDGET, guideText } from '@vantage/mcp';
import { listAddress, parseAddress, partOf, type Address } from './address.ts';
import { partOfThing } from './parts.ts';
import { pagePaths, readThing, requireDocumentAt, type TextThing } from './things.ts';
import { workspaceAt } from './workspace-at.ts';
import { recordText } from './record-text.ts';
import { FIND_PAGE, blankUrl, indexedItemHays, itemHays, placeAddress } from './items.ts';
import { kindsIn } from '../tracking/kinds.ts';
import { answersText } from '../tracking/request-answers.ts';
import { routeText } from '../tracking/request-route.ts';
import { documentLink, recordLink, titledLink } from './links.ts';
import { findHead } from './read-lines.ts';
import { findDoor, keepSearch } from '../searches/keep.ts';
import { staleAmong, staleWords } from '../pages/read.ts';
import { asideAmong } from '../pages/aside.ts';
import { dayText, journalDays, JOURNAL } from '../journal/store.ts';
import { dayNotes, notesText } from '../journal/notes.ts';
import { dayLink, journalWorkspace, rangeOf } from '../journal/text.ts';

/** Where a thing stands in an answer across many: records first, then tracked items, then documents and their pages, then the caller's own personal ones. */
const TIER = { record: 0, item: 1, document: 2, mine: 3 } as const;
type Tier = (typeof TIER)[keyof typeof TIER];

interface Hay {
  readonly address: string;
  readonly text: string;
  /** The line of the thing the text starts at. */
  readonly first: number;
  readonly link?: string | undefined;
  /** The thing as a ready link, `[KEY (Title)](url)`, for an item or a record. */
  readonly name?: string | undefined;
  readonly tier: Tier;
  /** It quotes the words of searches that found nothing (VAN-3127). */
  readonly quotes?: true | undefined;
}

/** The most documents a workspace may hold and still be looked through line by line. */
const SCAN_ALL = 40;
/** How many things the search index picks for a search with no narrower scope. */
const SHORTLIST = 12;
/** The most journal days one find looks through. */
const JOURNAL_SCAN = 400;

const hay = (address: string, text: string, o: { first?: number; link?: string | undefined; name?: string | undefined; tier?: Tier; quotes?: true | undefined } = {}): Hay => ({ address, text, first: o.first ?? 1, link: o.link, name: o.name, tier: o.tier ?? TIER.document, quotes: o.quotes });

/** The items the search index finds every word in, across the hub or in the workspaces named, and how many more hold them. */
async function itemsByIndex(ctx: AppContext, p: Principal, query: string, workspaces?: readonly string[]): Promise<{ hays: Hay[]; more?: string }> {
  const found = await indexedItemHays(ctx, p, query, SHORTLIST, workspaces);
  const left = found.total - found.hays.length;
  return {
    hays: found.hays.map((h) => hay(h.address, h.text, { first: h.first, link: h.link, name: h.name, tier: TIER.item, quotes: h.quotes })),
    ...(left > 0 ? { more: `${left} more items hold those words and were not looked through. more: vantage_outline "?${query}" lists every one` } : {}),
  };
}

/** A space's items for a find: words by the search index; a pattern reads the first page of them in their order, and names the lists that hold the rest. */
async function spaceItems(ctx: AppContext, p: Principal, ws: { readonly id: string }, query: string, regex: boolean): Promise<{ hays: Hay[]; more?: string }> {
  if (!regex) return itemsByIndex(ctx, p, query, [ws.id]);
  const found = await indexedItemHays(ctx, p, undefined, FIND_PAGE, [ws.id]);
  const left = found.total - found.hays.length;
  const lists = left > 0 ? (await kindsIn(ctx.db, p.orgId, [ws.id])).map((k) => listAddress(k.address)) : [];
  return {
    hays: found.hays.map((h) => hay(h.address, h.text, { first: h.first, link: h.link, name: h.name, tier: TIER.item, quotes: h.quotes })),
    ...(left > 0 ? { more: `${left} more items here were not looked through. more: vantage_find in: one of ${lists.slice(0, 6).join(', ')}` } : {}),
  };
}

/** One part of one thing, read as the caller may see it. */
async function thingHay(ctx: AppContext, p: Principal, a: Address): Promise<Hay> {
  const thing: TextThing = await readThing(ctx, p, a);
  const piece = partOfThing(thing, partOf(a));
  return hay(thing.address, blankUrl(piece.text, thing.link), { first: piece.range?.from ?? 1, link: thing.link, name: thing.name, tier: a.kind === 'record' ? TIER.record : TIER.document });
}

async function documentHays(ctx: AppContext, p: Principal, a: { workspace: string; document: string }): Promise<Hay[]> {
  return textHays(ctx, p, await requireDocumentAt(ctx, p, a, 'viewer'));
}

/** A document's text and each of its pages, as the reader sees them, from the row and the version in hand. */
async function textHays(ctx: AppContext, p: Principal, { ws, doc, head }: { readonly ws: { readonly slug: string }; readonly doc: DocumentRow; readonly head: VersionRow }): Promise<Hay[]> {
  const base = `${ws.slug}/${doc.slug}`;
  const link = documentLink(ctx, ws.slug, doc.slug);
  const n = await readerNarrowing(ctx.db, p, doc);
  const out = [hay(base, narrowYaml(n, head.yaml), { link })];
  for (const path of shownPages(n, pagePaths(head))) out.push(hay(`${base}/${path}`, narrowPage(n, path, (await readPage(ctx, head, path)) ?? '') ?? '', { link }));
  return out;
}

async function registryHays(ctx: AppContext, p: Principal, prefix: string): Promise<Hay[]> {
  return (await listDecisions(ctx, p, prefix)).map((d) => {
    const link = recordLink(ctx, d.workspace, d.ref);
    return hay(d.ref, blankUrl(recordText(d, link), link), { link, name: titledLink(d.ref, d.title, link), tier: TIER.record });
  });
}

/** The literal words of a pattern, longest first, for the search index to shortlist where it can match: runs of three or more letters outside a class or an escape. */
function patternWords(pattern: string): string[] {
  const runs = pattern.replace(/\[[^\]]*\]|\\[A-Za-z]/g, ' ').match(/[A-Za-z][A-Za-z0-9_-]{2,}/g) ?? [];
  return [...new Set(runs.map((w) => w.toLowerCase()))].sort((a, b) => b.length - a.length).slice(0, 6);
}

/** What the index finds for any of the words, once each, up to cap. */
async function byWords<T>(words: readonly string[], search: (word: string) => Promise<readonly T[]>, key: (t: T) => string, cap: number): Promise<T[]> {
  const seen = new Map<string, T>();
  for (const found of await Promise.all(words.map(search))) for (const t of found) if (!seen.has(key(t))) seen.set(key(t), t);
  return [...seen.values()].slice(0, cap);
}

async function haystack(ctx: AppContext, p: Principal, given: Address, query: string, regex: boolean): Promise<{ hays: Hay[]; picked?: string; rest?: string; /** What to say beside each document, where the scope read it already. */ said?: Map<string, string> }> {
  const a = await placeAddress(ctx, p, given);
  switch (a.kind) {
    case 'kind': {
      const r = await itemHays(ctx, p, a.prefix, query, a.part, regex);
      return { hays: r.hays.map((h) => hay(h.address, h.text, { first: h.first, link: h.link, name: h.name, quotes: h.quotes })), ...(r.picked ? { picked: r.picked } : {}), ...(r.rest ? { rest: r.rest } : {}) };
    }
    case 'guide':
      return { hays: [hay('guide', guideWith(guideText(guideDoor(p)), await writingSetting(ctx.dbRead, p.orgId)))] };
    // The guide whole is every page of it, each under its own address.
    case 'help': {
      if (a.page !== undefined || a.part !== undefined) return { hays: [await thingHay(ctx, p, a)] };
      const pages = [helpThing('places', ctx.config.PUBLIC_URL), ...[...shippedGuide().pages.keys()].map((id) => helpThing(id, ctx.config.PUBLIC_URL)), ...(await ownThings(ctx, p))];
      return { hays: pages.map((t) => hay(t.address, blankUrl(t.text, t.link), { link: t.link })) };
    }
    case 'document':
      return { hays: partOf(a) === undefined ? await documentHays(ctx, p, a) : [await thingHay(ctx, p, a)] };
    case 'item':
    case 'page':
    case 'journal-day':
    case 'record':
    case 'schema':
    case 'scopes':
    case 'scope':
    case 'standards':
    case 'policies':
    case 'steering':
    case 'analytics-grants':
    case 'governance':
    case 'favorites':
    case 'standard':
    case 'conflicts':
    case 'conflict':
    case 'exceptions':
    case 'exception':
    case 'showcases':
    case 'delegations':
    case 'delegation':
    case 'routines':
    case 'routine':
    case 'budgets':
    case 'jobs':
    case 'installs':
    case 'install':
    case 'ask':
    case 'queries':
    case 'query':
    case 'dashboards':
    case 'dashboard':
    case 'request':
    case 'reading':
    case 'why':
    case 'breaks':
    case 'stale':
    case 'mine':
    case 'status':
    case 'program':
    case 'runs':
    case 'analytics':
    case 'time':
    case 'timesheet':
    case 'load':
    case 'load-budgets':
    case 'playbook':
    case 'hub':
    case 'hub-under':
    case 'sprout-console':
    case 'wakes':
    case 'friction':
    case 'friction-points':
    case 'features':
    case 'feature':
    case 'friction-point':
    case 'catalog-thing':
    case 'hub-settings':
    case 'permanent':
    case 'utilization':
    case 'glossary':
    case 'page-templates':
    case 'goals':
    case 'sprout':
    case 'file':
    case 'person':
    case 'day':
      return { hays: [await thingHay(ctx, p, a)] };
    case 'registry':
      return { hays: await registryHays(ctx, p, a.prefix) };
    case 'journal': {
      const ws = await journalWorkspace(ctx, p, a.workspace, 'viewer');
      const days = await journalDays(ctx, ws.id, rangeOf(a.part), JOURNAL_SCAN);
      const hays: Hay[] = [];
      for (const d of days) {
        const at = `${ws.slug}/${JOURNAL}/${d.day}`;
        hays.push(hay(at, (await dayText(ctx, ws, d.day)).text, { link: dayLink(ctx, ws.slug, d.day) }));
        const notes = await dayNotes(ctx.db, ws.id, d.day);
        if (notes.length) hays.push(hay(`${at}#notes`, notesText(at, notes), { link: dayLink(ctx, ws.slug, d.day) }));
      }
      return { hays, ...(days.length === JOURNAL_SCAN ? { picked: `the newest ${JOURNAL_SCAN} days; name a range (${ws.slug}/${JOURNAL}#2026-11) for older ones` } : {}) };
    }
    case 'workspace': {
      const ws = await workspaceAt(ctx, p, a.workspace, 'viewer');
      const docs = await listDocuments(ctx.db, ws.id, p);
      const hays: Hay[] = [];
      // Every document is looked through, so what to say of each is asked beside the registries.
      const [registries, said] = await Promise.all([listRegistries(ctx, p, ws.slug), docs.length <= SCAN_ALL ? saidOf(ctx, p, docs.map((d) => `${ws.slug}/${d.slug}`)) : undefined]);
      for (const r of registries) hays.push(...(await registryHays(ctx, p, r.prefix)));
      const words = regex && docs.length > SCAN_ALL ? patternWords(query) : [];
      if (docs.length > SCAN_ALL && regex && !words.length) throw badRequest(`${ws.slug} holds ${docs.length} documents and the pattern has no word of three letters to pick them by; name one document or registry in "in"`);
      const items = await spaceItems(ctx, p, ws, query, regex);
      const rest = items.more;
      hays.push(...items.hays);
      if (docs.length <= SCAN_ALL) {
        const heads = await versionsById(ctx.db, docs.flatMap((d) => d.head_version_id ?? []));
        for (const doc of docs) {
          const head = heads.get(doc.head_version_id ?? '');
          if (head) hays.push(...(await textHays(ctx, p, { ws, doc, head })));
        }
        return { hays, ...(said ? { said } : {}), ...(rest ? { rest } : {}) };
      }
      const inSpace = async (q: string) => (await searchDocuments(ctx.dbRead, p, q, 100)).filter((h) => h.workspaceSlug === ws.slug);
      const hits = regex ? await byWords(words, inSpace, (h) => h.documentSlug, SCAN_ALL) : (await inSpace(query)).slice(0, SHORTLIST);
      for (const h of hits) hays.push(...(await documentHays(ctx, p, { workspace: ws.slug, document: h.documentSlug })));
      const picked = regex ? `the ${hits.length} of ${docs.length} documents that hold ${words.join(' or ')}` : `the ${hits.length} best matching of ${docs.length} documents`;
      return { hays, picked, ...(rest ? { rest } : {}) };
    }
    case 'root': {
      const words = regex ? patternWords(query) : [];
      if (regex && !words.length) throw badRequest('a pattern with no word of three letters needs a place to look: name a space, a document, a registry, or a record in "in"');
      const scope = { personal: 'own' } as const;
      const [records, docs, items] = regex
        ? await Promise.all([
            byWords(words, (w) => searchDecisions(ctx, p, w, SHORTLIST, scope), (r) => r.ref, SHORTLIST),
            byWords(words, (w) => searchDocuments(ctx.dbRead, p, w, SHORTLIST, scope), (h) => `${h.workspaceSlug}/${h.documentSlug}`, SCAN_ALL),
            { hays: [] as Hay[], more: undefined as string | undefined },
          ])
        : await Promise.all([searchDecisions(ctx, p, query, SHORTLIST, scope), searchDocuments(ctx.dbRead, p, query, SHORTLIST, scope), itemsByIndex(ctx, p, query)]);
      const hays: Hay[] = [];
      for (const r of records) hays.push(await thingHay(ctx, p, { kind: 'record', ref: r.ref }));
      hays.push(...items.hays);
      const mine: Hay[] = [];
      for (const h of docs) {
        // A hit in a bundle the reader joined comes in through the bundle door, at its last passed version.
        const ws = await workspaceForDocument(ctx.db, p, h.workspaceSlug, 'viewer');
        const shown = await shownDocument(ctx.db, p, ws.id, h.documentSlug);
        const doc = shown ? await asReadThrough(ctx.db, ws, shown) : undefined;
        const head = doc ? await headVersion(ctx.db, doc) : undefined;
        if (!doc || !head) continue;
        const link = documentLink(ctx, ws.slug, doc.slug);
        const tier = ws.kind !== 'team' ? TIER.mine : TIER.document;
        const into = tier === TIER.mine ? mine : hays;
        const n = await readerNarrowing(ctx.db, p, doc);
        into.push(hay(`${ws.slug}/${doc.slug}`, narrowYaml(n, head.yaml), { link, tier }));
        for (const path of shownPages(n, pagePaths(head))) into.push(hay(`${ws.slug}/${doc.slug}/${path}`, narrowPage(n, path, (await readPage(ctx, head, path)) ?? '') ?? '', { link, tier }));
      }
      return { hays: [...hays, ...mine], picked: regex ? `the records and documents that hold ${words.join(' or ')}, yours last` : 'best matches, yours last', ...(items.more ? { rest: items.more } : {}) };
    }
  }
}

/** The document a hit sits in, as an address; undefined for a hit in anything else. */
const documentOf = (h: Hay | undefined): string | undefined => (h && (h.tier === TIER.document || h.tier === TIER.mine) ? /^[^/#]+\/[^/#]+/.exec(h.address)?.[0] : undefined);

/** What a find says beside its hits, by address: a document out of date (VAN-3047), one archived or replaced, and one for agents. */
async function saidOf(ctx: AppContext, p: Principal, at: readonly string[]): Promise<Map<string, string>> {
  const [why, aside] = await Promise.all([staleAmong(ctx, p, at), asideAmong(ctx, p, at)]);
  return new Map([...new Set(at)].flatMap((a): [string, string][] => {
    const words = [aside.get(a), why.has(a) ? staleWords(why.get(a)!, a) : undefined].filter((x) => x !== undefined);
    return words.length ? [[a, words.join('; ')]] : [];
  }));
}

interface Match {
  readonly address: string;
  readonly line: number;
  readonly text: string;
}

interface Matcher {
  /** Does the line hold every word, or match the pattern? */
  readonly all: (line: string) => boolean;
  /** The words of the query long enough to count, for a miss; none for a pattern. */
  readonly words: readonly string[];
  /** A line as the words are matched against it: as it stands when case counts, else in lower case. */
  readonly fold: (text: string) => string;
}

/** A pattern's leading `(?i)`, which other regex dialects use to ignore case: a find ignores case already (VANW-908). */
const IGNORE_CASE = /^\(\?i\)/;

function matcher(query: string, regex: boolean, held: ReadonlyMap<string, readonly string[]> = new Map(), matchCase = false): Matcher {
  if (regex) {
    let re: RegExp;
    try {
      re = new RegExp(query.replace(IGNORE_CASE, ''), matchCase && !IGNORE_CASE.test(query) ? '' : 'i');
    } catch (err) {
      throw badRequest(`the pattern does not compile: ${(err as Error).message}`);
    }
    return { all: (l) => re.test(l), words: [], fold: (t) => t };
  }
  const fold = (t: string): string => (matchCase ? t : t.toLowerCase());
  const words = fold(query).split(/\s+/).filter(Boolean);
  // A word that is a key stands for every key its item held (VAN-3144).
  const any = words.map((w) => held.get(w.toLowerCase()) ?? [w]);
  return { all: (l) => any.every((ws) => ws.some((w) => fold(l).includes(fold(w)))), words: [...new Set(words.filter((w) => w.length > 2))], fold };
}

/** A line that starts its own block in Markdown: a list item, a heading, a table row, a fence, a rule, or a front matter edge. */
const BLOCK_START = /^\s*([-*+]\s|\d+\.\s|#|\||```|---|$)/;
/** The most lines a wrapped sentence runs on past the line that matched. */
const WRAP_LINES = 3;

/**
 * The line that matched, and in prose the lines its sentence wraps onto,
 * joined: a record or a page is hard-wrapped, and a hit cut at the wrap
 * hides the words that decide what it says ("a patch needs no read first"
 * runs on to "and no version"). Front matter and fenced code are never
 * joined.
 */
export function sentenceAt(lines: readonly string[], i: number, prose: boolean): string {
  const line = lines[i]!;
  if (!prose || !line.trim() || /^\s*(#|\||```)/.test(line) || inFrontMatterOrFence(lines, i)) return line;
  let text = line.trimEnd();
  for (let j = i + 1; j < lines.length && j <= i + WRAP_LINES && !/[.!?:]["')`*_]*$/.test(text) && !BLOCK_START.test(lines[j]!); j++) text += ` ${lines[j]!.trim()}`;
  return text;
}

/** Whether a line sits in a front matter block at the top, or in a fenced code block. */
function inFrontMatterOrFence(lines: readonly string[], i: number): boolean {
  let fence = false;
  let front = lines[0]?.trim() === '---';
  for (let j = front ? 1 : 0; j < i; j++) {
    if (front) {
      if (lines[j]!.trim() === '---') front = false;
    } else if (lines[j]!.trim().startsWith('```')) fence = !fence;
  }
  return front || fence;
}

function scan(hays: readonly Hay[], test: (line: string) => boolean): Match[] {
  const out: Match[] = [];
  for (const h of hays) {
    const lines = h.text.split('\n');
    const prose = h.tier === TIER.record || h.address.endsWith('.md');
    lines.forEach((line, i) => test(line) && out.push({ address: h.address, line: h.first + i, text: sentenceAt(lines, i, prose) }));
  }
  return out;
}

interface Some {
  readonly hay: Hay;
  readonly lines: number;
  readonly held: readonly string[];
}

/** For a miss: each thing with lines that hold some of the words, folded as the find folds them, how many, and which words, best first. */
function some(hays: readonly Hay[], words: readonly string[], fold: (t: string) => string): Some[] {
  const out: Some[] = [];
  for (const h of hays) {
    const held = new Set<string>();
    let lines = 0;
    for (const line of fold(h.text).split('\n')) {
      const on = words.filter((w) => line.includes(w));
      if (!on.length) continue;
      lines += 1;
      for (const w of on) held.add(w);
    }
    if (lines) out.push({ hay: h, lines, held: words.filter((w) => held.has(w)) });
  }
  return out.sort((a, b) => a.hay.tier - b.hay.tier || b.held.length - a.held.length || b.lines - a.lines);
}

const clip = (s: string): string => (s.trim().length > BUDGET.findLineChars ? `${s.trim().slice(0, BUDGET.findLineChars)}...` : s.trim());
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** A thing as a hit names it: an item or a record as its ready link, anything else by its address with its page after. */
const named = (address: string, h: Hay | undefined): { readonly lead: string; readonly tail: string } => (h?.name ? { lead: h.name, tail: '' } : { lead: address, tail: h?.link ? `  ${h.link}` : '' });

/** Words that read as a pattern (an alternation, a wildcard, a class): what a caller meant to send with `regex: true`. */
const PATTERN_SHAPE = /\w\|\w|\.\*|\\[bdsw]|\[[^\]]+\]/;

/** Plain words with a bar between them: one or the other, which only a pattern says. Words hold no such thing, so a find that matched none as words reads it as the pattern it is. */
const ALTERNATIVES = /^[\w -]+(\|[\w -]+)+$/;

export interface FindInput {
  readonly query: string;
  readonly in?: string | undefined;
  readonly regex?: boolean | undefined;
  /** Match case; a find ignores it unless this is set. */
  readonly matchCase?: boolean | undefined;
  readonly count?: boolean | undefined;
}

/** Finds lines; its time is counted as search in the load ledger (VAN-3107), the database reads inside it too. */
export function find(ctx: AppContext, p: Principal, input: FindInput): Promise<string> {
  return timed('search', () => findLines(ctx, p, input));
}

async function findLines(ctx: AppContext, p: Principal, input: FindInput): Promise<string> {
  const a = parseAddress(input.in);
  // A front door has no lines to look through: a draft is held against what already answers it, at the space it belongs in when none is named (VAN-3155).
  if (a.kind === 'request') return a.at ? answersText(ctx, p, a.at, input.query) : routeText(ctx, p, input.query);
  const regex = input.regex ?? false;
  const { hays, picked, rest, said } = await haystack(ctx, p, a, input.query, regex);
  const tail = rest ? [rest] : [];
  const keys = regex ? [] : input.query.split(/\s+/).filter((w) => KEY_SHAPE.test(w));
  const alt = new Map([...(await heldKeys(ctx.dbRead, p.orgId, keys))].map(([k, all]) => [k.toLowerCase(), all.map((x) => x.toLowerCase())]));
  const m = matcher(input.query, regex, alt, input.matchCase ?? false);
  const scope = `${plural(hays.length, 'thing')}${picked ? ` (${picked})` : ''}`;
  const matches = scan(hays, m.all);
  // The words read again as a pattern are one search, counted by what the pattern found.
  const again = !matches.length && !regex && !!input.in && ALTERNATIVES.test(input.query.trim());
  const quoting = new Set(hays.flatMap((h) => (h.quotes ? [h.address] : [])));
  if (!again) await keepSearch(ctx, p, { door: findDoor(p), query: input.query, pattern: regex, found: matches.some((x) => !quoting.has(x.address)), at: a });
  if (!matches.length) {
    if (again) return `no line holds "${input.query.trim()}" as words; read as a pattern:\n${await findLines(ctx, p, { ...input, query: input.query.trim(), regex: true })}`;
    const held = some(hays, m.words, m.fold);
    const meant = !regex && PATTERN_SHAPE.test(input.query) ? '; the query was read as words, and it looks like a pattern: send regex: true to match one' : '';
    if (!held.length) return [`no line matches in ${scope}${input.in ? '' : '; name a place in "in" to look through every line of it'}${meant}`, ...tail].join('\n');
    const shown = held.slice(0, BUDGET.listRows);
    const best = shown[0]!.hay.address;
    return [
      `no line holds every word in ${scope}; some words are in:`,
      ...shown.map((x) => {
        const t = named(x.hay.address, x.hay);
        return `${t.lead}: ${plural(x.lines, 'line')} with ${x.held.join(', ')}${t.tail}`;
      }),
      ...(held.length > shown.length ? [`${held.length - shown.length} more things left out, the fewest words held`] : []),
      `more: vantage_outline ${best} and read a part, or vantage_find fewer words in: ${best}`,
      ...tail,
    ].join('\n');
  }
  const byAddress = new Map(hays.map((h) => [h.address, h]));
  const byThing = new Map<string, number>();
  for (const x of matches) byThing.set(x.address, (byThing.get(x.address) ?? 0) + 1);
  const head = `${plural(matches.length, 'line')} in ${byThing.size} of ${scope}`;
  if (input.count) {
    const counted = [...byThing].sort((x, y) => byAddress.get(x[0])!.tier - byAddress.get(y[0])!.tier || y[1] - x[1]);
    const shownCounts = counted.slice(0, BUDGET.listRows);
    const left = counted.length - shownCounts.length;
    const old = said ?? (await saidOf(ctx, p, shownCounts.flatMap(([address]) => documentOf(byAddress.get(address)) ?? [])));
    return [head, ...shownCounts.map(([address, count]) => {
      const t = named(address, byAddress.get(address));
      const stale = old.get(documentOf(byAddress.get(address)) ?? '');
      return `${t.lead}: ${count}${t.tail}${stale ? `  ${stale}` : ''}`;
    }), ...(left ? [`${left} more things left out, the fewest matches. more: narrow "in" to one of the things above`] : []), ...tail].join('\n');
  }
  const shown = matches.slice(0, BUDGET.findLines);
  const lines = [head];
  const old = said ?? (await saidOf(ctx, p, shown.flatMap((x) => documentOf(byAddress.get(x.address)) ?? [])));
  let under: string | undefined;
  for (const x of shown) {
    const h = byAddress.get(x.address);
    const link = h?.link;
    if (link && link !== under) {
      lines.push(findHead(x.address, h.name, link));
      const stale = old.get(documentOf(h) ?? '');
      if (stale) lines.push(stale);
    }
    under = link;
    lines.push(`${x.address}:${x.line}: ${clip(x.text)}`);
  }
  if (shown.length < matches.length) lines.push(`${matches.length - shown.length} more lines left out. more: narrow "in" to one of: ${[...byThing.keys()].slice(0, 8).join(', ')}; or count: true`);
  lines.push(...tail);
  return lines.join('\n');
}
