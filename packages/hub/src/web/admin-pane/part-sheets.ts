/**
 * A part of the hub, opened from What runs (VAN-5048): a sentence, then
 * what is in it, what is wrong first, each row with the one act an admin
 * takes there. The hub reads a part only when somebody opens it. Each ends
 * with the page that holds the rest of its work.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { dayOf, timeZone } from '../../day.ts';
import { notFound } from '../../http.ts';
import { hubPolicy } from '../../hub-settings.ts';
import { can, overrides } from '../../roles.ts';
import { spaces } from '../../shared/facts.ts';
import { computersNow } from '../../sprout/room/computers.ts';
import { roomNow } from '../../sprout/room/keep.ts';
import { edges } from '../admin-edges.ts';
import { connectorLine, publicationLine, type AdminCall, type FlowLine } from '../admin-flows.ts';
import { budgetsNow } from '../admin-load.ts';
import { bytes } from '../admin-view.ts';
import { failingSince } from '../connectors-data.ts';
import { CONNECTORS_ROOM } from '../connectors-paths.ts';
import { hubFacts, type HubFacts } from '../hub-map-data.ts';
import { hubMapModel } from '../hub-map.ts';
import type { MapBox } from '../hub-map-shape.ts';
import { adminJobsPage } from '../jobs.ts';
import { adminJobsData } from '../jobs-data.ts';
import type { JobRow } from '../job-card.ts';
import { keysFacts } from '../keys-data.ts';
import { KEYS_ROOM } from '../keys-paths.ts';
import { keysModel } from '../keys-room.ts';
import { plural, when as ago } from '../library.ts';
import { dayName } from '../money-days.ts';
import { peopleFacts } from '../people-data.ts';
import { peopleModel } from '../people-room.ts';
import { RECORDS_ROOM } from '../records-paths.ts';
import { sproutHref } from '../sprout-paths.ts';
import { link, when, type Act } from '../sprout-console/blocks.ts';
import { boxOf, computersPart, memoryOf, NEAR_FULL } from './parts.ts';
import type { PartId, Sheet, SheetRow } from './shape.ts';

const call = (c: AdminCall): Act => ({ kind: 'call', label: c.label, method: c.method as 'POST', url: c.url, ...(c.confirm ? { confirm: c.confirm } : {}) });
const seenText = (iso: string | undefined): string => (iso ? ago(new Date(iso), Date.now()).toLowerCase() : 'never');

/** A connector or a publication: what it does, how it last went, and the one act that fits its state. */
function flowRow(l: FlowLine, acts: boolean, again?: Act): SheetRow {
  const move = l.acts === 'off' ? undefined : l.pill.tone === 'warn' ? l.acts[0] : l.pill.tone === 'bad' ? l.acts[0] : undefined;
  const stop = l.acts === 'off' ? undefined : l.acts.find((x) => x.label === 'Stop');
  const act = move ? call(move) : l.last.failed && again ? again : stop ? { ...call(stop), confirm: `Stop ${l.name}? It sends nothing until somebody lets it.` } : undefined;
  return { mark: l.last.failed ? 'fail' : l.pill.tone === 'warn' ? 'gap' : l.pill.tone === 'bad' ? 'idle' : 'use', name: l.name, line: [l.where ? `${l.where.word === 'into' ? 'Into' : 'From'} ${l.where.name}` : '', l.last.text, l.pill.tone === 'warn' ? 'Waits for approval' : l.pill.tone === 'bad' ? 'Stopped' : ''].filter(Boolean).join('. '), ...(l.last.failed ? { tone: 'bad' as const } : l.pill.tone === 'warn' ? { tone: 'warn' as const } : {}), ...(acts && act ? { act } : {}) };
}
const ORDER: Readonly<Record<SheetRow['mark'], number>> = { fail: 0, gap: 1, idle: 2, none: 3, use: 4, '': 5 };
const worstFirst = (rows: readonly SheetRow[]): SheetRow[] => [...rows].sort((a, b) => ORDER[a.mark] - ORDER[b.mark] || a.name.localeCompare(b.name));

type Build = (ctx: AppContext, p: Principal, box: MapBox | undefined, f: HubFacts) => Promise<Pick<Sheet, 'groups'> & Partial<Sheet> & { readonly rooms?: readonly Act[] }>;

const offSpaces = async (ctx: AppContext, orgId: string): Promise<ReadonlySet<string>> => new Set((await spaces(ctx.dbRead, orgId)).rows.filter((w) => w.disabled_at).map((w) => w.id));

const connectors: Build = async (ctx, p) => {
  const [e, since, policy] = await Promise.all([edges(ctx, p.orgId, await offSpaces(ctx, p.orgId)), failingSince(ctx.dbRead, p.orgId), hubPolicy(ctx, p.orgId)]);
  const now = Date.now();
  const failing = [...e.connectors].sort((a, b) => (since.get(a.row.id)?.getTime() ?? Infinity) - (since.get(b.row.id)?.getTime() ?? Infinity));
  const rows = failing.map((c) => {
    const s = c.row;
    const runs = s.enabled && s.approval !== 'stopped' && s.every_minutes && !c.blocked && !c.workspaceOff;
    const why = s.last_run?.status === 'failed' ? s.last_run.error?.slice(0, 140) : undefined;
    const row = flowRow(connectorLine(c, policy, now), can(p, 'connectors', 'act'), runs ? { kind: 'call', label: 'Read again', method: 'POST', url: `/api/v1/workspaces/${encodeURIComponent(c.workspaceSlug)}/connectors/${encodeURIComponent(s.id)}/run`, done: 'It reads now.' } : undefined);
    return why ? { ...row, line: `${row.line}: ${why}` } : row;
  });
  return { groups: [{ rows: [...rows].sort((a, b) => ORDER[a.mark] - ORDER[b.mark]) }], rooms: [link('Drift and settings', CONNECTORS_ROOM)] };
};

const publications: Build = async (ctx, p) => {
  const [e, policy] = await Promise.all([edges(ctx, p.orgId, await offSpaces(ctx, p.orgId)), hubPolicy(ctx, p.orgId)]);
  return { groups: [{ rows: worstFirst(e.publications.map((x) => flowRow(publicationLine(x, policy, Date.now()), can(p, 'connectors', 'act')))) }], rooms: [link('Every publication', `${CONNECTORS_ROOM}?tab=publications`)] };
};

const keys: Build = async (ctx, p) => {
  const m = keysModel(await keysFacts(ctx, p.orgId, 'tokens'), 'tokens');
  const rows = (m.tokens?.rows ?? []).map((t): SheetRow => ({
    mark: t.tone === 'bad' ? 'fail' : t.tone === 'warn' ? 'gap' : t.seen ? 'use' : 'none',
    name: t.name,
    line: `${t.what}, made by ${t.maker}. Last used ${seenText(t.seen)}. ${t.ends ? `Ends ${dayName(t.ends)}` : 'Never ends'}`,
    ...(t.tone === 'warn' || t.tone === 'bad' ? { tone: 'warn' as const } : {}),
    ...(can(p, 'keys', 'act') ? { act: { kind: 'call' as const, label: 'End it', method: 'DELETE' as const, url: `/api/v1/tokens/${encodeURIComponent(t.id)}`, confirm: `End ${t.name}? Whatever signs in with it stops now.` } } : {}),
  }));
  return { says: m.sum, groups: [{ rows: worstFirst(rows) }], rooms: [link('Secrets, links, and the key that locks them', KEYS_ROOM)] };
};

/** One job where it works, with its switch. */
function jobRow(r: JobRow, where: string, acts: boolean): SheetRow {
  const on = r.toggle?.on ?? r.state === 'On';
  const failed = !!r.last && /fail|refused/i.test(r.last.how);
  return {
    mark: failed ? 'fail' : on ? 'use' : 'none',
    name: r.template,
    line: `${where}${r.person ? `, for ${r.person}` : ''}. ${r.last ? `Last ran ${r.last.when}, ${r.last.how}` : 'Never ran'}`,
    ...(failed ? { tone: 'bad' as const } : {}),
    ...(acts && r.toggle ? { act: { kind: 'call' as const, label: r.toggle.on ? 'Turn off' : 'Turn on', method: 'POST' as const, url: `/api/v1/installs/${encodeURIComponent(r.id)}/switch`, body: { on: !r.toggle.on, ...(r.person ? { person: r.person } : {}) }, ...(r.toggle.on ? { confirm: `Turn off ${r.toggle.label}?` } : {}) } } : {}),
  };
}

const jobs: Build = async (ctx, p) => {
  const m = adminJobsPage(await adminJobsData(ctx, p));
  return { says: m.summary, groups: [{ rows: worstFirst((m.installs?.groups ?? []).flatMap((g) => g.rows.map((r) => jobRow(r, g.name, can(p, 'jobs', 'act'))))) }], rooms: [link('Add a job, or change its settings', '/admin/jobs')] };
};

const agents: Build = async (ctx, p) => {
  const m = peopleModel(await peopleFacts(ctx.dbRead, p.orgId), { tab: 'agents', show: 'all' }).agents!;
  const acts = can(p, 'people', 'act');
  const alone = m.rows.flatMap((g) => g.delegations.map((d): SheetRow => ({ mark: 'use', name: g.name, line: `Over ${d.over}, until ${dayName(d.ends)}${d.routines.length ? `. Runs ${d.routines.join(', ')}` : ''}`, ...(acts ? { act: { kind: 'call' as const, label: 'Take it back', method: 'DELETE' as const, url: `/api/v1/delegations/${d.number}`, confirm: `Take back what ${g.name} may do alone over ${d.over}?` } } : {}) })));
  return {
    ...(m.unnamed ? { says: m.unnamed } : {}),
    groups: [
      ...when(alone.length, { title: 'May act alone', rows: alone }),
      {
        ...(alone.length ? { title: 'Every agent' } : {}),
        rows: m.rows.map((g): SheetRow => ({
          mark: g.unnamed ? 'gap' : g.seen ? 'use' : 'none',
          name: g.name,
          line: `${g.person}${g.host ? `, on ${g.host}` : ''}. Last here ${seenText(g.seen)}`,
          ...(g.unnamed ? { tone: 'warn' as const } : {}),
          ...(overrides(p) ? { act: { kind: 'form' as const, label: 'Rename', form: { method: 'PATCH' as const, url: `/api/v1/agents/${encodeURIComponent(g.id)}`, fields: [{ kind: 'text' as const, id: 'name', label: 'What people call it', value: g.unnamed ? '' : g.name, max: 80, needed: true as const }], save: 'Save', remove: { label: 'Disconnect it', method: 'DELETE' as const, url: `/api/v1/agents/${encodeURIComponent(g.id)}`, confirm: `Disconnect ${g.name}? Its keys stop working now.` } } } } : {}),
        })),
      },
    ],
  };
};

const computers: Build = async (ctx, p) => {
  const [kept, own] = await Promise.all([roomNow(ctx.dbRead, p.orgId), computersNow(ctx.dbRead, p.orgId)]);
  const nodes = [...(kept?.room.nodes ?? [])].sort((a, b) => (memoryOf(b) ?? 0) - (memoryOf(a) ?? 0));
  const part = computersPart(kept, own);
  return {
    says: nodes.length ? `${plural(nodes.length, 'computer')} ${nodes.length === 1 ? 'runs' : 'run'} Sprout for everyone${own.length ? `, and ${plural(own.length, 'computer')} of people’s own ${own.length === 1 ? 'runs' : 'run'} it for one person` : ''}.` : `${part.n} ${part.line}.`,
    groups: [
      {
        rows: nodes.map((n): SheetRow => {
          const m = memoryOf(n);
          const full = m !== undefined && m >= NEAR_FULL;
          return { mark: full ? 'gap' : 'use', name: n.name, line: m === undefined ? 'It told no memory yet' : `${Math.round(m * 100)}% of ${bytes(n.memory!)} memory in use`, ...(full ? { tone: 'warn' as const } : {}) };
        }),
      },
      ...when(own.length, { title: 'People’s own', rows: own.map((c): SheetRow => ({ mark: 'use', name: c.machine, line: `${c.who}, ${plural(c.chats, 'chat')}` })) }),
    ],
    rooms: [link('See each conversation, and what it uses', sproutHref('service/running'))],
  };
};

const notices: Build = async (ctx, p) => {
  const n = new Map((await ctx.dbRead.query<{ day: string; n: number }>("select to_char(created_at at time zone $2, 'YYYY-MM-DD') as day, count(*)::int as n from notifications where org_id = $1 and created_at > now() - interval '7 days' group by 1", [p.orgId, timeZone()])).map((r) => [r.day, r.n]));
  const days = Array.from({ length: 7 }, (_, i) => dayOf(new Date(Date.now() - (6 - i) * 86_400_000)));
  return { groups: [], days: { says: 'Notices each day', days: days.map((d) => ({ label: dayName(d), value: n.get(d) ?? 0 })) } };
};

const records: Build = async (_ctx, _p, _box, f) => ({
  groups: [{ rows: [...f.governance.waiting].sort((a, b) => b.days - a.days).map((w): SheetRow => ({ mark: 'gap', name: w.title, line: `${w.ref}, in ${w.workspace}. Waits ${plural(w.days, 'day')}${w.rulers.length ? ` for ${w.rulers.join(', ')}` : ''}`, act: link('Open', w.url) })) }],
  rooms: [link('Rulers, findings, and standards', RECORDS_ROOM)],
});

const lines = (box: MapBox | undefined): readonly SheetRow[] => (box?.lines ?? []).map((l) => ({ mark: l.tone === 'bad' ? 'fail' : l.tone === 'warn' ? 'gap' : 'use', name: l.text, line: l.note ?? '', ...(l.tone === 'bad' || l.tone === 'warn' ? { tone: l.tone } : {}) }));

const database: Build = async (_ctx, _p, box, f) => {
  const budgets = budgetsNow(f.load);
  return {
    groups: [
      ...when(budgets.length, { title: 'Load budgets', rows: budgets.map((b): SheetRow => ({ mark: b.state ? 'gap' : 'use', name: `${b.kind}: ${b.label}`, line: `${b.used}${b.state ? `, ${b.state}` : ''}`, ...(b.state ? { tone: 'warn' as const } : {}) })) }),
      { title: 'Its biggest tables', rows: lines(box).map((r) => ({ ...r, mark: '' as const })) },
    ],
    rooms: [link('Health, load, and budgets', '/admin/health')],
  };
};

const plain = (label: string, href: string, act?: string): Build => async (_ctx, _p, box) => ({ groups: [{ rows: lines(box).map((r) => ({ ...r, ...(act ? { act: link(act, href) } : {}) })) }], rooms: [link(label, href)] });

const BUILD: Readonly<Record<PartId, Build>> = {
  connectors,
  publications,
  keys,
  jobs,
  agents,
  computers,
  notices,
  records,
  database,
  door: plain('Health, load, and budgets', '/admin/health'),
  index: plain('Health, load, and budgets', '/admin/health'),
  files: plain('What is kept, and for how long', '/admin/data', 'Restore or delete'),
};

export async function partSheet(ctx: AppContext, p: Principal, id: PartId): Promise<Sheet> {
  const f = await hubFacts(ctx, p.orgId, p.userId, overrides(p));
  const box = boxOf(hubMapModel(f, false), id);
  if (!box && id !== 'computers') throw notFound('that part');
  const { rooms, ...s } = await BUILD[id](ctx, p, box, f);
  return { ...(box ? { says: box.lead } : {}), ...s, acts: [...(s.acts ?? []), ...(rooms ?? [])] };
}
