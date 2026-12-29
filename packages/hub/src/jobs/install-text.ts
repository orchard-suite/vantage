/**
 * Job installs as text (VAN-5002): `installs` lists the installs a caller
 * sees, one line each, and `installs/<id>` reads one with its settings,
 * whom it serves, its meter, and its history. Installing, switching, and
 * changing go through the jobs API and the pages, which call one service.
 * A live template installed in a workspace reads here too: it is no job,
 * so it has no acts, model, budget, or meter.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { INSTALLS, installEvents } from './install.ts';
import { budgetText } from './budget.ts';
import { addressesOf, metered, visibleInstall, visibleInstalls, type MeteredInstall } from './view.ts';
import { switches } from '../live/switches.ts';
import { can } from '../roles.ts';
import { triageLines } from './triage-meter.ts';

const dollars = (n: number): string => `$${n.toFixed(2)}`;

function trigger(i: MeteredInstall): string {
  const t = i.trigger;
  return t.on === 'review' ? "a sampled run of a job Vantage ships, to grade" : t.on === 'live' ? "nothing fires it: Sprout calls its tools" : t.on === 'stale' ? 'stale work, once for each change' : t.on === 'plan' ? "a plan's graph, once for each set of work in a draft and once when a running plan stops" : t.on === 'released' ? 'released work nobody closed, once for each release' : t.on === 'intake' ? "requests from another hub that no item here answers, once for each" : t.on === 'showcase' ? 'a done item owed its showcase, once the work under it rests' : t.on === 'triage' ? `triage: ${t.itself ? 'each new request, by itself' : 'each request a person sends it'}` : t.on === 'turns' ? 'finished turns, once quiet' : t.on === 'journal' ? 'journal day' : t.on === 'schedule' ? `schedule ${t.cron}` : t.on === 'nightly' ? `${t.each ? 'every night' : 'nightly'} at ${t.at}, its person's time${t.each ? '' : ', when their journal changed'}` : t.on === 'times' ? `times picked${t.each ? '' : ', when something changed'}` : `items ${t.events.join(', ')}${t.kinds?.length ? ` of ${t.kinds.join(', ')}` : ''}`;
}

function state(i: MeteredInstall): string {
  const on = i.mode === 'personal' ? `on for ${i.people.filter((x) => x.on).length} of ${i.people.length}` : i.on ? `on by ${i.by}` : 'off';
  return `${on}${i.stopped ? ', space stopped' : ''}`;
}

/** One line per install: id, template, workspace, mode, whether it is on, and what it spent this month. An admin reads the organization's switches on personal tools below them (ORC-0067). */
export async function installsOutline(ctx: AppContext, p: Principal): Promise<string[]> {
  const read = await metered(ctx, p.orgId, await visibleInstalls(ctx, p));
  const set = can(p, 'jobs', 'read') ? await switches(ctx.db, p.orgId) : [];
  const who = await addressesOf(ctx, set.map((s) => s.by));
  return [
    ...(read.installs.length ? [] : ['No job is installed where you can see it. A Platform admin installs one on request.']),
    ...read.installs.map((i) => `${INSTALLS}/${i.id}  ${i.template} in ${i.workspace}, ${i.mode}, ${state(i)}; ${trigger(i)}${i.mode === 'live' ? '' : `; ${i.meter ? `${dollars(i.meter.month)} this month, ${i.meter.runs} runs` : 'no meter'}`}`),
    ...(read.error ? [`The meter could not be read: ${read.error}`] : []),
    ...set.map((s) => `${s.template}  a person's own tools for Sprout, ${s.on ? 'on' : 'off'} for the whole organization at version ${s.version}, set by ${who.get(s.by) ?? s.by} on ${s.at.slice(0, 10)}`),
  ];
}

/** One install as text, with its version: the position of its last event. */
export async function readInstall(ctx: AppContext, p: Principal, id: string): Promise<{ readonly text: string; readonly position: number }> {
  const install = await visibleInstall(ctx, p, id);
  const [read, events] = await Promise.all([metered(ctx, p.orgId, [install]), installEvents(ctx.db, id, 50)]);
  const i = read.installs[0]!;
  const who = await addressesOf(ctx, events.flatMap((e) => [e.actorId, e.data.type === 'switched' ? (e.data.person ?? null) : null]));
  const m = i.meter;
  // A live template is no job: it has no acts, model, budget, or runs to meter.
  const live = i.mode === 'live';
  const meter = [
    '',
    '## Meter',
    '',
    m ? `- this month: ${dollars(m.month)}, ${m.runs} runs (${m.done} done, ${m.failed} failed, ${m.open} open${m.unpriced ? `, ${m.unpriced} not priced` : ''})` : read.catalog ? '- no runs yet' : '- this hub reads no catalog to meter it',
    ...(m ? [`- by month: ${m.months.map((x) => `${x.month} ${dollars(x.spent)}`).join(', ')}`] : []),
    `- fires: ${i.counts.fired} sent, ${i.counts.held} held${i.counts.holds.length ? ` (${i.counts.holds.map((h) => `${h.n} ${h.why}`).join('; ')})` : ''}, ${i.counts.refused} refused${i.counts.refusals.length ? ` (${i.counts.refusals.map((r) => `${r.n} ${r.why}`).join('; ')})` : ''}`,
    `- changes here: ${i.counts.changes}, ${i.counts.undone} undone, ${i.counts.reworked} changed again by a person within a week; proposals ${i.counts.accepted} accepted, ${i.counts.declined} declined`,
    `- grade: ${i.counts.grade === null ? 'no run reviewed yet' : `${i.counts.grade.toFixed(2)} over ${i.counts.graded} reviewed runs`}`,
    ...i.counts.people.map((r) => `- last run for ${r.address}: ${r.at.slice(0, 16).replace('T', ' ')} UTC, ${r.moved} moved, ${r.made} made, ${r.undone} undone, ${r.dismissed} dismissed`),
    ...(i.triage ? triageLines(i.triage).map((l) => `- ${l.toLowerCase()}`) : []),
    ...(i.trigger.on === 'stale' ? [`- verdicts: ${i.counts.verdicts} stale items it said still hold, ${i.counts.overturned} of them sent back to be shaped by a person`] : []),
  ];
  const lines = [
    `# ${i.template} in ${i.workspace}`,
    '',
    `- mode: ${i.mode}`,
    `- state: ${state(i)}`,
    ...(live ? [] : [`- acts: ${i.acts}`, `- model: ${i.model ?? "the template's own"}`, `- budget: ${i.budget === null ? "none of its own; the template's window holds" : `${budgetText(i.budget)}, ${dollars(i.spent ?? 0)} spent in it`}`]),
    `- trigger: ${trigger(i)}`,
    ...(i.trigger.on === 'triage' ? [`- outside: ${i.outside} (${i.outside === 'strict' ? "a request from outside the space's team is weighed by the hostile reading" : "a request from outside the space's team is weighed by the door's questions alone"}, guide#alignment)`] : []),
    ...(i.rule ? [`- rule: ${i.rule}${i.differs.length ? `; this space holds its own ${i.differs.join(', ')}, apart from the rule` : ', and it holds every setting the rule gives'}`] : []),
    ...(i.request ? [`- request: ${i.request}`] : []),
    `- installed: ${i.installedAt.slice(0, 10)} by ${i.installedBy}`,
    ...(i.guidance ? ['', '## Guidance', '', i.guidance] : []),
    ...(i.mode === 'personal' ? ['', '## People', '', ...i.people.map((x) => `- ${x.address}: ${x.on ? 'on' : 'off'}${x.by ? `, by ${x.by}` : ''}`)] : []),
    ...(live ? [] : meter),
    '',
    '## History',
    '',
    ...events.map((e) => `- ${e.at.slice(0, 16).replace('T', ' ')} ${e.data.type}${e.data.type === 'switched' ? ` ${e.data.on ? 'on' : 'off'}${e.data.person ? ` for ${who.get(e.data.person) ?? e.data.person}` : ''}` : ''} by ${e.actorId ? (who.get(e.actorId) ?? e.actorId) : 'the hub'}`),
  ];
  return { text: lines.join('\n'), position: install.position };
}
