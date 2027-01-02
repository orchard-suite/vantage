/**
 * What a person's and a tool's sheet hold past the Control room's own
 * model (VAN-5048): each act on them, as far as the roles table lets the
 * reader act (VAN-2034), and the facts only a sheet shows. The page draws
 * the rest of a sheet from what it has already.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { maybe } from '../../db/db.ts';
import { notFound } from '../../http.ts';
import { can, overrides } from '../../roles.ts';
import { orgLimits, personLimits } from '../../revise/limits.ts';
import { reachOf } from '../../governance/access.ts';
import { people } from '../../shared/facts.ts';
import { WEB_APP } from '../../sprout/watch/act-name.ts';
import { everybodyHolds, givable } from '../../toolshed/holdings.ts';
import { reportsTo } from '../../admin-desk/desk.ts';
import { toldOf } from '../../admin-desk/report.ts';
import { adminFootprint } from '../admin-data.ts';
import type { AdminCall } from '../admin-flows.ts';
import { adminPersonModel } from '../admin-person.ts';
import { wsAdminHref } from '../admin-view.ts';
import { peopleFacts } from '../people-data.ts';
import { holdsOf, personFacts } from '../people-room.ts';
import { sproutHref } from '../sprout-paths.ts';
import { appRows } from '../sprout-console/apps.ts';
import { link, when, type Act, type Field } from '../sprout-console/blocks.ts';
import { askActs } from '../sprout-console/limits.ts';
import { API, at, roster, toggle } from '../sprout-console/page-kit.ts';
import { CONNECT } from './needs.ts';
import type { Sheet, SheetAct, SheetRow } from './shape.ts';
import { waysInto } from './ways.ts';

/** Gives and takes tools. */
export const TOOLS_URL = '/api/v1/admin/tools';

const call = (c: AdminCall): Act => ({ kind: 'call', label: c.label, method: c.method as 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: c.url, ...(c.body ? { body: c.body } : {}), ...(c.confirm ? { confirm: c.confirm } : {}) });
const menu = (label: string, items: readonly Act[]): readonly SheetAct[] => (items.length ? [{ kind: 'menu', label, items }] : []);
const dollars = (n: number | null): string => (n === null ? 'No limit' : `$${n.toLocaleString('en-US')}`);

async function limitForm(ctx: AppContext, p: Principal, id: string): Promise<Act> {
  const [all, own] = await Promise.all([orgLimits(ctx.dbRead, ctx.config, p.orgId), personLimits(ctx.dbRead, p.orgId)]);
  const mine = own.find((x) => x.userId === id);
  const box = (field: 'daily' | 'monthly', label: string, value: number | null | undefined, everyone: number | null): Field => ({ kind: 'number', id: field, label, unit: 'dollars', min: 1, none: true, hint: `${dollars(everyone)}, as everyone`, ...(value == null ? {} : { value }) });
  const url = `${API}/limits/people`;
  return {
    kind: 'form',
    label: 'Change limit',
    form: {
      says: 'What the hub’s own model may cost for them. An empty box stays as everyone has it.',
      method: 'PUT',
      url,
      base: { who: id },
      fields: [box('daily', 'A day', mine?.dailyUsd, all.dailyUsd), box('monthly', 'A month', mine?.monthlyUsd, all.monthlyUsd)],
      save: 'Save',
      ...(mine && (mine.dailyUsd != null || mine.monthlyUsd != null) ? { remove: { label: 'Use everyone’s', method: 'DELETE' as const, url: `${url}/${encodeURIComponent(id)}` } } : {}),
    },
  };
}

/** Fills what a person left blank on their About me card, with none of what is there shown. */
const aboutForm = (first: string, url: string): Act => ({
  kind: 'form',
  label: `Set up Your Sprout for ${first}`,
  form: {
    says: `It fills only what ${first} left blank, and you are not shown what is there. ${first} sees what you set, and can change it back.`,
    method: 'PUT',
    url: `${url}/setup`,
    fields: [
      { kind: 'text', id: 'role', label: 'What they do', rows: 2, max: 4000, hint: 'Like: Leads the Platform team, and runs the store systems.' },
      { kind: 'text', id: 'team', label: 'Who they work with most', rows: 2, max: 4000 },
      { kind: 'text', id: 'strong', label: 'What they know well', rows: 2, max: 4000 },
      { kind: 'text', id: 'new', label: 'What is new to them', rows: 2, max: 4000 },
    ],
    save: 'Set it up',
    done: `Set. ${first} has a note that says so.`,
  },
});

export async function personSheet(ctx: AppContext, p: Principal, id: string): Promise<Sheet> {
  const db = ctx.dbRead;
  const [footprint, facts] = await Promise.all([adminFootprint(db, p.orgId), peopleFacts(db, p.orgId)]);
  const person = footprint.people.find((x) => x.id === id);
  const reach = await reachOf(db, p.orgId, facts.access, id);
  if (!person || !reach) throw notFound('user');
  const line = personFacts(facts, reach.person);
  const holds = holdsOf(reach);
  const starts = new Set(reach.workspaces.filter((w) => w.starts).map((w) => w.slug));
  const m = adminPersonModel({ me: p.userId, caller: p.viewAs ? undefined : p.system, granted: ctx.config.TEAM_WORKSPACES === 'granted', person, owned: footprint.workspaces.filter((w) => w.ownerId === id), memberships: footprint.memberships.get(id) ?? [] });
  const ways = waysInto(footprint, id, m.name, starts);
  const sprout = can(p, 'sprout', 'act') && !person.disabled;
  const url = `${API}/people/${encodeURIComponent(id)}`;
  const ask = sprout ? await maybe<{ id: string }>(db, "select id from sprout_limit_asks where org_id = $1 and user_id = $2 and state = 'open' order by at limit 1", [p.orgId, id]) : undefined;
  const first = m.name.split(' ')[0] ?? m.name;
  // The hub keeps who may open a space with its authors; past them, only a Platform admin changes it.
  const own = overrides(p) && !person.disabled ? new Map((await db.query<{ id: string; space: string; role: string }>("select id, workspace_id as space, role from grants where org_id = $1 and subject_kind = 'user' and subject_id = $2", [p.orgId, id])).map((g) => [g.space, g])) : undefined;
  const spaces = own
    ? Object.fromEntries(
        footprint.workspaces
          .filter((w) => w.kind === 'team' && !w.disabledAt)
          .map((w): [string, Act] => {
            if (w.ownerId === id) return [w.id, link('Change', wsAdminHref(w.slug))];
            const g = own.get(w.id);
            const at = `/api/v1/workspaces/${encodeURIComponent(w.slug)}/grants`;
            return [w.id, { kind: 'form', label: 'Change', form: { says: g ? `Their own way into ${w.name}. A team they are in may let them in too.` : `They come in through a team or the organization. This gives ${first} a way in of their own.`, method: 'POST', url: at, base: { subjectKind: 'user', subjectId: id }, fields: [{ kind: 'choice', id: 'role', label: `${m.name} in ${w.name}`, value: g?.role === 'viewer' ? 'viewer' : 'author', options: [['author', 'May change it'], ['viewer', 'May read it']] }], save: 'Save', ...(g ? { remove: { label: 'Take it back', method: 'DELETE' as const, url: `${at}/${encodeURIComponent(g.id)}` } } : {}) } }];
          }),
      )
    : undefined;
  return {
    says: [ask ? 'They reached their limit, and ask for more.' : '', line.addresses.length ? `Also known as ${line.addresses.join(', ')}.` : '', line.deputy ? `${line.deputy}.` : '', line.runtime ? `${line.runtime}.` : ''].filter(Boolean).join(' '),
    sum: m.sum,
    holds: m.holds,
    acts: [
      ...(ask ? askActs(ask.id, m.name, { raise: 'Raise their limit', no: 'Say no for now' }) : when<SheetAct>(sprout, await limitForm(ctx, p, id))),
      ...menu('Change role', m.calls.map(call)),
      ...when<SheetAct>(m.viewAs && overrides(p) && !p.viewAs, { kind: 'as', label: `See Vantage as ${first}`, person: id }),
      ...(sprout
        ? menu('Send help', [
            { kind: 'call', label: 'Send them the sign-in', method: 'POST', url: `${url}/signin`, done: `Sent to ${first}.` },
            { kind: 'call', label: 'Start their Sprout fresh', method: 'POST', url: `${url}/fresh`, confirm: `End what ${first}'s Sprout is doing now? Every chat stays, and the next message starts clean.`, done: 'Done. The next message starts clean.' },
            link('How their agents report what they cost', CONNECT),
            aboutForm(first, url),
          ])
        : []),
    ],
    groups: [
      ...when(holds.rules.length, { title: 'Records they rule', rows: holds.rules.map((x) => ({ mark: '' as const, name: x.name, line: x.what, act: link('Open', `/settings/spaces/${encodeURIComponent(x.slug)}#sp-authority`) })) }),
      ...when(holds.held.length, { title: 'What acts in their name', rows: holds.held.map((x) => ({ mark: '' as const, ...x })) }),
    ],
    ways,
    ...(spaces ? { spaces } : {}),
  };
}

const KIND: Readonly<Record<string, string>> = { plugin: 'Plugin', skill: 'Skill', agent: 'Agent', mcp_server: 'Tools server', cli: 'Program', app: 'App' };

export async function toolSheet(ctx: AppContext, p: Principal, id: string): Promise<Sheet> {
  const a = await at(ctx, p);
  const folk = await people(ctx.dbRead, p.orgId);
  const [rows, { shed }, reports, told] = await Promise.all([appRows(a), everybodyHolds(ctx, p.orgId, folk), reportsTo(ctx.dbRead, p.orgId), toldOf(ctx.dbRead, p.orgId, id)]);
  const app = rows.find((r) => r.id.toLowerCase() === id);
  const tool = shed.state === 'read' ? shed.holds.tools.get(id) : undefined;
  if (!app && !tool) throw notFound('that tool');
  const gives = !!tool && givable(tool) && overrides(p) && shed.state === 'read' && shed.holds.changes;
  const url = `${API}/apps/${encodeURIComponent(app?.id ?? id)}`;
  const off = app ? `Turn ${app.name} ${app.on ? 'off' : 'on'} in Sprout for everyone` : '';
  const flip: readonly Act[] = !app || !a.acts
    ? []
    : app.id === WEB_APP
      ? [toggle(app.name, 'web.on', app.on)]
      : [{ kind: 'call', label: off, method: 'PUT', url, body: app.on ? { on: false } : { on: true, ...(app.version === undefined ? {} : { version: app.version }) }, ...(app.on ? { confirm: `${off}? A chat in use now keeps it until it has been quiet for about two minutes.` } : {}) }];
  return {
    ...(app ? { says: app.on ? `In Sprout: ${app.may.replace(/\.$/, '')}. For ${app.who.charAt(0).toLowerCase()}${app.who.slice(1)}.` : 'Held back in Sprout for everyone.' } : {}),
    acts: [
      ...when<SheetAct>(gives, { kind: 'form', label: 'Give it to a team or person', main: true, form: { method: 'POST', url: TOOLS_URL, base: { give: [id] }, fields: [{ kind: 'who', id: 'who', label: 'Who gets it', value: [], from: ['team', 'person'], none: 'Nobody yet' }], save: 'Give it' } }),
      ...when<SheetAct>(a.acts && reports.to, { kind: 'form', label: `Send it to ${reports.to?.name}`, form: { says: 'It becomes a request of yours there, with a link to this tool.', method: 'POST', url: `/api/v1/admin/pane/tool/${encodeURIComponent(id)}/send`, fields: [{ kind: 'text', id: 'text', label: 'What is wrong', value: '' }], save: 'Send', done: `Sent to ${reports.to?.name}.` } }),
      ...menu('Hold it back', [...flip, ...when<Act>(app, link('Who may use it, and what it may do', sproutHref('apps', { app: app?.id ?? id })))]),
      ...(tool?.versions.length ? [{ kind: 'details' as const, label: 'Versions', rows: tool.versions.map((v) => ({ label: KIND[v.kind] ?? v.kind, now: v.version })) }] : []),
    ],
    groups: told.length ? [{ title: 'Told to the admins', rows: told.map((x): SheetRow => ({ mark: '', name: x.title, line: x.key, act: link('Open', x.href) })) }] : [],
    ...(gives ? await roster({ ...a, acts: true }, 'team', 'person') : {}),
  };
}
