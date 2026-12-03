/**
 * The Room's page (room.ts reads its model): the space's header with who is
 * in it, its goals for the year with their progress, the work by class as one bar, then who holds what now, one row per
 * person and per agent, and under it what is next, what was decided
 * lately, and the space's newest documents. Every key is a chip that links
 * to its thing; the boards by state are one switch away.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { Row } from '../tracking/read.ts';
import type { Decision } from '../decisions/types.ts';
import type { HomeDocument } from './home-data.ts';
import type { DocumentForm } from '../documents/form.ts';
import { recordUrl } from '../decisions/read.ts';
import { calendarDay } from '../day.ts';
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { ring, seal } from './marks.ts';
import { nameOf } from './people.ts';
import { agentFace, keyChip, pageHeader, personFace, segmented } from './grammar.ts';
import { itemUrl } from './work-views.ts';
import { plural } from './library.ts';
import { CLASSES, DECIDED_DAYS, type RoomAway, type RoomMember, type RoomModel } from './room.ts';
import { money, runHref } from './floor-card.ts';
import { tookText } from '../tracking/runs-text.ts';
import type { GoalRow, GoalsView } from '../tracking/goals-view.ts';
import { rollupParts } from '../tracking/goal-parts.ts';
import { progressBar } from './goal-view.ts';

/** An agent that holds nothing here: where it works now, its last step, how long, and what it spent, from the Floor. */
function awayRow(a: RoomAway, now: number, names: ReadonlyMap<string, string>): string {
  const r = a.run;
  const item = r.item!;
  const took = tookText(now - Date.parse(r.started));
  const parts = [r.last ? escapeHtml(r.last.what) : '', escapeHtml(took), r.spend ? escapeHtml(money(r.spend.amount, r.spend.currency)) : ''].filter(Boolean).join(', ');
  return `<div class="rm-row"><div class="rm-who">${agentFace(a.agent, r.live, 'lg')}<div><b>${escapeHtml(a.agent)}</b><span>Agent for ${escapeHtml(nameOf(a.for))}.</span>${r.live ? '<span class="rm-live">Working now</span>' : ''}</div></div><p class="rm-away">Holds nothing here. Working ${keyChip(item.key, itemUrl(item.workspace, item.key), { title: item.title, mark: { ring: item.class } })} in ${escapeHtml(names.get(item.workspace) ?? item.workspace)}${parts ? `: ${parts}` : ''}. <a href="${escapeHtml(runHref(r.id))}">Open its run</a></p></div>`;
}

/** How many of a member's items the Room shows before it sends the reader to the board. */
const SHOWN = 4;

const CLASS_WORD: Record<(typeof CLASSES)[number], string> = { 'not-started': 'not started', 'in-progress': 'in progress', done: 'done', parked: 'parked' };

export interface RoomPage {
  readonly ws: AccessibleWorkspace;
  readonly name: string;
  readonly room: RoomModel;
  /** The year's goals, when the space keeps a goal kind (VAN-3085). */
  readonly goals?: GoalsView;
  readonly docs: readonly HomeDocument[];
  /** The line under the title: "Program in Platform". */
  readonly where?: string;
  /** The reader's own names, so their row says "You". */
  readonly me: readonly string[];
  /** The kinds the space holds, for the switch to their boards. */
  readonly hasWork: boolean;
  readonly docsTotal: number;
  /** What sits above the header: a banner for a visiting admin, a mirror's lock line. */
  readonly above?: string;
  /** Pills for its level and the reader's access, and a mirror's source line, under the title. */
  readonly badges?: string;
  /** What the space is about: its scope's and program's profiles, under the lanes. */
  readonly about?: string;
  readonly now?: number;
  /** Each space the reader may open by slug, for where an agent works now. */
  readonly spaceNames?: ReadonlyMap<string, string>;
}

const base = (ws: AccessibleWorkspace): string => `/w/${encodeURIComponent(ws.slug)}`;

/** The work by class as one bar, with a legend that adds up to the total. */
function bar(r: RoomModel): string {
  if (!r.total) return '';
  const parts = CLASSES.map((c) => [c, r.counts[c] ?? 0] as const).filter(([, n]) => n);
  const label = parts.map(([c, n]) => `${n} ${CLASS_WORD[c]}`).join(', ');
  return `<div class="rm-bar"><div class="rm-strip" role="img" aria-label="${escapeHtml(`${plural(r.total, 'item')}: ${label}`)}">${parts.map(([c, n]) => `<i class="${c}" style="flex:${n}"></i>`).join('')}</div><p class="rm-legend">${parts.map(([c, n]) => `<span>${ring(c)}${n} ${CLASS_WORD[c]}</span>`).join('')}</p></div>`;
}

/** How many top goals the Room shows before it sends the reader to the goals page. */
const GOALS_SHOWN = 8;

/** A goal as the Room's card reads it: a workspace's top goal, or one of a person's goals in any workspace (VAN-3108). */
type GoalCard = Pick<GoalRow, 'key' | 'title' | 'state' | 'class' | 'weight' | 'goal'> & { readonly workspace?: string; readonly children?: GoalRow['children']; readonly above?: string };

/** One top goal as a card: its ring, key, review weight, title, progress, and where its parent sits when that is another space's goal. */
function goalCard(g: GoalCard, ws: string): string {
  const href = itemUrl(g.workspace ?? ws, g.key);
  const weight = g.weight !== undefined ? `<span class="rm-size" title="Its owner's review weight">${g.weight}%</span>` : '';
  const kids = g.children?.length ? `<span class="rm-line">${plural(g.children.length, 'goal')} under it</span>` : g.above ? `<span class="rm-line">Part of ${escapeHtml(g.above)}</span>` : g.workspace && g.workspace !== ws ? `<span class="rm-line">In ${escapeHtml(g.workspace)}</span>` : '';
  return `<article class="rm-card"><div class="rm-ch">${ring(g.class)}${keyChip(g.key, href, { title: g.title, mark: { ring: g.class } })}${weight}</div><a class="rm-t" href="${escapeHtml(href)}">${escapeHtml(g.title)}</a>${progressBar(g.goal, g.key)}${kids}</article>`;
}

/**
 * The year's goals, then the heaviest as cards. On a personal space they
 * are its owner's goals in every workspace, together by their review
 * weights (VAN-3108); on a team space, its own, together as equals, since
 * each owner's review weights sum on their own.
 */
function goalsPanel(v: GoalsView, ws: AccessibleWorkspace): string {
  const page = (y: number): string => `${base(ws)}/goals?year=${y}`;
  const cards: readonly GoalCard[] = v.person ? [...v.person.department, ...v.person.personal] : v.goals;
  const live = cards.filter((g) => g.state !== 'dropped');
  const all = rollupParts(live.map((g) => ({ ...(v.person ? { weight: g.weight } : {}), ...(g.goal.attributed !== undefined ? { attributed: g.goal.attributed } : {}), attested: g.goal.attested })));
  const head = `<h2 id="rm-goals">${v.person ? 'My goals' : 'Goals'} for ${v.year}<span class="ct">${cards.length}</span><a class="rm-all" href="${escapeHtml(page(v.year))}">All goals</a>${v.years.includes(v.year + 1) ? `<a class="rm-all rm-next-year" href="${escapeHtml(page(v.year + 1))}">${v.year + 1} goals</a>` : ''}</h2>`;
  if (!cards.length) return `<section class="rm-goals" aria-labelledby="rm-goals">${head}<p class="rm-none">No goals for ${v.year} yet.</p></section>`;
  const sum = live.length ? `<p class="rm-gsum">${progressBar(all ?? { attested: 0 }, `Goals for ${v.year}`)}<span>overall</span></p>` : '';
  const rest = cards.length > GOALS_SHOWN ? `<a class="btn sm rm-more" href="${escapeHtml(page(v.year))}">${cards.length - GOALS_SHOWN} more</a>` : '';
  return `<section class="rm-goals" aria-labelledby="rm-goals">${head}${sum}<div class="rm-cards rm-gcards">${cards.slice(0, GOALS_SHOWN).map((g) => goalCard(g, ws.slug)).join('')}${rest}</div></section>`;
}

/** One held item as a card: its ring, key, size, and title, and for an agent's run, its step. */
function card(r: Row, agent: boolean): string {
  const size = typeof r.labels['size'] === 'string' ? `<span class="rm-size">${escapeHtml(r.labels['size'])}</span>` : '';
  const line = agent && r.run ? `<span class="rm-line">${escapeHtml(r.beats ? 'Working now' : 'Agent paused')}</span>` : r.state ? `<span class="rm-line">${escapeHtml(r.state)}</span>` : '';
  return `<article class="rm-card"><div class="rm-ch">${ring(r.class)}${keyChip(r.key, itemUrl(r.workspace, r.key), { title: r.title, mark: { ring: r.class } })}${size}</div><a class="rm-t" href="${escapeHtml(itemUrl(r.workspace, r.key))}">${escapeHtml(r.title)}</a>${line}</article>`;
}

/** One member's row: who, what they are here, and the cards of what they hold. */
function memberRow(m: RoomMember, mine: boolean, work: string): string {
  const name = m.kind === 'agent' ? m.who : nameOf(m.who);
  const face = m.kind === 'agent' ? agentFace(m.who, !!m.live, 'lg') : personFace(m.who, 'lg');
  const held = plural(m.held.length, 'item');
  const line = m.kind === 'agent' ? `Agent for ${escapeHtml(nameOf(m.for ?? 'a person'))}. Working on ${held}.` : `${mine ? 'You are working on' : 'Working on'} ${held}.`;
  const live = m.kind === 'agent' && m.live ? '<span class="rm-live">Working now</span>' : '';
  const rest = m.held.length > SHOWN ? `<a class="btn sm rm-more" href="${escapeHtml(work)}">${m.held.length - SHOWN} more on the board</a>` : '';
  return `<div class="rm-row"><div class="rm-who">${face}<div><b>${escapeHtml(name)}${mine ? ' <span class="rm-you">You</span>' : ''}</b><span>${line}</span>${live}</div></div><div class="rm-cards">${m.held.slice(0, SHOWN).map((r) => card(r, m.kind === 'agent')).join('')}${rest}</div></div>`;
}

function itemLine(r: Row): string {
  const size = typeof r.labels['size'] === 'string' ? `<span class="rm-size">${escapeHtml(r.labels['size'])}</span>` : '';
  return `<li>${ring(r.class)}${keyChip(r.key, itemUrl(r.workspace, r.key), { title: r.title, mark: { ring: r.class } })}<a href="${escapeHtml(itemUrl(r.workspace, r.key))}">${escapeHtml(r.title)}</a>${size}</li>`;
}

function recordLine(d: Decision): string {
  const on = d.decidedOn ?? d.updatedOn;
  return `<li>${seal(d.status)}${keyChip(d.ref, recordUrl(d.workspace, d.ref), { title: d.title, mark: { seal: d.status } })}<a href="${escapeHtml(recordUrl(d.workspace, d.ref))}">${escapeHtml(d.title)}</a><time datetime="${escapeHtml(on)}">${escapeHtml(calendarDay(on))}</time></li>`;
}

const FORM_ICON: Record<DocumentForm, IconName> = { diagram: 'diagram', pages: 'book', deck: 'play', roadmap: 'road', kind: 'road', style: 'gear' };
const FORM_WORD: Record<DocumentForm, string> = { diagram: 'Diagram', pages: 'Pages', deck: 'Deck', roadmap: 'Roadmap', kind: 'Work type', style: 'Style' };

function docLine(slug: string, d: HomeDocument): string {
  return `<li><span class="rm-ico">${ico(FORM_ICON[d.form], 14)}</span><a href="/w/${slug}/${encodeURIComponent(d.slug)}">${escapeHtml(d.name)}</a><span class="rm-m">${FORM_WORD[d.form]}</span></li>`;
}

/** A titled list with its count, the link to all of it, and what it says when it is empty. */
function lane(id: string, title: string, count: number, rows: readonly string[], all: { href: string; text: string } | undefined, none: string): string {
  const more = all ? `<a class="rm-all" href="${escapeHtml(all.href)}">${escapeHtml(all.text)}</a>` : '';
  return `<section class="rm-lane" aria-labelledby="${id}"><h2 id="${id}">${escapeHtml(title)}<span class="ct">${count}</span>${more}</h2>${rows.length ? `<ul>${rows.join('')}</ul>` : `<p class="rm-none">${none}</p>`}</section>`;
}

export function roomHtml(m: RoomPage): string {
  const r = m.room;
  const slug = encodeURIComponent(m.ws.slug);
  const work = `${base(m.ws)}?tab=work`;
  const people = r.members.filter((x) => x.kind === 'person');
  const agents = r.members.filter((x) => x.kind === 'agent');
  const faces = r.members.slice(0, 8).map((x) => (x.kind === 'agent' ? agentFace(x.who, !!x.live, 'sm') : personFace(x.who, 'sm'))).join('');
  const who = r.members.length ? `<span class="rm-faces">${faces}</span>${escapeHtml([people.length ? plural(people.length, 'person', 'people') : '', agents.length ? plural(agents.length, 'agent') : ''].filter(Boolean).join(', '))} at work` : '';
  const head = pageHeader({ tile: { form: 'space', name: m.name, slug: m.ws.slug }, title: m.name, large: true, sub: [m.where ? escapeHtml(m.where) : '', who, m.badges ?? ''] });
  const views = m.hasWork ? `<div class="rm-views">${segmented('View', [{ label: 'Room', icon: 'layers', href: base(m.ws), pressed: true }, { label: 'Boards', icon: 'board', href: work }])}</div>` : '';
  const mine = new Set(m.me.map((x) => x.toLowerCase()));
  const isMe = (x: RoomMember): boolean => x.kind === 'person' && mine.has(x.who.toLowerCase());
  const rows = `${r.members.map((x) => memberRow(x, isMe(x), work)).join('')}${r.away.map((a) => awayRow(a, m.now ?? Date.now(), m.spaceNames ?? new Map())).join('')}`;
  const holds = m.hasWork
    ? `<section class="rm-holds" aria-labelledby="rm-h"><h2 id="rm-h">Who is working on what<span class="rm-by">by person and agent</span></h2>${rows ? `<div class="rm-grid">${rows}</div>` : '<p class="rm-none">Nobody is working on anything here now. Open work is under Up next.</p>'}${r.heldTotal > r.members.reduce((n, x) => n + x.held.length, 0) ? `<p class="rm-none">Showing the newest. <a href="${escapeHtml(work)}">The board</a> shows all.</p>` : ''}</section>`
    : '';
  const next = m.hasWork ? lane('rm-next', 'Up next', r.nextTotal, r.next.map(itemLine), r.nextTotal > r.next.length ? { href: work, text: `All ${r.nextTotal}` } : undefined, 'Nothing is waiting to be picked up.') : '';
  const decided = lane('rm-dec', 'Decided lately', r.decidedTotal, r.decided.map(recordLine), { href: `${base(m.ws)}/records`, text: r.proposed ? `${plural(r.proposed, 'record')} proposed` : 'All records' }, `Nothing accepted in the last ${DECIDED_DAYS} days.`);
  const docs = lane('rm-docs', 'Docs', m.docsTotal, m.docs.slice(0, 6).map((d) => docLine(slug, d)), m.docsTotal ? { href: `/library?space=${slug}`, text: 'All docs' } : undefined, 'No documents yet. Your agent can make one, or click New.');
  return `<div class="room">${m.above ?? ''}${head}${views}${m.goals ? goalsPanel(m.goals, m.ws) : ''}${bar(r)}${holds}<div class="rm-lanes">${next}${decided}${docs}</div>${m.about ? `<section class="rm-about" aria-label="About this space">${m.about}</section>` : ''}</div>`;
}
