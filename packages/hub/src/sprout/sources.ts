/**
 * What a turn rests on, read from its tool calls: each thing it opened,
 * each search and what that turned up, and each app that did not answer,
 * in the words of a person, with the app it is in (VANW-7618). Here too a
 * fact's marks are held to what the tools answered: a mark whose words no
 * answer has is dropped, since a wrong number is worse than none. Pure:
 * the hub keeps a turn's sources once it ends (turn-things.ts), and the
 * chat draws them under the answer.
 */
import type { HeldMark, Match, Source } from './turn-things-shape.ts';
import { answered, fieldsOf, hasWords, plainTitle, seenOf, wordsOf, type SeenThing } from './seen.ts';
import { appOf, fileWord, hostOf, lookOf, whatOf, type SourceApp, type ToolSaid } from './source-apps.ts';
import { actOf, sentFields, type Act } from './watch/act-name.ts';

export type { HeldMark, Match, Source } from './turn-things-shape.ts';

/** The most sources one turn keeps, and the most matches one search does: the counts say the rest. */
export const SOURCES_MAX = 40;
const MATCHES_MAX = 30;
const TITLE_MAX = 160;

/** One tool call of a turn, ended. */
export interface Call {
  readonly call: string;
  readonly name: string;
  readonly input: unknown;
  readonly output: string;
  readonly error: boolean;
  readonly at: string;
}

const clip = (s: string, most = TITLE_MAX): string => (s.length > most ? `${s.slice(0, most - 3).trimEnd()}...` : s);
const MD_LINK = /\[([^\]\n]{2,200})\]\((https?:\/\/[^)\s]+)\)/g;
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** The words a search looked for; none for one that only filters. */
function wordsSought(input: unknown): string | undefined {
  const sent = sentFields(input);
  for (const key of ['q', 'query', 'search', 'text', 'keywords', 'words', 'subject', 'name', 'title', 'from', 'sender']) if (text(sent[key])) return clip(text(sent[key])!, 80);
  return undefined;
}

/** What a query asks, as its tables and how far back it looks: Device network events, 30 days. */
function askedOf(input: unknown): string | undefined {
  const sent = sentFields(input);
  const from = Array.isArray(sent['sources']) ? sent['sources'].flatMap((s: unknown) => text(fieldsOf(s)?.['blueprint']) ?? text(s) ?? []) : [];
  if (from.length) return clip(from.map((b, i) => (i ? wordsOf(b).toLowerCase() : wordsOf(b))).join(' and '));
  const query = text(sent['Query']) ?? text(sent['query']) ?? text(sent['sql']);
  if (!query) return undefined;
  const table = /^\s*(?:let [^;]+;\s*)*(?:union\s+)?\(?([A-Z][A-Za-z_]+)\b/.exec(query)?.[1] ?? /\bfrom\s+([\w.]+)/i.exec(query)?.[1];
  const ago = /\bago\((\d+)([dh])\)/.exec(query);
  return table && `${wordsOf(table.split('.').at(-1)!)}${ago ? `, ${ago[1]} ${ago[2] === 'd' ? 'day' : 'hour'}${ago[1] === '1' ? '' : 's'}` : ''}`;
}

/** What a thing of the catalog is, from its address: `firewall_rule:edge/3` is a Firewall rule. */
const kindIn = (address: string | undefined): string | undefined => {
  const kind = /^([a-z][a-z0-9_]{2,}):/.exec(address ?? '')?.[1];
  return kind && wordsOf(kind);
};

function matchOf(t: SeenThing, app: SourceApp, act: string): Match | undefined {
  const title = t.title ?? t.address;
  if (!title) return undefined;
  const what = fileWord(title) ?? kindIn(t.address) ?? (app.app === 'orrery' || app.app === 'web' ? undefined : whatOf(app.app, act, t.link));
  return { title: clip(plainTitle(title)), ...(what ? { what } : {}), ...(t.address ? { address: t.address } : {}), ...(t.link ? { link: t.link } : {}) };
}

/** The matches of a search, and how many there were in all. */
function matchesOf(output: string, app: SourceApp, act: string): { readonly count: number; readonly matches: readonly Match[] } {
  const { text: said, json } = answered(output);
  const pages = /^Links: (\[.*\])$/m.exec(said)?.[1];
  const things = seenOf(pages ?? output);
  let matches = things.flatMap((t) => (t.title || t.address ? (matchOf(t, app, act) ?? []) : []));
  if (!matches.length && json === undefined) matches = [...said.matchAll(MD_LINK)].map((m) => ({ title: clip(m[1]!.trim()), link: m[2]! }));
  const total = fieldsOf(json)?.['total'];
  return { count: Math.max(typeof total === 'number' ? total : 0, matches.length), matches: matches.slice(0, MATCHES_MAX) };
}

/** Why an app did not answer, in words a person reads, and what mends it. A web page is a stranger: its words never become a link to sign in at. */
export function whyMissed(output: string, page = false): Pick<Source, 'why' | 'mend' | 'signIn'> {
  const { status, text: said, json } = answered(output);
  const code = status ?? Number(/\b(?:HTTP|status(?: code)?)\D{0,3}(\d{3})\b/i.exec(said)?.[1] ?? 0);
  const link = /https:\/\/[^\s"'<>)]+/.exec(said)?.[0];
  if (code === 401 || /sign(?:ed)?[ -]?in (?:again|has |ran|expired|lapsed)|has not signed in|token (?:has )?expired|unauthenticated/i.test(said)) return page ? { why: 'It asks for a sign-in.' } : { why: 'Your sign-in ran out.', mend: 'sign-in', ...(link ? { signIn: link } : {}) };
  if (code === 403) return { why: 'You do not have access to it.' };
  if (code === 404) return { why: 'It is not there.' };
  if (code === 429) return { why: 'It had too many requests.', mend: 'retry' };
  if (code >= 500 || /time[d ]?.?out|deadline|connection|unreachable|ECONN|ENOTFOUND/i.test(said)) return { why: 'It took too long, or was not up.', mend: 'retry' };
  if (code >= 400) return { why: 'It could not read the question.', mend: 'retry' };
  // What an organization or a tool says in plain words is said as it is.
  const plain = json === undefined ? said.split('\n')[0]!.trim() : '';
  if (/^[A-Z][^{}<>|=_\\]{8,140}[.!]$/.test(plain)) return { why: plain };
  return { why: 'It answered with an error.', mend: 'retry' };
}

/** A page's own title, from its text; its address when it has none. */
function pageTitle(output: string, url: string): string {
  const { text: said } = answered(output);
  const t = /<title[^>]*>([^<]{2,200})<\/title>/i.exec(said)?.[1] ?? /^(?:title: |# )(.{2,200})$/im.exec(said)?.[1];
  if (t) return clip(t.trim());
  const path = new URL(url).pathname.split('/').filter(Boolean).at(-1);
  return path ? clip(wordsOf(decodeURIComponent(path).replace(/\.\w{2,5}$/, ''))) : hostOf(url)!;
}

const ALWAYS: Readonly<Record<string, string>> = { get_status: 'What is healthy, and what is not', estate_summary: 'What there is, and what is not healthy', list_findings: 'What is open against each thing' };

interface Reached {
  readonly c: Call;
  readonly act: Act;
  readonly look: 'read' | 'search';
  readonly server: string;
}

/** What one call opened or found. */
function sourcesOf({ c, act, look }: Reached, app: SourceApp): Source[] {
  const base = { app: app.app, name: app.name, call: c.call, at: c.at };
  const sent = sentFields(c.input);
  if (look === 'search') {
    const { count, matches } = matchesOf(c.output, app, act.act);
    return [{ ...base, how: 'search', title: wordsSought(c.input) ?? whatOf(app.app, act.act, undefined), count, matches }];
  }
  if (app.app === 'web') {
    const url = text(sent['url']);
    const site = hostOf(url);
    return url && site ? [{ ...base, how: 'read', title: pageTitle(c.output, url), what: 'Web page', site, link: url }] : [];
  }
  const asked = /query/i.test(act.act) ? (askedOf(c.input) ?? 'A question of its own') : ALWAYS[act.act];
  if (asked) return [{ ...base, how: 'read', title: asked, what: /query/i.test(act.act) ? 'Query' : 'Overview' }];
  const things = seenOf(c.output);
  // A read of a few things is each of them; a long list is one source.
  const each = things.filter((t) => t.title || t.address);
  if (each.length && each.length <= 8)
    return each.map((t) => {
      const title = plainTitle(t.title ?? t.address!);
      const file = fileWord(title) ? title : undefined;
      return { ...base, how: 'read' as const, title: clip(file ? file.replace(/\.\w{2,5}$/, '') : title), what: fileWord(title) ?? kindIn(t.address) ?? whatOf(app.app, act.act, t.link), ...(file ? { file } : {}), ...(t.address ? { address: t.address } : {}), ...(t.link ? { link: t.link } : {}), ...(t.version && app.app === 'vantage' ? { version: t.version } : {}), ...(things.length > 1 ? { part: things.indexOf(t) } : {}) };
    });
  if (app.app === 'vantage') return [];
  const link = text(sent['url']);
  const what = whatOf(app.app, act.act, undefined);
  return [{ ...base, how: 'read', title: clip(wordsSought(c.input) ?? what), what, ...(link ? { link } : {}) }];
}

const NOBODY: ToolSaid = () => undefined;

/** A turn's sources, each once, in the order a person reads them: what it read, what it searched for, what it could not reach. */
export function turnSources(calls: readonly Call[], said: ToolSaid = NOBODY): Source[] {
  const reached = calls.flatMap((c): Reached[] => {
    const act = actOf(c.name, c.input);
    const look = act && lookOf(act.app === 'web' && act.act === 'search' ? { app: 'web', act: 'search' } : act);
    return act && look ? [{ c, act, look, server: act.app }] : [];
  });
  // Every call to one server is one app, however few of its answers link a page of it.
  const apps = new Map<string, SourceApp>();
  for (const server of new Set(reached.map((r) => r.server))) {
    const links = reached.filter((r) => r.server === server && !r.c.error).flatMap((r) => seenOf(r.c.output).flatMap((t) => t.link ?? []));
    apps.set(server, appOf(server, links.slice(0, 20), said));
  }
  const by = new Map<string, Source>();
  for (const r of reached) {
    if (r.c.error) continue;
    for (const s of sourcesOf(r, apps.get(r.server)!)) {
      const id = `${s.how} ${s.app} ${s.link ?? s.address ?? `${s.title} ${s.count ?? ''}`}`;
      // Read again, it stands where it did, with its newest answer.
      by.set(id, s);
    }
  }
  const found = [...by.values()];
  const reads = found.filter((s) => s.how === 'read');
  const opened = new Set(reads.flatMap((s) => [s.link, s.address].filter((x) => x !== undefined)));
  const searches = found.filter((s) => s.how === 'search').map((s) => ({ ...s, opened: (s.matches ?? []).filter((m) => opened.has(m.link ?? '') || opened.has(m.address ?? '')).length }));
  return [...reads, ...searches, ...missedOf(reached, apps)].slice(0, SOURCES_MAX);
}

/** The apps that never answered, each once: a call that failed and then went through left nothing out. A web page is its own. */
function missedOf(reached: readonly Reached[], apps: ReadonlyMap<string, SourceApp>): Source[] {
  const out = new Map<string, Source>();
  const placeOf = (r: Reached): string => (r.server === 'web' ? (text(sentFields(r.c.input)['url']) ?? 'web') : r.server);
  const answers = new Set(reached.filter((r) => !r.c.error).map(placeOf));
  for (const r of reached) {
    const place = placeOf(r);
    if (!r.c.error || answers.has(place)) continue;
    const app = apps.get(r.server)!;
    const site = r.server === 'web' && place !== 'web' ? hostOf(place) : undefined;
    out.set(place, { how: 'missed', app: app.app, name: app.name, title: site ?? app.name, ...(site ? { site, link: place } : {}), call: r.c.call, at: r.c.at, ...whyMissed(r.c.output, r.server === 'web') });
  }
  return [...out.values()];
}

/** The file a call's long answer was put in, for the agent to read by pieces. */
const PUT_IN = /saved to:?\s+(\S+)/;

/**
 * The marks that hold: the exact words each gives are in an answer a tool
 * gave this turn. What the turn opened is looked in before its searches,
 * and the newest answer first. A long answer the agent read back from a
 * file is still the answer of the call that got it.
 */
export function heldMarks(says: readonly string[], sources: readonly Source[], calls: readonly Call[]): HeldMark[] {
  const byCall = new Map(calls.map((c) => [c.call, c]));
  const files = new Map(calls.flatMap((c) => (/persisted-output|saved to/.test(c.output.slice(0, 600)) && PUT_IN.test(c.output) ? [[PUT_IN.exec(c.output)![1]!.split('/').at(-1)!, c.call] as const] : [])));
  const pieces = new Map<string, Call[]>();
  if (files.size)
    for (const c of calls) {
      if (c.error || actOf(c.name, c.input)) continue;
      const input = JSON.stringify(c.input) ?? '';
      for (const [file, call] of files) if (input.includes(file)) pieces.set(call, [...(pieces.get(call) ?? []), c]);
    }
  const places = sources.flatMap((s, i) => (s.how === 'missed' ? [] : [{ s, i }])).sort((a, b) => (a.s.how === b.s.how ? b.s.at.localeCompare(a.s.at) : a.s.how === 'read' ? -1 : 1));
  const out: HeldMark[] = [];
  for (const words of new Set(says)) {
    const has = places.filter(({ s }) => hasWords(byCall.get(s.call)?.output ?? '', words));
    // Of a few things one call read, the one whose own lines have the words.
    const at = has.find(({ s }) => s.part === undefined || holdsIn(seenOf(byCall.get(s.call)!.output)[s.part], words)) ?? has[0];
    if (at) {
      out.push({ says: words, source: at.i });
      continue;
    }
    for (const { s, i } of places) {
      const piece = pieces.get(s.call)?.find((p) => hasWords(p.output, words));
      if (!piece) continue;
      out.push({ says: words, source: i, call: piece.call });
      break;
    }
  }
  return out;
}

const holdsIn = (t: SeenThing | undefined, words: string): boolean => t !== undefined && hasWords([t.title ?? '', ...t.lines.map((l) => (l.label ? `${l.label}: ${l.text}` : l.text))].join('\n'), words);

