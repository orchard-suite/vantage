/**
 * The hub's metrics, named by OpenTelemetry's semantic conventions where
 * one exists and `vantage.<what>` where none does. Instruments come from
 * the global meter, which is a no-op until `startTelemetry` registers an
 * exporting provider, so tests and local runs record nothing.
 */
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { metrics, type Counter, type Histogram, type Meter } from '@opentelemetry/api';
import type { Db } from './db/db.ts';
import { HUB_VERSION } from './version.ts';
import { spendByPerson } from './revise/usage.ts';
import { measureCounts } from './sprout/measures.ts';
import { monthStart } from './day.ts';
import { laneWaits, type Lane } from './worker/lanes.ts';
import { goMeasures, idleMeasures } from './tracking/go-measures.ts';
import { badgeMeasures, LOOKS } from './badges/measures.ts';
import { cardMeasures, MISSES } from './tracking/card-misses.ts';
import { PLAN_STANDS, planMeasures, runMeasures } from './tracking/plan-measures.ts';

export interface HubMetrics {
  /** One per finished job, by `task` (the job kind) and `outcome`. */
  readonly jobs: Counter;
  /** One per ask for a job, in seconds the claim took, by `found` (true when it took one) (VAN-4002). */
  readonly jobClaim: Histogram;
  /** One per request that carried a sign-in, by `outcome` (ok, refused, expired, revoked) and `surface`. */
  readonly auth: Counter;
  /** One per request the hub refused on policy, by `reason` (guard/watch.ts has the list). */
  readonly refusals: Counter;
  /** One per caller that tried many different things it may not have, by `kind` (keys, passcode, probing). */
  readonly suspected: Counter;
  /** One per search the hub answered, by `door` (web, tools, cli, api, sprout), `who` (person, agent), and `outcome` (found, missed); never its words. */
  readonly searches: Counter;
  /** One per telemetry batch a browser posts, by `outcome`. */
  readonly browserBatches: Counter;
  /** One per render, in seconds from its start until its picture is stored, by `pass` (`picture`) and `trigger`. */
  readonly renderPass: Histogram;
  /** One per saved version, in seconds from the save until its first picture is stored. */
  readonly firstPicture: Histogram;
  /** One per organization a new release has redrawn, in seconds from its first document to its last, by `release`. */
  readonly releaseRedraw: Histogram;
  /** One per diagram drawn from a description that ends, by `outcome` (ready, failed). */
  readonly generations: Counter;
  /** Tokens generations, Sprout's turns, and small asks spent on the organization's model API, by `model` and `direction` (input, output, cache_read, cache_write). */
  readonly aiTokens: Counter;
  /** One per Sprout turn that ends, by `outcome` (done, stopped, failed) and `model`. */
  readonly sproutTurns: Counter;
  readonly sproutSkillUses: Counter;
  readonly aiAsks: Counter;
  /** How long a Sprout turn ran, by `outcome`. */
  readonly sproutTurnTime: Histogram;
  /** What Sprout's turns cost on the organization's model API, in US dollars, by `model`. */
  readonly sproutCost: Counter;
  /** One per Sprout turn a limit cut short, by `limit` (steps, cost, allowance) (VAN-5033). */
  readonly sproutLimited: Counter;
  /** Conversations opened, by where from: a card's item, a job's run, or a new chat (VAN-5039). */
  readonly sproutOpened: Counter;
  /** One per message a person wrote to Sprout beside another app's page, by `app`, its host; never its words (VAN-5030). */
  readonly sproutBeside: Counter;
  /** One per step of an act held for its person's Send, by `outcome` (held, sent, cancelled, failed) and `via` (hub, gate). */
  readonly sproutActs: Counter;
  /** How long a hosted conversation's opening ask waited for a ready host, by `host` (machine, shared) and `template`. */
  readonly sproutHostReady: Histogram;
  /** How long a hosted conversation's opening ask waited for the agent's first word, by `host` and `template`. */
  readonly sproutHostFirstWord: Histogram;
  /** One per live session the hub asked the runtime's gate for, by `outcome` (opened, failed). */
  readonly liveSessions: Counter;
  /** One per call Sprout made to a tool at the runtime's gate, by `state` (succeeded, failed, waiting, ended, unreachable). */
  readonly liveCalls: Counter;
  /** One per read of a person's day (VAN-3157), by `source` and `outcome` (read, kept, sign-in, off, failed). */
  readonly dayReads: Counter;
  /** How long one source took to read a person's day, by `source`. */
  readonly dayReadTime: Histogram;
  /** One per call a day source made to a product at the gate, by `source` and `state`. */
  readonly dayCalls: Counter;
  /** One per presence beat a viewer posts, by `outcome` (sent, limited, too_large). */
  readonly presenceBeats: Counter;
  /** One per presence change a viewer reports, by `event` (join, leave, follow, unfollow) and `reader` (member, guest). */
  readonly presence: Counter;
  /** One per ruling on a proposed record, by `outcome` (accepted, declined). */
  readonly decisionRulings: Counter;
  /** One per thing a job made or moved for a person, and per move a person undid or dismissed, by `template` and `outcome` (made, moved, undone, dismissed) (VAN-5022). */
  readonly jobActs: Counter;
  /** One per finished turn the hub took in or its journal job settled, by `source` (laptop, thread, sprout) and `outcome` (received, written, passed) (JNL-5002). */
  readonly journalTurns: Counter;
  /** How long a turn waited from its end until its journal job settled it, in seconds, by `source` and `outcome` (JNL-5002). */
  readonly journalTurnLag: Histogram;
  readonly policyChanges: Counter;
  readonly steeringChanges: Counter;
  readonly governanceFindings: Counter;
  /** One per voice walkthrough saved, refused, or deleted, by `outcome`. */
  readonly recordings: Counter;
  /** Audio bytes voice walkthroughs put in the blob store and gave back, by `action` (stored, released). */
  readonly recordingBytes: Counter;
  /** One per person a comment newly mentions and tells, by `surface`. */
  readonly mentions: Counter;
  /** Emails that told someone a step of a request, by `outcome` (sent, failed) (VAN-3155). */
  readonly requestNotices: Counter;
  /** What people sent back to the hub, by `kind` (reply, mail), `outcome` (taken, held, dropped, refused), and `reason` (VAN-3155). */
  readonly answers: Counter;
  /** One per reaction put on or taken off a box, by `kind` and `change` (add, remove). */
  readonly reactions: Counter;
  /** One per agent tool call, by `tool`, `outcome` (ok, error), and `listed` (core, on_demand). */
  readonly agentCalls: Counter;
  /** Characters agent tool calls took and answered, by `tool` and `direction` (in, out, binary_out). The cost an agent pays to work here. */
  /** Things the search index took or refused, by outcome (VAN-3084). */
  readonly indexPushes: Counter;
  readonly agentChars: Counter;
  /** One per badge or level a person earned, by `look` (badge, first) (VAN-5102). */
  readonly badges: Counter;
  /** Looks the hub took at a step's check (VAN-3188). */
  readonly stepLooks: Counter;
}

const SECONDS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];
/** Render times, with edges at the 4 s target a person waits for a picture and the 1 to 2 s objective. */
const RENDER_SECONDS = [0.5, 1, 1.5, 2, 3, 4, 6, 10, 30, 60, 120, 300];
/** A host's start, from a warm sandbox in a second to a pod pulled cold in minutes. */
const START_SECONDS = [0.25, 0.5, 1, 2, 3, 5, 8, 13, 20, 30, 45, 60, 90, 120, 300];

/** For the seams a call crosses many times (a query, a file, a host), down to a millisecond. */
const FINE_SECONDS = [0.001, 0.0025, ...SECONDS];

/**
 * What the load ledger times, as metrics by the minute (VAN-6005). The load
 * ledger notes each timing once, here and in the ledger. No name carries a
 * person, an agent, a token, or a workspace: the ledger answers who.
 */
export interface LoadMetrics {
  /** One per request, in seconds, by route pattern, method, and status. */
  readonly request: Histogram;
  /** One per agent tool call, in seconds, by `tool` and `outcome` (ok, error). */
  readonly tool: Histogram;
  /** One per finished job, in seconds, by `task` (the job kind) and `outcome` (done, failed). */
  readonly job: Histogram;
  /** One per job taken, in seconds from when it was due until a worker took it, by `task`. */
  readonly jobWait: Histogram;
  /** One per file store call, in seconds, by `operation` (put, get, size, delete, list) and `outcome` (ok, error). */
  readonly files: Histogram;
  /** One per outbound call, in seconds, by `server.address` and `outcome` (ok, error, throttled). */
  readonly outbound: Histogram;
  /** One per part of a piece of work, in seconds, by `area` (people, agents, in, jobs) and `part` (db, files, render, outbound, own). */
  readonly part: Histogram;
}

export function createLoadMetrics(meter: Meter = hubMeter()): LoadMetrics {
  const histogram = (name: string, description: string, buckets: number[] = FINE_SECONDS): Histogram => meter.createHistogram(name, { unit: 's', description, advice: { explicitBucketBoundaries: buckets } });
  return {
    request: histogram('http.server.request.duration', 'Duration of HTTP server requests.', SECONDS),
    tool: histogram('vantage.agent.call.duration', 'How long an agent tool call took, by tool and result.'),
    job: histogram('vantage.job.duration', 'How long a worker job ran, by task and result.', SECONDS),
    jobWait: histogram('vantage.job.wait.duration', 'From when a job was due until a worker took it, by task.', SECONDS),
    files: histogram('vantage.files.duration', 'How long a file store call took, by operation and result.'),
    outbound: histogram('http.client.request.duration', 'Duration of outbound HTTP calls, by host and result.'),
    part: histogram('vantage.work.part.duration', 'Time a piece of work spent in each part, by area and part; own is what the hub did itself.'),
  };
}

/**
 * Marks a change to an organization's settings, by `setting` (its key), so a
 * chart shows where the hub changed beside where a release did. Settings
 * change rarely, so the counter is taken from the global meter at the time.
 */
export function markSettingsChange(setting: string): void {
  hubMeter().createCounter('vantage.settings.changes', { description: "Changes to an organization's settings, by setting." }).add(1, { setting });
}

export function hubMeter(): Meter {
  return metrics.getMeter('vantage-hub', HUB_VERSION);
}

export function createHubMetrics(meter: Meter = hubMeter()): HubMetrics {
  meter.createObservableGauge('vantage.build_info', { description: 'Always 1; the version label is the running release.' }).addCallback((r) => r.observe(1, { version: HUB_VERSION }));
  return {
    jobs: meter.createCounter('vantage.jobs', { description: 'Worker jobs finished, by task and result.' }),
    jobClaim: meter.createHistogram('vantage.jobs.claim.duration', { unit: 's', description: 'How long a worker took to claim a job from the queue, by whether it found one.', advice: { explicitBucketBoundaries: FINE_SECONDS } }),
    auth: meter.createCounter('vantage.auth', { description: 'Requests that carried a sign-in, by result (ok, refused, expired, revoked) and surface.' }),
    refusals: meter.createCounter('vantage.refusals', { description: 'Requests the hub refused, by reason: unsigned, forbidden, limited, cross_site, passcode, guest_link, device_code, sign_in_code, refresh_reused.' }),
    suspected: meter.createCounter('vantage.abuse.suspected', { description: 'Callers that tried many different things they may not have, by kind: keys, passcode, probing.' }),
    searches: meter.createCounter('vantage.searches', { description: 'Searches answered, by door, by a person or an agent, and by whether anything was found.' }),
    browserBatches: meter.createCounter('vantage.browser.batches', { description: "Telemetry batches from readers' browsers, by result." }),
    renderPass: meter.createHistogram('vantage.render.pass.duration', { unit: 's', description: 'How long one render pass took until its picture was stored.', advice: { explicitBucketBoundaries: RENDER_SECONDS } }),
    firstPicture: meter.createHistogram('vantage.render.first_picture.duration', { unit: 's', description: 'From a save until the first picture of the new version was stored.', advice: { explicitBucketBoundaries: RENDER_SECONDS } }),
    releaseRedraw: meter.createHistogram('vantage.release.redraw.duration', { unit: 's', description: 'How long a new release took to redraw every document an older one drew.', advice: { explicitBucketBoundaries: [10, 30, 60, 120, 300, 600, 1800, 3600] } }),
    generations: meter.createCounter('vantage.generations', { description: 'Diagrams drawn from a description that ended, by result.' }),
    aiTokens: meter.createCounter('vantage.ai.tokens', { unit: '{token}', description: "Tokens generations, Sprout's turns, and small asks spent on the organization's model API, by model and direction." }),
    sproutTurns: meter.createCounter('vantage.sprout.turns', { description: 'Sprout turns that ended, by result and model.' }),
    aiAsks: meter.createCounter('vantage.ai.asks', { description: 'Small asks on a page (reword, title, summary) that ended, by ask and result.' }),
    sproutSkillUses: meter.createCounter('vantage.sprout.skill_uses', { description: 'Skills a Sprout turn used, by `origin`: space, or installed, which the packs of its person brought.' }),
    sproutTurnTime: meter.createHistogram('vantage.sprout.turn.duration', { unit: 's', description: 'How long a Sprout turn ran, by result.' }),
    sproutCost: meter.createCounter('vantage.sprout.cost', { unit: 'USD', description: "What Sprout's turns cost on the organization's model API, by model." }),
    sproutLimited: meter.createCounter('vantage.sprout.turns.limited', { description: 'Sprout turns a limit cut short, by the limit: steps, the cost of one turn, or what its person or the organization had left.' }),
    sproutOpened: meter.createCounter('vantage.sprout.conversations.opened', { description: 'Sprout conversations opened, by where from: item (Ask on an Inbox card), step (the Sprout button of a step), run (Ask on a job run), start (Start on an item: its run), host (a chat on a machine its person named), shared (a new chat on the shared host), prompt (Open in Sprout on a prompt in a page), or day (the conversation for the day, at its first message).' }),
    sproutBeside: meter.createCounter('vantage.sprout.messages.beside', { description: "Messages people wrote to Sprout in the panel beside another app's page, by that app's host." }),
    sproutActs: meter.createCounter('vantage.sprout.acts', { description: "Acts Sprout made that waited for their person's Send, by result and by whose tool." }),
    sproutHostReady: meter.createHistogram('vantage.sprout.host.ready', { unit: 's', description: "How long a hosted conversation's opening ask waited for a ready host, by kind of host and template.", advice: { explicitBucketBoundaries: START_SECONDS } }),
    sproutHostFirstWord: meter.createHistogram('vantage.sprout.host.first_word', { unit: 's', description: "How long a hosted conversation's opening ask waited for the agent's first word, by kind of host and template.", advice: { explicitBucketBoundaries: START_SECONDS } }),
    liveSessions: meter.createCounter('vantage.live.sessions', { description: "Live sessions the hub asked the runtime's gate for, by result." }),
    liveCalls: meter.createCounter('vantage.live.calls', { description: "Calls Sprout made to a tool at the runtime's gate, by state." }),
    dayReads: meter.createCounter('vantage.day.reads', { description: "Reads of a person's day, by source and result." }),
    dayReadTime: meter.createHistogram('vantage.day.read.time', { unit: 's', description: "How long one source took to read a person's day, by source.", advice: { explicitBucketBoundaries: SECONDS } }),
    dayCalls: meter.createCounter('vantage.day.calls', { description: "Calls a day source made to a product through the runtime's gate, by source and state." }),
    presenceBeats: meter.createCounter('vantage.presence.beats', { description: 'Presence beats viewers posted, by result.' }),
    presence: meter.createCounter('vantage.presence.events', { description: 'Readers joining, leaving, and following each other in a document, by event and reader kind.' }),
    decisionRulings: meter.createCounter('vantage.decision.rulings', { description: 'Rulings on proposed records, by result and by who acted (person, deputy, agent, admin).' }),
    policyChanges: meter.createCounter('vantage.policy.changes', { description: 'Ruling policy layers and deputies changed (VAN-2016).' }),
    steeringChanges: meter.createCounter('vantage.steering.changes', { description: 'Scopes whose steering changed: caps, floors, shares, or lineup (VAN-3086).' }),
    governanceFindings: meter.createCounter('vantage.governance.findings', { description: 'Governance findings the hub worked out, by kind (VAN-2017).' }),
    recordings: meter.createCounter('vantage.recordings', { description: 'Voice walkthroughs saved, refused, or deleted, by result.' }),
    recordingBytes: meter.createCounter('vantage.recording.bytes', { unit: 'By', description: 'Audio bytes voice walkthroughs stored in and released from the blob store, by action.' }),
    mentions: meter.createCounter('vantage.mentions', { description: 'People a comment newly mentioned and told, by surface.' }),
    requestNotices: meter.createCounter('vantage.request.notices', { description: 'Emails that told someone a step of a request, by `outcome`: sent, or failed (VAN-3155).' }),
    answers: meter.createCounter('vantage.answers', { description: 'Replies to a notice and mail to a space, by `kind`, `outcome` (taken, held, dropped, refused), and `reason` (VAN-3155).' }),
    reactions: meter.createCounter('vantage.reactions', { description: 'Reactions put on or taken off boxes, by kind and change.' }),
    agentCalls: meter.createCounter('vantage.agent.calls', { description: 'Agent tool calls, by tool, result, and whether the tool is in the core list.' }),
    journalTurns: meter.createCounter('vantage.journal.turns', { description: 'Finished turns the hub took in for a journal job, and how the job settled them, by source and `outcome`: received, written, passed (JNL-5002).' }),
    journalTurnLag: meter.createHistogram('vantage.journal.turn_lag', { unit: 's', description: "Seconds from a turn's end until its journal job settled it, by source and result (JNL-5002).", advice: { explicitBucketBoundaries: [60, 300, 600, 1800, 3600, 7200, 21600, 86400] } }),
    jobActs: meter.createCounter('vantage.job.acts', { description: 'What jobs did for people and what became of it, by template and `outcome`: made, moved, undone, dismissed (VAN-5022).' }),
    indexPushes: meter.createCounter('vantage.index.pushes', { description: 'Things the search index took or refused, by `outcome`: put, removed, failed (VAN-3084).' }),
    agentChars: meter.createCounter('vantage.agent.chars', { unit: '{character}', description: 'Characters agent tool calls took and answered, by tool and direction.' }),
    badges: meter.createCounter('vantage.badges.earned', { description: 'Badges and levels people earned, by `look`: badge or first. Practice and an opening count none (VAN-5102).' }),
    stepLooks: meter.createCounter('vantage.step.looks', { description: "Looks the hub took at a step's check, by `when` (made: the card was made; opened: its person opened it; asked: they pressed Check again; event: an event named the thing; saved: the hub saved something; net: the clock; run: a connector's own run) and `outcome`: found (the step ended), not-yet, cannot-see, or queued (a connector's run was queued)." }),
  };
}

/**
 * The process's own health under OpenTelemetry's runtime names: CPU time by
 * state, memory by kind, and how late the event loop ran (high means a
 * render or a parse held it) since the last export.
 */
export function observeProcess(meter: Meter = hubMeter()): void {
  const loop = monitorEventLoopDelay({ resolution: 10 });
  loop.enable();
  meter.createObservableCounter('process.cpu.time', { unit: 's', description: 'CPU time the process used, by state.' }).addCallback((r) => {
    const cpu = process.cpuUsage();
    r.observe(cpu.user / 1e6, { 'process.cpu.state': 'user' });
    r.observe(cpu.system / 1e6, { 'process.cpu.state': 'system' });
  });
  meter.createObservableGauge('process.memory.usage', { unit: 'By', description: 'Memory the process holds, by kind.' }).addCallback((r) => {
    const m = process.memoryUsage();
    r.observe(m.rss, { 'process.memory.kind': 'rss' });
    r.observe(m.heapUsed, { 'process.memory.kind': 'heap_used' });
    r.observe(m.heapTotal, { 'process.memory.kind': 'heap_total' });
    r.observe(m.external, { 'process.memory.kind': 'external' });
  });
  const p99 = meter.createObservableGauge('nodejs.eventloop.delay.p99', { unit: 's', description: 'How late the event loop ran since the last export, 99th percentile.' });
  const max = meter.createObservableGauge('nodejs.eventloop.delay.max', { unit: 's', description: 'The longest the event loop was held since the last export.' });
  // One callback reads both before the window resets, so neither sees the other's reset.
  meter.addBatchObservableCallback((r) => {
    r.observe(p99, loop.count > 0 ? loop.percentile(99) / 1e9 : 0);
    r.observe(max, loop.count > 0 ? loop.max / 1e9 : 0);
    loop.reset();
  }, [p99, max]);
}

/**
 * Reports how far behind the search index is (the age of the oldest change
 * it has not taken), how many changes wait after a failed push, and the
 * last nightly count of items on each side, read at each export (VAN-3084).
 */
export function observeIndex(db: Db, meter: Meter = hubMeter()): void {
  meter.createObservableGauge('vantage.index.lag', { unit: 's', description: 'Age of the oldest change the search index has not taken.' }).addCallback(async (r) => {
    const rows = await db.query<{ s: number | null }>('select extract(epoch from now() - min(created_at))::float8 as s from index_feed').catch(() => undefined);
    if (rows) r.observe(Math.max(0, Number(rows[0]?.s ?? 0)));
  });
  meter.createObservableGauge('vantage.index.waiting', { description: 'Changes waiting for another try after the search index refused them.' }).addCallback(async (r) => {
    const rows = await db.query<{ n: string }>('select count(*)::text as n from index_feed where attempts > 0').catch(() => undefined);
    if (rows) r.observe(Number(rows[0]?.n ?? '0'));
  });
  meter.createObservableGauge('vantage.index.items', { description: 'Items at the last nightly check, by collection and side: vantage (what should be indexed), ledger (what the hub pushed), held (what the index holds).' }).addCallback(async (r) => {
    const rows = await db.query<{ collection: string; vantage: number; ledger: number; held: number }>('select collection, sum(vantage)::int as vantage, sum(ledger)::int as ledger, sum(held)::int as held from index_parity group by collection').catch(() => undefined);
    for (const p of rows ?? []) for (const side of ['vantage', 'ledger', 'held'] as const) r.observe(p[side], { collection: p.collection, side });
  });
}

/**
 * Reports the jobs that are due and not yet claimed, each lane's due jobs
 * and how long its oldest has waited, and the dead rows in the table
 * workers claim from, read at each export (VAN-4002).
 */
export function observeQueue(db: Db, lanes: readonly Lane[], meter: Meter = hubMeter()): void {
  const wait = meter.createObservableGauge('vantage.jobs.lane.wait', { unit: 's', description: "How long each lane's oldest due job has waited, by lane: the number a lane scales on." });
  const due = meter.createObservableGauge('vantage.jobs.lane.due', { description: 'Jobs due in each lane that a worker could take now, by lane.' });
  meter.addBatchObservableCallback(async (r) => {
    const waits = await laneWaits(db, lanes).catch(() => undefined);
    for (const [lane, w] of Object.entries(waits ?? {})) {
      r.observe(wait, w.waitSeconds, { lane });
      r.observe(due, w.due, { lane });
    }
  }, [wait, due]);
  meter.createObservableGauge('vantage.jobs.dead_rows', { description: 'Dead rows in the job table that a vacuum has not yet cleared.' }).addCallback(async (r) => {
    const rows = await db.query<{ n: string }>("select n_dead_tup::text as n from pg_stat_user_tables where relname = 'jobs'").catch(() => undefined);
    if (rows?.[0]) r.observe(Number(rows[0].n));
  });
  meter.createObservableGauge('vantage.jobs.due', { description: 'Queued jobs whose run time has passed.' }).addCallback(async (r) => {
    // A failed read (the database is down, or closed at shutdown) skips one
    // export; readiness and the request metrics report the outage.
    const rows = await db.query<{ n: string }>("select count(*)::text as n from jobs where state = 'queued' and run_at <= now()").catch(() => undefined);
    if (rows) r.observe(Number(rows[0]?.n ?? '0'));
  });
}

/**
 * Reports what each person spent on the model, in US dollars, at each
 * export: today and this month, by `user` (the person's id) and `span`.
 * This is the one metric that names who, on purpose (VAN-5033 point 9):
 * a limit is a person's, so its gauge is too. It carries an id, never a
 * name or an address, and only people who used the model this month.
 */
export function observeSpend(db: Db, meter: Meter = hubMeter()): void {
  meter.createObservableGauge('vantage.ai.spend', { unit: 'USD', description: 'What a person spent on the model, by user id and span: day (since midnight) or month (since the first), in the estate time zone.' }).addCallback(async (r) => {
    for (const p of (await spendByPerson(db).catch(() => undefined)) ?? []) {
      r.observe(p.day, { user: p.userId, span: 'day' });
      r.observe(p.month, { user: p.userId, span: 'month' });
    }
  });
}

/** Reports each organization's started items by whose move it is, the tries they count, and the longest one has waited on a machine (VAN-5049, VAN-3211). A started item whose move is `none` is a fault the check mends. */
export function observeStarted(db: Db, meter: Meter = hubMeter()): void {
  const open = meter.createObservableGauge('vantage.started.open', { description: 'Open items a person started, by organization and whose move it is: run, machine, person, proof, held, or none.' });
  const tries = meter.createObservableGauge('vantage.started.tries', { description: 'Tries the started items count since each was started, by organization and whose move it is.' });
  const idle = meter.createObservableGauge('vantage.started.idle', { description: 'Started items no agent is on, that wait on nothing and ask nobody, by organization. It is none unless the check that carries started work is at fault.' });
  const waited = meter.createObservableGauge('vantage.started.machine_wait', { unit: 's', description: "The longest a started item has waited on a person's machine since the hub last told it what moved, by organization." });
  meter.addBatchObservableCallback(async (r) => {
    const orgs = new Set<string>();
    for (const m of (await goMeasures(db).catch(() => undefined)) ?? []) {
      orgs.add(m.org);
      r.observe(open, m.open, { org: m.org, move: m.move });
      r.observe(tries, m.tries, { org: m.org, move: m.move });
      if (m.move === 'machine') r.observe(waited, m.waitedSeconds, { org: m.org });
    }
    // Every organization with started work says its count, so none is a zero and never a gap.
    const idles = new Map(((await idleMeasures(db).catch(() => undefined)) ?? []).map((m) => [m.org, m.items]));
    for (const org of orgs) r.observe(idle, idles.get(org) ?? 0, { org });
  }, [open, tries, waited, idle]);
}

/**
 * Reports how the plans build (VAN-3211): each organization's running plans by where their open items stand, the waits the hub
 * wrote in its open plans, kept or taken away by a person, and the last week's runs by whether each left a handoff. Free items
 * beside no builders at work is a plan that does not start; a rising share of removed waits is a hub that derives them poorly.
 */
export function observePlans(db: Db, meter: Meter = hubMeter()): void {
  const items = meter.createObservableGauge('vantage.plans.items', { description: 'Open items a builder takes in running plans, by organization and where each stands: working, asked, held_outside, held_plan, free, or quiet.' });
  const waits = meter.createObservableGauge('vantage.plans.hub_waits', { description: 'Waits the hub wrote in open plans, by organization and state: kept, or removed by a person or their agent.' });
  const runs = meter.createObservableGauge('vantage.runs.ended', { description: 'Runs on items that ended in the last 7 days, by organization and handoff: left or none.' });
  meter.addBatchObservableCallback(async (r) => {
    for (const m of (await planMeasures(db).catch(() => undefined)) ?? []) {
      for (const stands of PLAN_STANDS) r.observe(items, m.items[stands], { org: m.org, stands });
      r.observe(waits, m.hubWaits.kept, { org: m.org, state: 'kept' });
      r.observe(waits, m.hubWaits.removed, { org: m.org, state: 'removed' });
    }
    for (const m of (await runMeasures(db).catch(() => undefined)) ?? []) {
      r.observe(runs, m.handoffs, { org: m.org, handoff: 'left' });
      r.observe(runs, m.runs - m.handoffs, { org: m.org, handoff: 'none' });
    }
  }, [items, waits, runs]);
}

/**
 * Reports whether badges keep up (VAN-5102), for each organization: how
 * long the first person in line has waited to be worked out, and how many
 * people hold a badge or looked at theirs.
 * Never who, and never what one of them holds.
 */
export function observeBadges(db: Db, meter: Meter = hubMeter()): void {
  const wait = meter.createObservableGauge('vantage.badges.wait', { unit: 's', description: "How long the person who waited longest has waited for their badges to be worked out, by organization." });
  const people = meter.createObservableGauge('vantage.badges.people', { description: 'People by organization and `what`: here (signed in), holding (hold a badge), or looked (saw their own, so others may).' });
  meter.addBatchObservableCallback(async (r) => {
    for (const m of (await badgeMeasures(db).catch(() => undefined)) ?? []) {
      r.observe(wait, m.waitSeconds, { org: m.org });
      for (const what of LOOKS) r.observe(people, m[what], { org: m.org, what });
    }
  }, [wait, people]);
}

/**
 * Reports, for each organization, the last week's questions on items, the
 * reading they asked (VAN-0028), and the misses among them, by who wrote the card: agent, job, person, or hub
 * (VAN-0014 point 9). A miss is a card its reader could not act on as
 * written. Misses per hundred questions is one over the other; which
 * writer it was rides on the `card.miss` event, never here.
 */
export function observeCards(db: Db, meter: Meter = hubMeter()): void {
  const questions = meter.createObservableGauge('vantage.cards.questions', { description: 'Questions asked on items in the last 7 days, by organization and who wrote the card: agent, job, person, or hub.' });
  const words = meter.createObservableGauge('vantage.cards.words', { description: 'The median words a question on an item asked its person to read in the last 7 days, by organization and who wrote the card (VAN-0028).' });
  const misses = meter.createObservableGauge('vantage.cards.misses', { description: 'Cards a reader could not act on as written in the last 7 days, by organization, who wrote the card, and miss: explain, question-back, refused-ask, cold-read, cold-title, or cold-write.' });
  meter.addBatchObservableCallback(async (r) => {
    for (const m of (await cardMeasures(db).catch(() => undefined)) ?? []) {
      r.observe(questions, m.questions, { org: m.org, writer: m.writer });
      if (m.words !== undefined) r.observe(words, m.words, { org: m.org, writer: m.writer });
      for (const miss of MISSES) r.observe(misses, m.misses[miss], { org: m.org, writer: m.writer, miss });
    }
  }, [questions, words, misses]);
}

/**
 * Reports the counts behind Sprout's six measures for each organization at
 * each export (VAN-5032): people who took a turn this week and who may,
 * people still using it 30 days after their first turn, turns that called
 * a tool outside the hub, acts held for Send and sent, and the month's cost
 * for each active person. Every count is from the metered turns and the
 * act counts, never a conversation.
 */
export function observeSproutMeasures(db: Db, meter: Meter = hubMeter()): void {
  const g = (name: string, description: string, unit?: string) => meter.createObservableGauge(`vantage.sprout.measure.${name}`, { description, ...(unit ? { unit } : {}) });
  const people = g('people', 'People by window: week (took a turn in the last 7 days), may (may use the hub), kept (still using it 30 days after their first turn), kept_of (whose first turn was 30 days ago or more), month (took a turn this month).');
  const turns = g('turns', 'Sprout turns in the last 30 days, by whether they called a tool outside the hub: outside or all.');
  const acts = g('acts', "Acts kept for a person's Send in the last 30 days, by `outcome`: held or sent.");
  const cost = g('cost_per_person', "This month's Sprout cost for each person who took a turn in it.", 'USD');
  meter.addBatchObservableCallback(async (r) => {
    const all = await measureCounts(db, monthStart()).catch(() => undefined);
    for (const [org, c] of all ?? []) {
      for (const [window, v] of [['week', c.weekly], ['may', c.mayUse], ['kept', c.kept], ['kept_of', c.keptOf], ['month', c.monthPeople]] as const) r.observe(people, v, { org, window });
      r.observe(turns, c.outsideTurns, { org, tool: 'outside' });
      r.observe(turns, c.turns, { org, tool: 'all' });
      r.observe(acts, c.held, { org, outcome: 'held' });
      r.observe(acts, c.sent, { org, outcome: 'sent' });
      if (c.monthPeople) r.observe(cost, c.monthUsd / c.monthPeople, { org });
    }
  }, [people, turns, acts, cost]);
}
