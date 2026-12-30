/**
 * Gives tools to people and teams, and takes them back, through the
 * estate's Toolshed (VAN-5048, ORC-0080): Vantage keeps no list of its
 * own. A team the estate's directory keeps is given a tool as that group,
 * so whoever joins it later has the tool too; any other team is given it
 * person by person. Each change is one act of the admin's, which they can
 * undo from the Control room.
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
import { changeTools, forAPerson, holdingsOf, type Asked, type Holdings, type ToolChange } from './holdings.ts';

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
  /** `all` is everything they hold that a person can be given. */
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
  const parts = s.group ? t.parts : t.parts.filter(forAPerson);
  const each = [...parts.map((p) => ({ tool: p })), ...(t.shelf ? [{ shelf: tool }] : [])];
  if (!each.length) throw conflict(`${name} is a program, which comes with a pack. Give it to a team the directory keeps, or change its pack in the Toolshed.`);
  const whom = s.group ? [{ group: s.group, name: s.name }] : s.emails.map((person) => ({ person, name: person }));
  return whom.flatMap((w) => each.map((x): ToolChange => ({ ...w, ...x, give })));
}

const listed = (names: readonly string[]): string => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

export async function giveTools(ctx: AppContext, p: Principal, ask: GiveAsk): Promise<{ readonly message: string }> {
  requirePlatform(p);
  const [whom, folk, title] = await Promise.all([subjects(ctx, p.orgId, ask.who), people(ctx.db, p.orgId), appTitles(ctx.db, p.orgId)]);
  const read = await holdingsOf(ctx, [...folk.byId.values()].flatMap((u) => (u.email ? [u.email] : [])));
  if (read.state === 'off') throw conflict('This hub reads no Toolshed, so it cannot give or take a tool.');
  if (read.state === 'failed') throw conflict(`The Toolshed could not be read. ${read.error}`);
  const { holds } = read;
  if (!holds.changes) throw conflict('The Toolshed has nowhere to write a change, so change it there.');
  const asked: Asked[] = [];
  const acts: { readonly s: Subject; readonly what: 'tool.give' | 'tool.take'; readonly tools: readonly string[] }[] = [];
  for (const s of whom) {
    const theirs = s.emails.length === 1 ? holds.people.get(s.emails[0]!)?.tools : undefined;
    const all = [...(theirs?.keys() ?? [])].filter((id) => theirs!.get(id)!.sprout && holds.tools.has(id));
    for (const [what, tools] of [['tool.give', ask.give ?? []], ['tool.take', ask.take === 'all' ? all : (ask.take ?? [])]] as const) {
      const ids = [...new Set(tools.map((t) => t.toLowerCase()))];
      if (!ids.length) continue;
      for (const id of ids) asked.push({ tool: id, give: what === 'tool.give', people: s.emails, changes: changesFor(holds, id, title(id), what === 'tool.give', s) });
      acts.push({ s, what, tools: ids });
    }
  }
  const n = asked.reduce((t, a) => t + a.changes.length, 0);
  if (!n) throw badRequest(ask.take === 'all' ? 'They hold nothing the Toolshed can take back.' : 'Say which tools, and who they are for.');
  if (n > MOST) throw conflict(`That is ${n} changes at once, and the Toolshed takes ${MOST}. Pick fewer people or tools.`);
  const done = await changeTools(ctx, asked, 'Changed from the Control room of the Vantage hub');
  for (const a of acts) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: who(p), what: a.what, surface: p.surface, target: a.s.target, details: { tools: a.tools, names: a.tools.map(title) } });
  const kept = [...new Set(done.laptop.map((t) => title(t.slice(t.indexOf('/') + 1).toLowerCase())))];
  const said = acts.map((a) => (a.what === 'tool.give' ? `${a.s.name} has ${listed(a.tools.map(title))} now.` : `${a.s.name} no longer has ${a.tools.length > 3 ? `${a.tools.length} tools` : listed(a.tools.map(title))}.`));
  return { message: `${said.slice(0, 3).join(' ')}${said.length > 3 ? ` And ${said.length - 3} more.` : ''}${kept.length ? ` ${listed(kept)} ${kept.length === 1 ? 'stays' : 'stay'} on their computer until ${kept.length === 1 ? 'its pack goes' : 'their packs go'}.` : ''}` };
}

/** Puts back what one give or take changed. */
export async function undoTools(ctx: AppContext, p: Principal, id: string): Promise<{ readonly message: string }> {
  requirePlatform(p);
  const act = await maybe<{ what: string; target: string; details: { readonly tools?: unknown } }>(ctx.db, "select what, target, details from audit where org_id = $1 and id = $2 and what in ('tool.give', 'tool.take')", [p.orgId, id]);
  const tools = Array.isArray(act?.details.tools) ? act.details.tools.filter((t): t is string => typeof t === 'string') : [];
  if (!act || !tools.length) throw notFound('that change');
  return giveTools(ctx, p, { who: [act.target], ...(act.what === 'tool.give' ? { take: tools } : { give: tools }) });
}
