/**
 * What a page of the organization's guide can be about (VAN-5098): an agent
 * or a tool people have here, named on the page as `agent:weekly-status` or
 * `tool:mail`. Who has each is read from the grants, the installs, and the
 * switches the hub already keeps, so nobody lists a page's readers, and an
 * agent a reader was not given is never shown to them. What an agent says
 * of itself is its door: when it changes, its page may be out of date.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { isOn, liveInstalls, type Install } from '../jobs/install.ts';
import { switches } from '../live/switches.ts';
import { openTo, personas } from '../sprout/personas.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { givenMe, givenTo } from '../templates/access.ts';
import { agentTemplates, served, type AgentTemplate, type Facts } from '../templates/store.ts';
import { usableTemplates } from '../templates/usable.ts';
import { holding } from '../toolshed/packs.ts';
import type { CoveredFeature } from './seen.ts';
import { listed } from './cron-words.ts';
import { ASKED, namesIn, touchOf, usesOf, versionOf, whenOf } from './subject-words.ts';

const SUBJECT = /^(agent|tool|persona|pack):\S+$/;
/** Whether a page's feature is an agent, a tool, or a group of people, and no feature of a program. */
export const isSubject = (feature: string): boolean => SUBJECT.test(feature);
export const isAgent = (feature: string): boolean => feature.startsWith('agent:');
export const isTool = (feature: string): boolean => feature.startsWith('tool:');
/** A group of people a page is for, which is nothing the page is about. */
export const isGroup = (feature: string): boolean => /^(persona|pack):/.test(feature);

/** The web is a tool Sprout has of its own, with no template. */
const WEB = 'tool:web';

/** An agent or a tool as one reader has it. */
export interface Held {
  readonly id: string;
  readonly title: string;
  /** They have it, or it is theirs to turn on. */
  readonly state: 'have' | 'may';
  /** What it says of itself; none for the web, which has no template. */
  readonly facts?: readonly { readonly name: string; readonly says: string }[];
  /** Who answers for its template. */
  readonly owner?: string;
  /** The installs of it that reach this reader, whose last run is theirs to read. */
  readonly installs: readonly Install[];
}

const idOf = (t: Pick<AgentTemplate, 'name'>, facts: Pick<Facts, 'runs'>): string => `${facts.runs === 'live' ? 'tool' : 'agent'}:${t.name}`;
const namedIn = (all: readonly AgentTemplate[]): Map<string, string> => new Map([['vantage', 'Vantage'], ...all.map((t) => [t.name, t.title] as const)]);
/** The copy of a template that serves people: a switched tool at the version the runtime runs, and any other as approved. */
const copyOf = (t: AgentTemplate) => (t.now?.facts.runs === 'live' && t.now.facts.covers === 'personal' ? t.now : t.approved);
const first = (...at: readonly (string | null | undefined)[]): string | undefined => at.filter((x): x is string => !!x).sort()[0];

/** What a template says of itself, one line a thing, so a change to it can be named. */
function doorsOf(facts: Facts, named: ReadonlyMap<string, string>): string[] {
  return [...usesOf(facts, named).map((x) => `uses: ${x}`), ...[...namesIn(facts.repositories), ...facts.reach.split(',').map((x) => x.trim()).filter(Boolean)].map((x) => `reaches: ${x}`), ...(facts.fence ? [`fence: ${facts.fence}`] : [])].sort();
}

/** Every agent and tool someone in the organization has now, as a guide's coverage reads a feature. */
export async function orgSubjects(ctx: Pick<AppContext, 'db'>, orgId: string): Promise<CoveredFeature[]> {
  const [all, given, installs, on, sprout] = await Promise.all([agentTemplates(ctx.db, orgId), givenTo(ctx.db, orgId), liveInstalls(ctx.db, orgId), switches(ctx.db, orgId), sproutSettings(ctx.db, orgId)]);
  const named = namedIn(all);
  const out: CoveredFeature[] = [];
  for (const t of all) {
    const copy = copyOf(t);
    if (!t.offered || !copy || t.name === sprout.hostTemplate) continue;
    const facts = copy.facts;
    const switched = on.find((s) => s.template === t.name && s.on);
    const live = installs.filter((i) => i.template === t.name && (i.mode === 'personal' ? i.people.some((x) => x.on) : isOn(i)));
    const since = !facts.runs ? (given.has(t.name) ? t.approved?.at : undefined) : first(switched?.at, ...live.flatMap((i) => (i.mode === 'personal' ? i.people.map((x) => (x.on ? x.at : null)) : [i.onAt])));
    if (!since) continue;
    const id = idOf(t, facts);
    out.push({ id, key: id, title: t.title, domain: isTool(id) ? 'Tools' : 'Agents', status: 'released', since, doors: doorsOf(facts, named), version: copy.version });
  }
  if (sprout.web.on) out.push({ id: WEB, key: WEB, title: 'Web', domain: 'Tools', status: 'released', doors: ['uses: the web'] });
  return out.sort((a, b) => a.domain.localeCompare(b.domain) || a.title.localeCompare(b.title));
}

/** Every agent and tool one reader has, or may turn on, by its id. */
export async function heldBy(ctx: AppContext, p: Principal): Promise<Map<string, Held>> {
  const db = { db: ctx.dbRead };
  const [all, usable, given, installs, on, sprout, mine] = await Promise.all([agentTemplates(db.db, p.orgId), usableTemplates(ctx, p), givenMe(db.db, p), liveInstalls(db.db, p.orgId), switches(db.db, p.orgId), sproutSettings(db.db, p.orgId), memberWorkspaces(db.db, p)]);
  const named = namedIn(all);
  const talk = new Set(usable.map((t) => t.name));
  const spaces = new Map(mine.map((w) => [w.id, w]));
  const out = new Map<string, Held>();
  for (const t of all) {
    const copy = copyOf(t);
    if (!t.offered || t.name === sprout.hostTemplate) continue;
    if (!copy) continue;
    const { facts, version } = copy;
    const own = installs.filter((i) => i.template === t.name && (i.mode === 'personal' ? i.people.some((x) => x.user === p.userId) : isOn(i) && spaces.has(i.workspaceId)));
    const has = own.filter((i) => i.mode !== 'personal' || isOn(i, p.userId));
    // Whoever runs agents may talk to every one of them; the guide tells them of the ones they were given.
    const conversation = !facts.runs && given.has(t.name) && talk.has(t.name);
    const switched = on.some((s) => s.template === t.name && s.on);
    if (!conversation && !switched && !own.length) continue;
    // An install a person has runs only where the runtime serves its copy.
    if (!conversation && !switched && served(t, t.name).why) continue;
    const id = idOf(t, facts);
    const at = has[0] ?? own[0];
    const values = at?.mode === 'personal' ? at.people.find((x) => x.user === p.userId)?.values : at?.values;
    const uses = usesOf(facts, named);
    out.set(id, {
      id,
      title: t.title,
      state: conversation || switched || has.length ? 'have' : 'may',
      facts: [
        { name: 'Works', says: isTool(id) ? 'When you ask Sprout' : at ? whenOf(at.trigger, at.options, values) : ASKED },
        ...(uses.length ? [{ name: 'Uses', says: listed(uses) }] : []),
        { name: 'Can touch', says: touchOf(facts, at?.fence === 'own', !!at && at.mode !== 'live' && at.acts === 'suggest') },
        { name: 'Version', says: versionOf(version, facts.tested) },
      ],
      ...(facts.owner ? { owner: facts.owner } : {}),
      installs: has,
    });
  }
  if (sprout.web.on) out.set(WEB, { id: WEB, title: 'Web', state: 'have', installs: [] });
  return out;
}

/** The groups of people pages name, a persona or a pack, that the reader is in. The Toolshed is asked only where a page names a pack. */
async function groupsOf(ctx: AppContext, p: Principal, named: ReadonlySet<string>): Promise<Set<string>> {
  const ids = [...named];
  const out = new Set<string>();
  if (ids.some((x) => x.startsWith('persona:'))) {
    const [rows, mine] = await Promise.all([personas(ctx.dbRead, p.orgId), memberWorkspaces(ctx.dbRead, p)]);
    const spaces = new Set(mine.map((w) => w.id));
    for (const row of rows) if (openTo(row, spaces)) out.add(`persona:${row.name}`);
  }
  const email = ids.some((x) => x.startsWith('pack:')) ? (await maybe<{ email: string | null }>(ctx.dbRead, 'select email from users where id = $1', [p.userId]))?.email : undefined;
  if (email) {
    const held = await holding(ctx.config, email, ctx.fetch);
    if (held && 'on' in held) for (const o of held.on) for (const k of o.packs) out.add(`pack:${k.pack}`);
  }
  return out;
}

/** Whether a reader sees each page, by the subjects the pages name: a page of none is everyone's, and any other is theirs who has one of them. */
export async function shownTo(ctx: AppContext, p: Principal, held: ReadonlyMap<string, Held>, pages: Iterable<{ readonly features: readonly string[] }>): Promise<(page: { readonly features: readonly string[] }) => boolean> {
  const named = new Set([...pages].flatMap((x) => x.features));
  const groups = await groupsOf(ctx, p, named);
  return (page) => {
    const about = page.features.filter(isSubject);
    return !about.length || about.some((x) => held.has(x) || groups.has(x));
  };
}
