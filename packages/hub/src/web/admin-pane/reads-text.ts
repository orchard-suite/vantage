/**
 * The instructions of the Control room as text (VAN-5048 point 8,
 * VAN-5002): the section of `hub` that says how long everybody's are and
 * who misses one, one person at `hub/people/<id>`, their own words at
 * `hub/people/<id>/words`, and one source at `hub/sources/<id>`. Each comes
 * from the same call as the page's own part, held to the same rules
 * (VAN-2034, VAN-2038): a length is for every system role, and somebody's
 * own words are for a System or Platform admin alone, each opening a line
 * of the log.
 */
import type { Principal } from '../../auth/principal.ts';
import type { AppContext } from '../../context.ts';
import { sha256 } from '../../crypto.ts';
import { notFound } from '../../http.ts';
import { requireRoom } from '../../roles.ts';
import { nameOf, pl, type Shown } from './facts.ts';
import { openPane } from './open.ts';
import { importedList, WHY } from './names.ts';
import { BUILDER, CHIEF, NAMES_URL } from './paths.ts';
import { openWords, personReads } from './person-reads.ts';
import { factsLine, flagsOf, sourceRows, toolName, toolRows, type Pill } from './person-facts.ts';
import type { PersonLine, StackPiece } from './person-shape.ts';
import { personPage } from './person.ts';
import { columnSources, middle, missedBy, piecesOf, piecesSay, readsOf, readsSentence, wrongOf } from './reads-facts.ts';
import type { PaneSource } from './reads-shape.ts';
import { ordered } from './rows.ts';
import type { PaneModel, PanePerson } from './shape.ts';
import { callsIn, failedIn, standSays, type Trend } from './trend.ts';
import { sourcePage } from './source.ts';

export const PEOPLE_AT = 'hub/people/';
export const SOURCES_AT = 'hub/sources/';
export const NAMES_AT = 'hub/names';
const WORDS = 'words';

const n = (v: number): string => v.toLocaleString('en-US');
const thing = async (address: string, lines: readonly string[]): Promise<{ address: string; version: string; text: string }> => {
  const text = `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
  return { address, version: (await sha256(text)).slice(0, 16), text };
};

function sourceLine(m: PaneModel, s: PaneSource): string {
  const wrote = s.version ? `, version ${s.version}${s.by ? ` by ${s.by}` : ''}${s.on ? ` on ${s.on}` : ''}` : '';
  const miss = s.miss.map((id) => nameOf(m, 'person', id) ?? id);
  return `- ${s.name} (${s.id}): ${s.whom}. ${s.silent ? 'Nobody wrote it yet' : s.bare ? 'It hands out tools or skills, and no instructions' : `${s.kind === 'org' || s.kind === 'domain' ? '' : 'Up to '}${n(s.chars)} characters${wrote}`}. ${pl(s.has, 'person has', 'people have')} it${miss.length ? `, and ${miss.join(', ')} should and ${miss.length === 1 ? 'does' : 'do'} not` : ''}.${s.tools.length ? ` Tools: ${s.tools.map((t) => toolName(m, t)).join(', ')}.` : ''}${s.skills.length ? ` Skills: ${s.skills.join(', ')}.` : ''}`;
}
function readerLine(m: PaneModel, p: PanePerson): string {
  const r = readsOf(m, p)!;
  const wrong = wrongOf(m, p).map((w) => w.says);
  const misses = missedBy(m, p).map((s) => s.name);
  return `- ${p.name} (${p.id}): ${n(r.total)} characters${r.own === null ? ', their own words not counted yet' : ''}. ${piecesSay(piecesOf(m.reads!, r).filter((x) => x.chars))}.${wrong.length ? ` ${wrong.join(', ')}.` : ''}${misses.length ? ` Misses ${misses.join(', ')}.` : ''}`;
}

/** The section of the hub's text: each source, then each person, whoever something is wrong for first. */
export function readsLines({ m, people }: Shown): readonly string[] {
  if (!m.reads) return ['Not read.'];
  const here = people.filter((p) => readsOf(m, p));
  return [
    `${readsSentence(m, here, '')} An agent may start with ${n(m.reads.budget)}, and the middle person has ${n(middle(here.map((p) => readsOf(m, p)!.total)))}.`,
    '',
    ...m.reads.sources.map((s) => sourceLine(m, s)),
    '',
    ...ordered(m, here, { by: 'wrong', down: true }).map((p) => readerLine(m, p)),
    '',
    `One person whole, with where each tool comes from: ${PEOPLE_AT}<id>, and for another agent of theirs ${PEOPLE_AT}<id>/${CHIEF} or ${PEOPLE_AT}<id>/${BUILDER}<name>, and in a space /<agent or chat>/<space>. One source's words: ${SOURCES_AT}<id>.`,
  ];
}
export const readsSays = (x: Shown): string => (x.m.reads ? `${pl(columnSources(x.m.reads).length, 'layer')}, and how long each person's are` : 'not read');

const trendText = (t: Trend, days: readonly string[]): string => `${standSays(t, days)}${failedIn(t) ? `: ${n(failedIn(t))} of ${pl(callsIn(t), 'call')} failed in two weeks` : ''}`;
const pillText = (t: Pill): string => `${t.name}${t.mark === 'taken' ? ' (taken away)' : t.mark === 'fail' ? ` (${t.says})` : t.says ? ` ${t.says}` : ''}`;
const lineText = (l: PersonLine): string => `- ${l.k}: ${l.v}${l.sub ? `. ${l.sub}` : ''}`;
const pieceText = (x: StackPiece): readonly string[] => ['', `### ${x.name}, ${n(x.chars)} characters`, '', x.layer === 'person' ? 'A System or Platform admin opens their own words at the address below.' : x.shut ? 'You may not open this space, so its words stay there.' : (x.text ?? '')];

/** One person by their id, or by their name where it is one person's alone. */
function personOf(m: PaneModel, who: string): PanePerson {
  const said = who.toLowerCase();
  const byId = m.people.find((p) => p.id.toLowerCase() === said);
  if (byId) return byId;
  const named = m.people.filter((p) => p.name.toLowerCase() === said || p.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-') === said);
  if (named.length === 1) return named[0]!;
  if (!named.length && m.names?.some((x) => x.id.toLowerCase() === said || x.name.toLowerCase() === said)) throw notFound(`an agent under that name: an issue tracker mentioned it, and it is not counted; ${NAMES_AT} lists each with how to join it to its person`);
  throw notFound(named.length ? `one person by that name; ${named.map((p) => `${PEOPLE_AT}${p.id}`).join(' or ')}` : 'that person; hub#instructions lists each with their id');
}

async function personThing(ctx: AppContext, reader: Principal, rest: string): Promise<{ address: string; version: string; text: string }> {
  // Held before a name is looked up, so nobody else learns who is here.
  const p = requireRoom(reader, 'people', 'read');
  const [who = '', said = '', ...more] = rest.split('/');
  const at = more.join('/');
  const m = await openPane(ctx, p);
  const person = personOf(m, who);
  const address = `${PEOPLE_AT}${person.id}`;
  if (said === WORDS && !at) {
    const words = await openWords(ctx, p, person.id);
    return thing(`${address}/${WORDS}`, [`# ${person.name}'s own words`, '', ...(words.parts.length ? words.parts.flatMap((x) => ['', `## ${x.title}`, '', x.text]) : ['', 'Nothing yet.'])]);
  }
  const agent = said && said !== 'chat' ? said : undefined;
  const [page, stack] = await Promise.all([personPage(ctx, p, person.id), personReads(ctx, p, person.id, { agent, at: at || undefined })]);
  const called = agent === CHIEF ? 'chief of staff' : agent?.startsWith(BUILDER) ? `builder ${agent.slice(BUILDER.length)}` : 'chat';
  const flags = flagsOf(m, person, page);
  return thing(`${address}${said ? `/${said}` : ''}${at ? `/${at}` : ''}`, [
    `# ${person.name}`,
    '',
    `${factsLine(m, person)}${page.says ? ` ${page.says}` : ''}`,
    ...(flags.length ? ['', '## What is wrong', '', ...flags.map((f) => `- ${f.text}`)] : []),
    '',
    `## What their ${called} starts with`,
    '',
    `${n(stack.total)} of ${n(stack.budget)} characters${at ? `, in ${at}` : ', in no space'}.`,
    '',
    ...sourceRows(m, person, stack, page, agent).map((r) => `- ${r.name}: ${r.sub ? `${r.sub}. ` : ''}${r.off || r.chars === undefined ? '' : `${n(r.chars)} characters. `}${r.tools.length ? `Tools: ${r.tools.map(pillText).join(', ')}. ` : ''}${r.skills ? pl(r.skills, 'skill') : ''}`.trimEnd()),
    '',
    '## Tools',
    '',
    'Each with where it comes from, its uses in 30 days, and how it did in two weeks.',
    '',
    ...toolRows(m, person, page, stack, agent).map((t) => `- ${t.name}: from ${t.from}${t.sub ? `. ${t.sub}` : ''}. ${t.uses === undefined ? 'Its use is not counted' : `${pl(t.uses, 'use')}${t.trend?.length ? `. ${trendText(t.trend, m.lately)}` : ''}`}. ${t.where}.`),
    '',
    '## The words',
    ...stack.parts.flatMap(pieceText),
    '',
    `Their own words: ${address}/${WORDS}, for a System or Platform admin.`,
    ...(
      [
        ['How it is set up', [...page.setup.map(lineText), ...page.copies.map((c) => `- Copy on ${c.machine}: ${c.says}${c.asked ? ', asked to read again' : ''}`)]],
        ['Signed in to', page.signed.map(lineText)],
        [`Acts in ${person.name}'s name`, page.names.map(lineText)],
        [`Where ${person.name} can go`, [...page.places.map(lineText), `- ${page.owns}`]],
      ] as const
    ).flatMap(([title, lines]) => ['', `## ${title}`, '', ...(lines.length ? lines : ['Nothing yet.'])]),
  ]);
}

async function sourceThing(ctx: AppContext, p: Principal, id: string): Promise<{ address: string; version: string; text: string }> {
  requireRoom(p, 'sprout', 'read');
  const m = await openPane(ctx, p);
  const s = m.reads?.sources.find((x) => x.id === id);
  if (!s) throw notFound('that source of instructions; hub#instructions lists each with its id');
  const page = await sourcePage(ctx, p, id);
  return thing(`${SOURCES_AT}${id}`, [`# ${s.name}`, '', sourceLine(m, s).slice(2), ...page.texts.flatMap((t) => ['', `## ${t.name}`, '', ...(t.sub ? [t.sub, ''] : []), t.text ?? ''])]);
}

/** The names a tracker's import left, each with whom it looks like. */
async function namesThing(ctx: AppContext, reader: Principal): Promise<{ address: string; version: string; text: string }> {
  const p = requireRoom(reader, 'people', 'read');
  const { list } = await importedList(ctx, p.orgId);
  return thing(NAMES_AT, [
    '# Names from issue trackers',
    '',
    list.length ? `${pl(list.length, 'name')} an issue tracker mentioned. ${WHY}` : 'No name here came only from an issue tracker.',
    '',
    ...list.map((x) => `- ${x.name} (${x.id}): ${x.from}.${x.like ? ` Looks like ${x.like.displayName ?? x.like.email} (${x.like.id}).` : ''}`),
    ...(list.length ? ['', `Join one to its person: POST ${NAMES_URL}/<id>/join with {"person": "<address or id>"}, for a System or Platform admin.`] : []),
  ]);
}

/** What an address under `hub/` reads: a person, their own words, a source, or the names an import left. */
export function hubUnder(ctx: AppContext, p: Principal, address: string): Promise<{ address: string; version: string; text: string }> {
  if (address.startsWith(PEOPLE_AT) && address.length > PEOPLE_AT.length) return personThing(ctx, p, address.slice(PEOPLE_AT.length));
  if (address.startsWith(SOURCES_AT) && address.length > SOURCES_AT.length) return sourceThing(ctx, p, address.slice(SOURCES_AT.length));
  if (address === NAMES_AT) return namesThing(ctx, p);
  requireRoom(p, 'people', 'read');
  throw notFound(`${address}; under hub are ${PEOPLE_AT}<id>, ${SOURCES_AT}<id>, and ${NAMES_AT}`);
}
