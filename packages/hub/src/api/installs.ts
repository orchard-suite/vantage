/**
 * Job installs over HTTP (VAN-3106, ORC-0062): the templates an admin may
 * install, the installs with their meters, installing and removing, the
 * switches and settings, a workspace's stop, the admin's models and cap,
 * and the read-back the runtime takes before each run. The text form and
 * the pages call the same service.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest, HttpError } from '../http.ts';
import { requireWorkspace } from '../authz.ts';
import { requireRoom } from '../roles.ts';
import { installEvents, jobSettings } from '../jobs/install.ts';
import { changeInstall, holdWorkspace, installJob, InstallSchema, JobSettingsSchema, putJobSettings, removeInstall, setValues, SettingsSchema, switchInstall } from '../jobs/install-write.ts';
import { changeRule, liveRules, makeRule, removeRule, RuleChangeSchema, RuleSchema } from '../jobs/rules.ts';
import { installFor, switchFor } from '../jobs/turn-on.ts';
import { runNow } from '../jobs/run-now.ts';
import { keepReport, ReportSchema } from '../jobs/report.ts';
import { jobTemplates } from '../jobs/templates.ts';
import { shippedJob, shippedJobs, shippedShelf } from '../jobs/shipped.ts';
import { HUB_VERSION } from '../version.ts';
import { addressesOf, metered, meterJson, readBack, visibleInstall, visibleInstalls, viewsOf } from '../jobs/view.ts';

const ChangeBody = SettingsSchema.extend({ people: z.array(z.string().min(3)).max(500).optional() }).strict();
const SwitchBody = z.object({ on: z.boolean(), person: z.string().min(3).optional(), request: z.string().min(1).optional() }).strict();
const RunBody = z.object({ person: z.string().min(3).optional(), ask: z.string().min(1).max(1000).optional(), item: z.string().min(3).max(40).optional() }).strict();
const HoldBody = z.object({ stopped: z.boolean() }).strict();
const ValuesBody = z.object({ values: z.record(z.string(), z.array(z.string().min(1).max(60)).max(20)), person: z.string().min(3).optional() }).strict();

export function installRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/jobs/templates', summary: "The job templates an admin may install (VAN-3106): each agent template the runtime told the hub of that runs as a space or personal job", tag: 'jobs' });
  app.get('/jobs/templates', async (c) => {
    const p = requireRoom(principal(c), 'jobs', 'read');
    return c.json({ templates: await jobTemplates(ctx, p) });
  });

  reg.add({ method: 'get', path: '/jobs/shipped', summary: "The jobs Vantage ships, at this hub's release (ORC-0060 point 5, VAN-3216): each job's template as the runtime takes it, and the shelf tools they name at the levels Vantage's API has. The runtime lays the estate's wiring on top", tag: 'jobs' });
  app.get('/jobs/shipped', (c) => {
    principal(c);
    return c.json({ product: 'vantage', release: HUB_VERSION, templates: [...shippedJobs().values()].map((j) => ({ name: j.name, version: j.version, text: j.template })), shelf: shippedShelf() });
  });

  reg.add({ method: 'get', path: '/jobs/shipped/{name}', summary: 'One job Vantage ships: its template as the runtime takes it, its trigger, and its rubric', tag: 'jobs' });
  app.get('/jobs/shipped/:name', (c) => {
    principal(c);
    const job = shippedJob(c.req.param('name'));
    if (!job) throw new HttpError(404, `Vantage ships no job ${c.req.param('name')}; GET /jobs/shipped lists them`);
    return c.json({ name: job.name, version: job.version, runs: job.runs, trigger: job.trigger, private: job.private, rubric: job.rubric, text: job.template });
  });

  reg.add({ method: 'get', path: '/jobs/settings', summary: "The models a job may pick, the model the estate names as its strongest, and the organization's monthly cap on what jobs spend", tag: 'jobs' });
  app.get('/jobs/settings', async (c) => c.json(await jobSettings(ctx.db, principal(c).orgId)));

  reg.add({ method: 'put', path: '/jobs/settings', summary: "Set the models a job may pick, the model the estate names as its strongest (an install whose model is the word strongest runs on it), and the organization's monthly cap on what jobs spend, in US dollars (admin)", tag: 'jobs', body: { models: 'model names', strongest: 'a model name, or null for none', cap: 'dollars a month, or null for none' } });
  app.put('/jobs/settings', async (c) => c.json(await putJobSettings(ctx, principal(c), await body(c, JobSettingsSchema))));

  reg.add({ method: 'get', path: '/installs', summary: "The job installs the caller sees, each with its meter: what its runs cost this month and by month, from the hub's own turns, what they changed here, and how a reviewer graded them (every install for an admin)", tag: 'jobs', query: ['workspace'] });
  app.get('/installs', async (c) => {
    const p = principal(c);
    const slug = c.req.query('workspace');
    const ws = slug ? await requireWorkspace(ctx.db, p, slug, 'viewer') : undefined;
    const read = await metered(ctx, p.orgId, await visibleInstalls(ctx, p, ws?.id));
    return c.json({ installs: read.installs.map((i) => ({ ...i, meter: meterJson(i.meter) })), catalog: read.catalog, ...(read.error ? { error: read.error } : {}) });
  });

  reg.add({ method: 'post', path: '/installs', summary: "Install a job template into one space, off (admin; VAN-3106). A personal job names the people it serves, each of whom turns it on; with request, the request item is resolved in the same act, and with on: true beside it the job is turned on for whoever asked, named as its people where none are (VAN-3155). A space live template installs the same way and is no job (ORC-0067): it takes only space and template, its space's owner turns it on, and it gives Sprout its tools for each person who belongs there", tag: 'jobs', body: { workspace: 'slug', template: 'template name', people: 'addresses (personal)', acts: 'suggest|do', model: 'an allowed model, or null for the template\'s', budget: '{amount: US dollars, per: 7d | 36h}: what its runs may spend over a rolling window (VAN-3119)', guidance: 'text', trigger: '{on: journal} | {on: item, events, kinds} | {on: schedule, cron}', request: 'request item key', on: 'true, with request: turn it on for whoever asked' }, responses: { '201': 'installed' } });
  app.post('/installs', async (c) => {
    const input = await body(c, InstallSchema);
    const i = await (input.on ? installFor : installJob)(ctx, principal(c), input);
    return c.json((await viewsOf(ctx, [i]))[0], 201);
  });

  reg.add({ method: 'get', path: '/installs/{id}', summary: "One install as the runtime reads it back before a run: its template, space, mode, model, budget ({amount, per} or null, VAN-3119), whether it is on and who turned it on, and with person the one it names (a live install: the person when they belong to its space), and with serves the copy of its template that runs, or why none does (ORC-2008). The runtime's own agent reads every install; anyone else one they may see", tag: 'jobs', query: ['person'] });
  app.get('/installs/:id', async (c) => c.json(await readBack(ctx, principal(c), c.req.param('id'), c.req.query('person'))));

  reg.add({ method: 'get', path: '/installs/{id}/history', summary: "An install's history, oldest first: each act, who did it, and for a switch for whom", tag: 'jobs' });
  app.get('/installs/:id/history', async (c) => {
    const p = principal(c);
    const i = await visibleInstall(ctx, p, c.req.param('id'));
    const events = await installEvents(ctx.db, i.id);
    const who = await addressesOf(ctx, events.flatMap((e) => [e.actorId, e.data.type === 'switched' ? (e.data.person ?? null) : null]));
    return c.json({ events: events.map((e) => ({ at: e.at, by: e.actorId ? (who.get(e.actorId) ?? e.actorId) : null, ...e.data, ...(e.data.type === 'switched' && e.data.person ? { person: who.get(e.data.person) ?? e.data.person } : {}) })) });
  });

  reg.add({ method: 'patch', path: '/installs/{id}', summary: "Change how an install acts: its space owner or an admin sets acts, model, budget, guidance, and a triage agent's outside; only an admin sets trigger and people", tag: 'jobs', body: { acts: 'suggest|do', model: 'an allowed model, or null', budget: '{amount: US dollars, per: 7d | 36h}, or null: what its runs may spend over a rolling window, which the runtime holds its runs to in place of its template\'s (VAN-3119)', guidance: 'text', outside: "strict|open, a triage agent's alone: how it weighs a request from outside the space's team (VAN-3210)", trigger: 'trigger (admin)', people: 'addresses (admin, personal)' } });
  app.patch('/installs/:id', async (c) => {
    const i = await changeInstall(ctx, principal(c), c.req.param('id'), await body(c, ChangeBody));
    return c.json((await viewsOf(ctx, [i]))[0]);
  });

  reg.add({ method: 'post', path: '/installs/{id}/switch', summary: "Turn a job on or off. A space job is its owner's switch or an admin's; a personal job is each named person's own, or an admin's for any of them (person). It asks no one anything: a personal job whose person the runtime holds no grant for waits for that person's next visit to the hub (people[].waits). With request, it turns the job on for whoever asked, naming them first where a personal job does not (admin), and resolves the request in the same act with a public note that says what is on and where to find it (VAN-3155)", tag: 'jobs', body: { on: 'true|false', person: 'address (admin, personal)', request: 'request item key, with on: true' } });
  app.post('/installs/:id/switch', async (c) => {
    const input = await body(c, SwitchBody);
    const [p, id] = [principal(c), c.req.param('id')];
    if (input.request && (!input.on || input.person)) throw badRequest('request turns the job on for whoever asked, so it takes on: true and no person');
    return c.json((await viewsOf(ctx, [input.request ? await switchFor(ctx, p, id, input.request) : await switchInstall(ctx, p, id, input.on, input.person)]))[0]);
  });

  reg.add({ method: 'post', path: '/installs/{id}/run', summary: "Run a job once, now, by hand: a personal job's person for themselves, or an admin for a person it serves (person); a space job's owner or an admin. The job must be on, and a budget still holds it back (held). With ask, the run is told what to do this once. With item, a job that finished work starts runs for that one done item in its space, and reads its pieces as a run the hub starts does", tag: 'jobs', body: { person: 'address (admin, personal)', ask: 'what to do this once, up to 1000 characters', item: "a done item's key (a job that finished work starts)" } });
  app.post('/installs/:id/run', async (c) => c.json(await runNow(ctx, principal(c), c.req.param('id'), await body(c, RunBody)), 202));

  reg.add({ method: 'post', path: '/jobs/runs/{run}/report', summary: "Hand in a fenced job's run report (VAN-2026): its runtime keeps none of the run's words, and the hub keeps them as the run's page in its person's restricted area, in a folder named for the job, linked from the Inbox. Called as the run's person with the run's headers, for a run this hub fired from a fenced install; a run keeps one report, and a second hand-in answers the first", tag: 'jobs', body: { summary: 'what the run did', left: 'lines: what it left undone', review: 'lines: what its person should look at', files: '[{name, text}]: text files the run left, each kept as a page beside the report' }, responses: { '200': 'kept; the answer names the report page and the file pages', '403': 'not this run, not its install, or not its person', '409': 'its person has no restricted area' } });
  app.post('/jobs/runs/:run/report', async (c) => c.json(await keepReport(ctx, principal(c), c.req.param('run'), await body(c, ReportSchema))));

  reg.add({ method: 'put', path: '/installs/{id}/values', summary: "Pick values for the settings a job's template offers (VAN-3112), such as when a briefing runs: a personal job's person their own, or an admin for them (person); a space job's owner, or an admin, for the space", tag: 'jobs', body: { values: '{setting: [choice names]}', person: 'address (admin, personal)' } });
  app.put('/installs/:id/values', async (c) => {
    const input = await body(c, ValuesBody);
    return c.json((await viewsOf(ctx, [await setValues(ctx, principal(c), c.req.param('id'), input.values, input.person)]))[0]);
  });

  reg.add({ method: 'get', path: '/jobs/rules', summary: 'The rules that install a template into every space of a kind (admin; VAN-3112)', tag: 'jobs' });
  app.get('/jobs/rules', async (c) => c.json({ rules: await liveRules(ctx.db, requireRoom(principal(c), 'jobs', 'read').orgId) }));

  reg.add({ method: 'post', path: '/jobs/rules', summary: "Install a template into every space of a kind, now and as each is made or changed to fit (admin; VAN-3112). Each install starts off, unless on: true turns each space job on as the rule's maker", tag: 'jobs', body: { template: 'template name', fit: 'personal | team | program | program:<key> | scope:<key> | workspace:<slug>', on: 'true to turn each space job on as it is installed', acts: 'suggest|do', model: 'an allowed model, or null', budget: '{amount: US dollars, per: 7d | 36h}', guidance: 'text', outside: 'strict|open, for a triage template', trigger: 'what fires each install, as an install takes it; none is the template\'s default' }, responses: { '201': 'the rule and what it installed' } });
  app.post('/jobs/rules', async (c) => c.json(await makeRule(ctx, principal(c), await body(c, RuleSchema)), 201));

  reg.add({ method: 'patch', path: '/jobs/rules/{id}', summary: "Change a rule's settings (admin; VAN-3210): each install it made that still holds the rule's old value takes the new one, and one its space changed keeps its own and reads as differing from its rule", tag: 'jobs', body: { acts: 'suggest|do', budget: '{amount: US dollars, per: 7d | 36h}, or null', guidance: 'text', outside: "strict|open: how a triage agent weighs a request from outside the space's team" }, responses: { '200': 'the rule, the installs it moved, and those that kept their own value' } });
  app.patch('/jobs/rules/:id', async (c) => c.json(await changeRule(ctx, principal(c), c.req.param('id'), await body(c, RuleChangeSchema))));

  reg.add({ method: 'delete', path: '/jobs/rules/{id}', summary: 'Take a rule away (admin), and with it the installs it made; an install made by hand stays', tag: 'jobs' });
  app.delete('/jobs/rules/:id', async (c) => c.json(await removeRule(ctx, principal(c), c.req.param('id'))));

  reg.add({ method: 'delete', path: '/installs/{id}', summary: 'Remove an install (admin): it fires no more, and its template agent no longer reaches the space through it', tag: 'jobs' });
  app.delete('/installs/:id', async (c) => {
    const i = await removeInstall(ctx, principal(c), c.req.param('id'));
    return c.json({ id: i.id, removedAt: i.removedAt });
  });

  reg.add({ method: 'put', path: '/workspaces/{slug}/jobs', summary: "Stop every job in a space at once, or let them run again: its owner's switch or an admin's", tag: 'jobs', body: { stopped: 'true|false' } });
  app.put('/workspaces/:slug/jobs', async (c) => {
    const input = await body(c, HoldBody);
    const r = await holdWorkspace(ctx, principal(c), c.req.param('slug'), input.stopped);
    return c.json({ stopped: r.held });
  });

  return app;
}
