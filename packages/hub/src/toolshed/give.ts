/**
 * Gives tools to people and teams, and takes them back, through the
 * estate's Toolshed (VAN-5048, ORC-0080): Vantage keeps no list of its
 * own. A team the estate's directory keeps is given a tool as that group,
 * so whoever joins it later has the tool too; any other team is given it
 * person by person. The Toolshed judges each press: what an admin may do
 * holds at once, one act of theirs which they can undo from the Control
 * room, and the rest waits for a second yes.
 */
import { audit } from '../audit.ts';
import type { Principal } from '../auth/principal.ts';
import { who } from '../api/common.ts';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { badRequest, conflict, notFound } from '../http.ts';
import { requirePlatform } from '../roles.ts';
import { labelOf, people, teams } from '../shared/facts.ts';
import { appTitles } from '../web/sprout-console/facts.ts';
import { byItself, changeTools, holdingsOf, nameOf, type Holdings, type ToolChange } from './holdings.ts';

/** The most changes one call of the Toolshed takes. */
const MOST = 200;

interface Subject {
  readonly target: string;
  readonly name: string;
  readonly emails: readonly string[];
  /** The directory group a team mirrors. */
  readonly group?: string;
}

export interface GiveAsk {
  /** `user:<id>`, `team:<slug or id>`, or a sign-in address. */
  readonly who: readonly string[];
  readonly give?: readonly string[];
  /** `all` is everything they hold that is given by itself. */
  readonly take?: readonly string[] | 'all';
}

async function subjects(ctx: AppContext, orgId: string, refs: readonly string[]): Promise<readonly Subject[]> {
  const [folk, all] = await Promise.all([people(ctx.db, orgId), teams(ctx.db, orgId)]);
  const everyone = [...folk.byId.values()];
  return refs.map((ref): Subject => {
    if (ref.startsWith('team:')) {
      const key = ref.slice(5);
      const t = all.byId.get(key) ?? all.byId.get(all.bySlug.get(key) ?? '');
      if (!t) throw notFound('that team');
      const emails = everyone.flatMap((u) => (u.email && !u.disabled && (all.ofPerson.get(u.id) ?? []).includes(t.id) ? [u.email.toLowerCase()] : []));
      return { target: `team:${t.id}`, name: t.name, emails, ...(t.externalGroup ? { group: t.externalGroup } : {}) };
    }
    const u = ref.startsWith('user:') ? folk.byId.get(ref.slice(5)) : everyone.find((x) => x.email?.toLowerCase() === ref.toLowerCase());
    if (!u) throw notFound('that person');
    if (!u.email) throw conflict(`${u.displayName ?? u.subject} has no address, and the Toolshed knows people by theirs.`);
    return { target: `user:${u.id}`, name: u.displayName ?? labelOf(u), emails: [u.email.toLowerCase()] };
  });
}

function changesFor(h: Holdings, tool: string, name: string, give: boolean, s: Subject): readonly ToolChange[] {
  const t = h.tools.get(tool);
  if (!t) throw conflict(`${name} is not in the Toolshed. Sprout opens it, so hold it back there.`);
  const parts = t.parts.filter(byItself);
  const each = [...parts.map((p) => ({ tool: p })), ...(t.shelf ? [{ shelf: tool }] : [])];
  if (!each.length) throw conflict(`${name} is installed with its whole pack, so it is not given or taken by itself.`);
  const whom = s.group ? [{ group: s.group, name: s.name }] : s.emails.map((person) => ({ person, name: person }));
  return whom.flatMap((w) => each.map((x): ToolChange => ({ ...w, ...x, give })));
}

const listed = (names: readonly string[]): string => (names.length > 3 ? `${names.length} tools` : names.join(', ').replace(/, ([^,]*)$/, ' and $1'));

/** One subject's tools given, taken, or left waiting for a second yes. */
interface Act {
  readonly s: Subject;
  readonly what: 'tool.give' | 'tool.take' | 'tool.ask';
  readonly tools: readonly string[];
}

export async function giveTools(ctx: AppContext, p: Principal, ask: GiveAsk): Promise<{ readonly message: string }> {
  requirePlatform(p);
  const [whom, folk, title] = await Promise.all([subjects(ctx, p.orgId, ask.who), people(ctx.db, p.orgId), appTitles(ctx.db, p.orgId)]);
  const by = folk.byId.get(p.userId)?.email;
  if (!by) throw conflict('You have no address here, and the Toolshed keeps who made each change by theirs.');
  const read = await holdingsOf(ctx, p.orgId, [...folk.byId.values()].flatMap((u) => (u.email ? [u.email] : [])));
  if (read.state === 'off') throw conflict('This hub reads no Toolshed, so it cannot give or take a tool.');
  if (read.state === 'failed') throw conflict(`The Toolshed could not be read. ${read.error}`);
  const { holds } = read;
  const asked: Act[] = [];
  const changes: ToolChange[] = [];
  for (const s of whom) {
    const theirs = s.emails.length === 1 ? holds.people.get(s.emails[0]!)?.tools : undefined;
    const all = [...(theirs?.keys() ?? [])].filter((id) => holds.tools.get(id)?.shelf || holds.tools.get(id)?.parts.some(byItself));
    for (const [what, tools] of [['tool.give', ask.give ?? []], ['tool.take', ask.take === 'all' ? all : (ask.take ?? [])]] as const) {
      const ids = [...new Set(tools.map((t) => t.toLowerCase()))];
      if (!ids.length) continue;
      for (const id of ids) changes.push(...changesFor(holds, id, title(id), what === 'tool.give', s));
      asked.push({ s, what, tools: ids });
    }
  }
  if (!changes.length) throw badRequest(ask.take === 'all' ? 'They hold nothing the Toolshed can take back.' : 'Say which tools, and who they are for.');
  if (changes.length > MOST) throw conflict(`That is ${changes.length} changes at once, and the Toolshed takes ${MOST}. Pick fewer people or tools.`);
  const done = await changeTools(ctx, p.orgId, { changes, people: whom.flatMap((s) => s.emails), by, why: 'Changed from the Control room of the Vantage hub' });
  const waits = (s: Subject, id: string): boolean => !!done.asked?.changes.some((c) => nameOf(c.tool ?? c.shelf ?? '') === id && (s.group ? c.group === s.group : !!c.person && s.emails.includes(c.person.toLowerCase())));
  const acts = asked.flatMap((a): Act[] => {
    if (a.what === 'tool.take') return [a];
    const held = a.tools.filter((t) => !waits(a.s, t));
    const wait = a.tools.filter((t) => waits(a.s, t));
    return [...(held.length ? [{ ...a, tools: held }] : []), ...(wait.length ? [{ ...a, what: 'tool.ask' as const, tools: wait }] : [])];
  });
  const refused = done.asked?.state === 'failed';
  for (const a of acts) if (a.what === 'tool.ask' ? !refused : done.changed) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: a.what, surface: p.surface, target: a.s.target, details: { tools: a.tools, names: a.tools.map(title) } });
  const said = acts.map((a) => {
    const tools = listed(a.tools.map(title));
    if (a.what === 'tool.give') return `${a.s.name} has ${tools} now.`;
    if (a.what === 'tool.take') return `${a.s.name} no longer has ${tools}.`;
    return refused ? `${a.s.name} was not given ${tools}: it needs a second yes, and nobody could be asked. ${done.asked?.note ?? ''}`.trim() : `${tools} for ${a.s.name} ${a.tools.length === 1 ? 'waits' : 'wait'} for a second yes.`;
  });
  return { message: [...said.slice(0, 3), ...(said.length > 3 ? [`And ${said.length - 3} more.`] : []), ...(refused ? [] : (done.asked?.reasons ?? [])), ...computers(done.laptop.map(nameOf), acts, title)].join(' ') };
}

/** What a computer that does not follow a change by itself yet still holds, or still lacks. */
function computers(behind: readonly string[], acts: readonly Act[], title: (id: string) => string): string[] {
  const of = (what: Act['what']): string[] => [...new Set(acts.filter((a) => a.what === what).flatMap((a) => a.tools).filter((t) => behind.includes(t)))].map(title);
  const [given, taken] = [of('tool.give'), of('tool.take')];
  return [
    ...(given.length ? [`Their computer does not get ${given.length === 1 ? 'it' : 'them'} by itself yet, so ${listed(given)} ${given.length === 1 ? 'is' : 'are'} in Sprout alone.`] : []),
    ...(taken.length ? [`${listed(taken)} ${taken.length === 1 ? 'stays' : 'stay'} on their computer, which does not follow a change by itself yet.`] : []),
  ];
}

/** Puts back what one give or take changed. */
export async function undoTools(ctx: AppContext, p: Principal, id: string): Promise<{ readonly message: string }> {
  requirePlatform(p);
  const act = await maybe<{ what: string; target: string; details: { readonly tools?: unknown } }>(ctx.db, "select what, target, details from audit where org_id = $1 and id = $2 and what in ('tool.give', 'tool.take')", [p.orgId, id]);
  const tools = Array.isArray(act?.details.tools) ? act.details.tools.filter((t): t is string => typeof t === 'string') : [];
  if (!act || !tools.length) throw notFound('that change');
  return giveTools(ctx, p, { who: [act.target], ...(act.what === 'tool.give' ? { take: tools } : { give: tools }) });
}
