/**
 * Job installs as text (VAN-5002): `installs` lists the installs a caller
 * sees, one line each, and `installs/<id>` reads one with its settings,
 * whom it serves, its meter, and its history. Installing, switching, and
 * changing go through the jobs API and the pages, which call one service.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { INSTALLS, installEvents } from './install.ts';
import { budgetText } from './budget.ts';
import { addressesOf, metered, visibleInstall, visibleInstalls, type MeteredInstall } from './view.ts';

const dollars = (n: number): string => `$${n.toFixed(2)}`;

function trigger(i: MeteredInstall): string {
  const t = i.trigger;
  return t.on === 'stale' ? 'stale work, once for each change' : t.on === 'journal' ? 'journal day' : t.on === 'schedule' ? `schedule ${t.cron}` : t.on === 'times' ? `times picked${t.each ? '' : ', when something changed'}` : `items ${t.events.join(', ')}${t.kinds?.length ? ` of ${t.kinds.join(', ')}` : ''}`;
}

function state(i: MeteredInstall): string {
  const on = i.mode === 'workspace' ? (i.on ? `on by ${i.by}` : 'off') : `on for ${i.people.filter((x) => x.on).length} of ${i.people.length}`;
  return `${on}${i.stopped ? ', workspace stopped' : ''}`;
}

/** One line per install: id, template, workspace, mode, whether it is on, and what it spent this month. */
export async function installsOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const read = await metered(ctx, p.orgId, await visibleInstalls(ctx, p));
  if (!read.installs.length) return ['No job is installed where you can see it. An org admin installs one on request.'];
  return [
    ...read.installs.map((i) => `${INSTALLS}/${i.id}  ${i.template} in ${i.workspace}, ${i.mode}, ${state(i)}; ${trigger(i)}; ${i.meter ? `${dollars(i.meter.month)} this month, ${i.meter.runs} runs` : 'no meter'}`),
    ...(read.error ? [`The meter could not be read: ${read.error}`] : []),
  ];
}

/** One install as text, with its version: the position of its last event. */
export async function readInstall(ctx: AppContext, p: Principal, id: string): Promise<{ readonly text: string; readonly position: number }> {
  const install = await visibleInstall(ctx, p, id);
  const [read, events] = await Promise.all([metered(ctx, p.orgId, [install]), installEvents(ctx.db, id, 50)]);
  const i = read.installs[0]!;
  const who = await addressesOf(ctx, events.flatMap((e) => [e.actorId, e.data.type === 'switched' ? (e.data.person ?? null) : null]));
  const m = i.meter;
  const lines = [
    `# ${i.template} in ${i.workspace}`,
    '',
    `- mode: ${i.mode}`,
    `- state: ${state(i)}`,
    `- acts: ${i.acts}`,
    `- model: ${i.model ?? "the template's own"}`,
    `- budget: ${i.budget === null ? "none of its own; the template's window holds" : `${budgetText(i.budget)}, ${dollars(i.spent ?? 0)} spent in it`}`,
    `- trigger: ${trigger(i)}`,
    ...(i.request ? [`- request: ${i.request}`] : []),
    `- installed: ${i.installedAt.slice(0, 10)} by ${i.installedBy}`,
    ...(i.guidance ? ['', '## Guidance', '', i.guidance] : []),
    ...(i.mode === 'personal' ? ['', '## People', '', ...i.people.map((x) => `- ${x.address}: ${x.on ? 'on' : 'off'}${x.by ? `, by ${x.by}` : ''}`)] : []),
    '',
    '## Meter',
    '',
    m ? `- this month: ${dollars(m.month)}, ${m.runs} runs (${m.done} done, ${m.failed} failed, ${m.open} open${m.unpriced ? `, ${m.unpriced} not priced` : ''})` : read.catalog ? '- no runs yet' : '- this hub reads no catalog to meter it',
    ...(m ? [`- by month: ${m.months.map((x) => `${x.month} ${dollars(x.spent)}`).join(', ')}`] : []),
    `- fires: ${i.counts.fired} sent, ${i.counts.held} held${i.counts.holds.length ? ` (${i.counts.holds.map((h) => `${h.n} ${h.why}`).join('; ')})` : ''}, ${i.counts.refused} refused${i.counts.refusals.length ? ` (${i.counts.refusals.map((r) => `${r.n} ${r.why}`).join('; ')})` : ''}`,
    `- changes here: ${i.counts.changes}, ${i.counts.undone} undone; proposals ${i.counts.accepted} accepted, ${i.counts.declined} declined`,
    ...i.counts.people.map((r) => `- last run for ${r.address}: ${r.at.slice(0, 16).replace('T', ' ')} UTC, ${r.moved} moved, ${r.made} made, ${r.undone} undone, ${r.dismissed} dismissed`),
    ...(i.trigger.on === 'stale' ? [`- verdicts: ${i.counts.verdicts} stale items it said still hold, ${i.counts.overturned} of them sent back to be shaped by a person`] : []),
    '',
    '## History',
    '',
    ...events.map((e) => `- ${e.at.slice(0, 16).replace('T', ' ')} ${e.data.type}${e.data.type === 'switched' ? ` ${e.data.on ? 'on' : 'off'}${e.data.person ? ` for ${who.get(e.data.person) ?? e.data.person}` : ''}` : ''} by ${e.actorId ? (who.get(e.actorId) ?? e.actorId) : 'the hub'}`),
  ];
  return { text: lines.join('\n'), position: install.position };
}
