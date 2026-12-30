/**
 * A deck made from what the hub or Orrery already published (VAN-3035): a
 * program's status edition, or an Orrery report. The action writes an
 * ordinary deck, a slide per heading, which an agent then edits like any
 * other. A report's blocks stay bound: each reads the data set of the same
 * name from the report's newest edition, through an Orrery source of the
 * deck's workspace, so the deck follows the report as it publishes. A status
 * edition never changes, so its deck is static. A cut of the Goals place
 * makes a deck of one slide, its picture (deck-from-goals.ts).
 */
import { parse as parseYaml, stringify } from 'yaml';
import type { DeckData } from '@vantage/model';
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { requireWorkspace } from '../authz.ts';
import { badRequest, notFound } from '../http.ts';
import { FACT_KINDS, type Fact, type FactKind } from '../status/facts.ts';
import { factsFor } from '../status/seen.ts';
import { currentOf, editionAt, statusAt, type StatusEdition } from '../status/edition.ts';
import { connectorIn } from '../sources/repo.ts';
import { orreryReader } from './deck-data.ts';
import { deckFromGoals, isGoalsFrom } from './deck-from-goals.ts';
import { applyEdits } from './edit.ts';
import { loadStored } from './model.ts';
import { documentBySlug, headVersion } from './repo.ts';
import { changeText, write } from '../text/change.ts';

/** A deck as text: its title, its slides, and the data sets its blocks read. */
export interface MadeDeck {
  readonly title: string;
  readonly markdown: string;
  readonly data: Readonly<Record<string, DeckData>>;
  /** Files its slides show, by their path in the document's folder. */
  readonly files?: Readonly<Record<string, Uint8Array>>;
}

/** The most bullets a made slide holds, under a layout's eight, so long lines still fit. */
const PER_SLIDE = 5;

const KIND_TITLE: Record<FactKind, string> = {
  shipped: 'Shipped',
  started: 'Started',
  slipped: 'Slipped against plan',
  forecast: 'Slipping against forecast',
  milestone: 'Milestones at risk',
  risk: 'Risks raised',
  realized: 'Risks that happened',
  decision: 'Decisions',
  ask: 'Waiting on people',
  spend: 'What runs cost',
};

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'slide';

/** Words a slide can show: a citation `[shipped:SW-12]` read as its id, and no dashes a reader would see as a dash. */
function said(s: string): string {
  return s.replace(/\[([a-z]+):([^\]\s]+)\]/g, '$2').replace(/\s+[–—]\s+/g, ', ').replace(/[–—]/g, '-').trim();
}

/** Slides in Markdown, each id kept unique. */
class Slides {
  private readonly out: string[] = [];
  private readonly ids = new Set<string>();

  add(title: string, body: readonly string[], opts: { layout?: string; notes?: string } = {}): void {
    let id = slug(title);
    for (let n = 2; this.ids.has(id); n++) id = `${slug(title)}-${n}`;
    this.ids.add(id);
    this.out.push(`## ${title.replace(/\{|\}/g, '')} {#${id}}`, '', ...(opts.layout ? [`layout: ${opts.layout}`, ''] : []), ...body.flatMap((b) => [b, '']), ...(opts.notes ? [`Notes: ${opts.notes}`, ''] : []));
  }

  get markdown(): string {
    return this.out.join('\n').trimEnd() + '\n';
  }
}

/** A status edition as slides: a cover, a slide per heading of its words, and a slide per kind of fact, its proof in the notes. */
export function deckFromStatus(e: StatusEdition, scopeTitle: string): MadeDeck {
  const title = `${scopeTitle} status, edition ${e.number}`;
  const s = new Slides();
  const when = e.publishedAt ? `Published ${e.publishedAt.slice(0, 10)}` : `A draft, its facts filled ${e.until.slice(0, 10)}`;
  s.add(title, [when]);
  for (const section of sections(e.words)) s.add(section.title || 'Summary', section.body.length ? section.body : ['Nothing written.']);
  const byKind = new Map<FactKind, Fact[]>();
  for (const f of e.facts) byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f]);
  for (const kind of FACT_KINDS) {
    const facts = byKind.get(kind) ?? [];
    for (let i = 0; i < facts.length; i += PER_SLIDE) {
      const part = facts.slice(i, i + PER_SLIDE);
      const more = facts.length > PER_SLIDE ? ` (${i / PER_SLIDE + 1} of ${Math.ceil(facts.length / PER_SLIDE)})` : '';
      s.add(`${KIND_TITLE[kind]}${more}`, part.map((f) => `- ${said(f.line.split('; proof:')[0]!)}`), { notes: part.map((f) => `${f.id}: ${f.address}`).join('. ') });
    }
  }
  return { title, markdown: s.markdown, data: {} };
}

/** Markdown cut at its headings: what comes before the first is the summary. */
function sections(words: string): { title: string; body: string[] }[] {
  const out: { title: string; body: string[] }[] = [];
  let cur: { title: string; body: string[] } = { title: '', body: [] };
  let para: string[] = [];
  const flush = (): void => {
    if (para.length) cur.body.push(said(para.join(' ')));
    para = [];
  };
  for (const line of words.split('\n')) {
    const h = /^#{1,4}\s+(.*)$/.exec(line);
    if (h) {
      flush();
      if (cur.title || cur.body.length) out.push(cur);
      cur = { title: said(h[1]!), body: [] };
    } else if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      flush();
      cur.body.push(said(line));
    } else if (line.trim()) para.push(line.trim());
    else flush();
  }
  flush();
  if (cur.title || cur.body.length) out.push(cur);
  return out;
}

/** What a report's edition kept: its blocks as drawn, of which a narrative's prose is used. */
export interface ReportEdition {
  readonly title: string;
  readonly number: number;
  readonly publishedAt: string;
  readonly blocks: readonly { readonly kind: string; readonly text?: string | null }[];
}

/** The keys a slide's block takes, of those an Orrery layout's block may carry. */
const KEEP: Record<string, readonly string[]> = {
  stats: ['data', 'items', 'title'],
  chart: ['data', 'type', 'title', 'x', 'y'],
  table: ['data', 'columns', 'limit', 'title'],
};

/**
 * An Orrery report as slides: its `#` title the cover, a slide per `##`
 * heading for its words, and a slide per block, each reading the data set
 * of its name from the report's newest edition. A narrative block is the
 * prose its edition kept; a scorecard is a table of its columns.
 */
export function deckFromReport(layout: string, edition: ReportEdition, source: string, report: string): MadeDeck {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(layout);
  const front = m ? (parseYaml(m[1]!) as { data?: Record<string, unknown> } | null) : null;
  const body = m ? layout.slice(m[0].length) : layout;
  const data: Record<string, DeckData> = {};
  for (const name of Object.keys(front?.data ?? {})) data[deckSetName(name)] = { source, report, set: name };
  const s = new Slides();
  const prose = edition.blocks.filter((b) => b.kind === 'narrative').map((b) => b.text ?? '');
  let narrative = 0;
  let title = edition.title;
  let heading = edition.title;
  let words: string[] = [];
  let covered = false;
  const flushWords = (): void => {
    if (!words.length && covered) return;
    if (!covered) {
      s.add(title, [...words.slice(0, 2), `Edition ${edition.number}, published ${edition.publishedAt.slice(0, 10)}`]);
      covered = true;
    } else s.add(heading, words.slice(0, PER_SLIDE).map((w) => `- ${w}`));
    words = [];
  };
  const lines = body.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    const fence = /^```(\w+)\s*$/.exec(line);
    if (h) {
      // The report's own title names the cover, which its first words then fill.
      if (h[1] === '#' && !covered && !words.length) title = said(h[2]!);
      else flushWords();
      heading = said(h[2]!);
    } else if (fence) {
      const end = lines.indexOf('```', i + 1);
      const src = lines.slice(i + 1, end < 0 ? lines.length : end).join('\n');
      i = end < 0 ? lines.length : end;
      flushWords();
      const block = reportBlock(fence[1]!, src, prose[narrative] ?? '');
      if (fence[1] === 'narrative') narrative++;
      if (block) s.add(block.title ?? heading, block.body);
    } else if (line.trim()) words.push(said(line.trim().replace(/^[-*]\s+/, '')));
  }
  flushWords();
  return { title, markdown: s.markdown, data };
}

/** A data set's name as a deck's: lowercase letters, digits, and `_`. */
function deckSetName(name: string): string {
  const n = name.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '');
  return n || 'data';
}

/** One block of a report as a slide's body: a block the slide draws, or the prose a narrative kept. */
function reportBlock(kind: string, src: string, prose: string): { title?: string; body: string[] } | undefined {
  let map: Record<string, unknown>;
  try {
    const doc = parseYaml(src);
    map = doc && typeof doc === 'object' && !Array.isArray(doc) ? (doc as Record<string, unknown>) : {};
  } catch {
    return undefined;
  }
  const title = typeof map.title === 'string' ? said(map.title) : undefined;
  const rename = (v: unknown): unknown => (typeof v === 'string' ? deckSetName(v) : v);
  if (kind === 'narrative') {
    if (map.rest === true || !prose.trim()) return undefined;
    return { ...(title ? { title } : {}), body: prose.split(/\n\s*\n/).map((p) => said(p.replace(/\s+/g, ' '))).filter(Boolean).slice(0, 3) };
  }
  const keep = kind === 'scorecard' ? KEEP.table! : KEEP[kind];
  if (!keep) return undefined;
  const out: Record<string, unknown> = {};
  for (const k of keep) if (map[k] !== undefined) out[k] = k === 'data' ? rename(map[k]) : map[k];
  // A deck has no edition before, so a delta reads as bars; a scorecard as a table of the columns it shows.
  if (kind === 'chart' && out.type === 'delta') out.type = 'bars';
  if (kind === 'scorecard') out.columns = [map.label, ...(Array.isArray(map.columns) ? map.columns : [])].filter((c) => typeof c === 'string');
  if (kind === 'table' || kind === 'scorecard') out.limit = Math.min(Number(out.limit ?? 10) || 10, 10);
  delete out.title;
  const fenceKind = kind === 'scorecard' ? 'table' : kind;
  return { ...(title ? { title } : {}), body: ['```' + fenceKind + '\n' + yamlOf(out) + '```'] };
}

/** A small map as block YAML, one key a line. */
function yamlOf(map: Record<string, unknown>): string {
  return Object.entries(map).map(([k, v]) => `${k}: ${JSON.stringify(v)}\n`).join('');
}

/** What a deck is made from: `status/<scope>` (`@n` for one edition), `report:<source>/<key>`, or `goals/<cut>` (`#<year>` for one year). */
export async function makeDeck(ctx: AppContext, p: Principal, from: string, workspace: string): Promise<MadeDeck> {
  if (isGoalsFrom(from)) return deckFromGoals(ctx, p, from);
  if (from.startsWith('status/')) {
    const at = statusAt(from.slice('status/'.length));
    const e = at.number !== undefined ? await editionAt(ctx.db, p.orgId, at.scope, at.number) : (await currentOf(ctx.db, p.orgId, at.scope)).published;
    if (!e) throw notFound(at.number !== undefined ? `status edition ${at.scope}@${at.number}` : `a published status edition of ${at.scope}`);
    const scope = (await ctx.db.query<{ title: string }>('select name as title from scopes where org_id = $1 and id = $2', [p.orgId, at.scope]))[0];
    return deckFromStatus({ ...e, facts: await factsFor(ctx, p, e.facts) }, scope?.title ?? at.scope);
  }
  const m = /^report:([a-z0-9][a-z0-9-]*)\/(.+)$/.exec(from);
  if (!m) throw badRequest(`a deck is made from status/<scope>, status/<scope>@<n>, report:<source>/<key>, or goals/<cut>; ${from} is none of them`);
  const ws = await requireWorkspace(ctx.db, p, workspace, 'viewer');
  const source = await connectorIn(ctx.db, ws.id, m[1]!);
  if (!source || source.connector !== 'orrery') throw badRequest(`${workspace} has no Orrery source ${m[1]}; a report is read through one (guide#deck-slides)`);
  const get = await orreryReader(ctx, p.orgId, source);
  const key = encodeURIComponent(m[2]!);
  const report = await get<{ versions: readonly { version: number }[]; editions: readonly { number: number }[] }>(`/v1/reports/${key}`);
  const version = report.versions[0];
  const newest = report.editions[0];
  if (!version || !newest) throw badRequest(`report ${m[2]} has no ${version ? 'edition' : 'layout'} yet`);
  const layout = (await get<{ layout: string }>(`/v1/reports/${key}/versions/${version.version}`)).layout;
  const edition = (await get<{ content: ReportEdition }>(`/v1/reports/${key}/editions/${newest.number}`)).content;
  return deckFromReport(layout, edition, source.slug, m[2]!);
}

/** The most characters of a made deck an answer carries when its save was refused, so the agent can mend it and write it. */
const REFUSED_TEXT = 6_000;

/** Makes a deck and writes it into a document, as a deck view and its page, as one version; a document that does not exist is made. */
export async function writeDeckFrom(ctx: AppContext, p: Principal, from: string, to: string, view: string | undefined): Promise<{ text: string; isError: boolean; view: string }> {
  const at = /^([a-z0-9][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)$/.exec(to);
  if (!at) throw badRequest(`to: is a document, workspace/document; ${to} is not one`);
  const made = await makeDeck(ctx, p, from, at[1]!);
  const id = view ?? slug(made.title);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) throw badRequest(`view: ${id} is not an id; use lowercase letters, digits, and -`);
  const ws = await requireWorkspace(ctx.db, p, at[1]!, 'author');
  const doc = await documentBySlug(ctx.db, ws.id, at[2]!);
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  const file = `pages/${id}.md`;
  const entry = { id, kind: 'deck', title: made.title, group: 'Decks', file, ...(Object.keys(made.data).length ? { data: made.data } : {}) };
  const has = head ? (loadStored(head.yaml).model?.views ?? []).some((v) => v.id === id) : false;
  const yaml = head ? applyEdits(head.yaml, [has ? { op: 'set', path: `views.${id}`, value: entry } : { op: 'add', path: 'views', value: entry }]) : stringify({ title: made.title, views: [entry] });
  const files = made.files ? Object.fromEntries(Object.entries(made.files).map(([path, bytes]) => [path, Buffer.from(bytes).toString('base64')])) : undefined;
  const results = await write(ctx, p, [{ address: to, text: yaml, ...(head ? { base: head.id } : {}) }, { address: `${to}/${file}`, text: made.markdown }], files, { message: `deck ${id} from ${from}`, surface: 'mcp' });
  const answer = changeText(results);
  const slides = (made.markdown.match(/^## /gm) ?? []).length;
  if (answer.isError) return { text: `${answer.text}\nThe deck as made (${slides} slides), to mend and write to ${to}/${file}:\n${made.markdown.slice(0, REFUSED_TEXT)}`, isError: true, view: id };
  return { text: `${answer.text}\ndeck ${id}: ${slides} slides from ${from}${Object.keys(made.data).length ? `, its blocks bound to ${Object.keys(made.data).join(', ')}` : ''}. Look at it with vantage_render view ${id}.`, isError: false, view: id };
}
