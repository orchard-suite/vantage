/** A job's run tells its person in the hub, and email for jobs is opt in (VAN-6006). */
import { describe, expect, test } from 'bun:test';
import { ran, seeded } from './fixture.ts';
import { makeRule } from './rules.ts';
import { liveInstalls } from './install.ts';
import { endsPass } from './ends.ts';
import { calledBy } from '../audit.ts';
import { notify, notifyPerson, personNotifications, setChannels } from '../notify/notify.ts';

const DISPATCH = { DISPATCH_URL: 'https://dispatch.example.com', DISPATCH_TOKEN: 'dispatch-token' };

async function withJob() {
  const s = await seeded(DISPATCH);
  const { t, ada, bob } = s;
  await makeRule(t.ctx, ada.principal, { template: 'day-brief', fit: 'personal' });
  const install = (await liveInstalls(t.ctx.db, ada.principal.orgId)).find((i) => i.template === 'day-brief' && i.people.some((x) => x.user === bob.principal.userId))!;
  const fire = (run: string, at: Date) => t.ctx.db.query("insert into job_fires (id, org_id, install_id, person, run, cause, at, sent_at) values ($1, $2, $3, $4, $5, '{}', $6, $6)", [`f-${run}`, ada.principal.orgId, install.id, bob.principal.userId, run, at]);
  const mailed = () => s.net.calls.filter((c) => c.url.startsWith(DISPATCH.DISPATCH_URL)).length;
  return { ...s, install, fire, mailed };
}

describe("a job's run and email", () => {
  test("a notice a job's run causes reaches the inbox only, until its person picks email for jobs", async () => {
    const { t, ada, cy, wsId, install, fire, mailed } = await withJob();
    await fire('run-1', new Date());
    const orgId = ada.principal.orgId;
    const mention = { orgId, workspaceId: wsId, userId: cy.principal.userId, kind: 'mention' as const, title: 'You are named', body: 'In a note.' };
    const asRun = <T>(fn: () => Promise<T>) => calledBy({ run: 'run-1', background: { kind: 'routine', ref: install.id } }, fn);

    // A person who picked email for mentions is mailed one from their own call.
    await setChannels(t.ctx, cy.principal.userId, { mention: 'email' });
    await (await notifyPerson(t.ctx, mention)).delivery;
    expect(mailed()).toBe(1);

    // The same notice from the job's run is stored for the inbox and never mailed.
    const held = await asRun(() => notifyPerson(t.ctx, mention));
    await held.delivery;
    expect(held.row?.kind).toBe('mention');
    expect(mailed()).toBe(1);

    // A run the hub never fired is no job's run.
    await (await calledBy({ run: 'run-x', background: { kind: 'routine', ref: install.id } }, () => notifyPerson(t.ctx, mention))).delivery;
    expect(mailed()).toBe(2);

    // Picking email for jobs is the opt in.
    await setChannels(t.ctx, cy.principal.userId, { job: 'email' });
    await (await asRun(() => notifyPerson(t.ctx, mention))).delivery;
    expect(mailed()).toBe(3);

    // A kind turned off stays off, whatever the job pick.
    await setChannels(t.ctx, cy.principal.userId, { mention: 'off' });
    expect((await asRun(() => notifyPerson(t.ctx, mention))).row).toBeNull();
  });

  test("a space's own notice a job's run causes is stored and never sent", async () => {
    const { t, ada, wsId, install, fire, mailed } = await withJob();
    await fire('run-1', new Date());
    const n = { orgId: ada.principal.orgId, workspaceId: wsId, kind: 'publication-failed' as const, title: 'Publication failed', body: 'The target refused it.' };
    await calledBy({ run: 'run-1', background: { kind: 'routine', ref: install.id } }, () => notify(t.ctx, n));
    expect(mailed()).toBe(0);
    await notify(t.ctx, n);
    expect(mailed()).toBe(1);
  });
});

describe("a job's run that ends", () => {
  test('tells its person once, in the inbox, and lets go of a run that never ends', async () => {
    const { t, bob, install, fire, mailed } = await withJob();
    const now = new Date();
    await fire('run-1', now);
    await fire('run-2', now);
    await fire('run-old', new Date(now.getTime() - 25 * 3_600_000));
    // The first run made a page; a run that made nothing would tell nobody (VAN-5040).
    const home = (await t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.id;
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ('a1', $1, 'run-1', $2, 'day-brief', $3, 'made', 'Morning brief', 'document:d1', $4)", [bob.principal.orgId, install.id, bob.principal.userId, home]);
    await ran(t.ctx.db, { install: install.id, run: 'run-1', state: 'done', cost: 0.1, at: now.toISOString() }, { install: install.id, run: 'run-2', state: 'running', cost: 0.1, at: now.toISOString() });
    expect(await endsPass(t.ctx, bob.principal.orgId, now)).toEqual({ told: 1, dropped: 1, open: 1 });
    const jobs = (await personNotifications(t.ctx, bob.principal.userId)).filter((n) => n.kind === 'job');
    expect(jobs.map((n) => n.title)).toEqual(['day-brief finished its run']);
    expect(jobs[0]!.body).toContain(`${t.ctx.config.PUBLIC_URL}/inbox?part=delivered&run=run-1`);
    expect(mailed()).toBe(0);

    // The next pass tells the second when it ends, and never the first again.
    await ran(t.ctx.db, { install: install.id, run: 'run-2', state: 'failed', cost: 0.1, at: now.toISOString() });
    expect(await endsPass(t.ctx, bob.principal.orgId, now)).toEqual({ told: 1, dropped: 0, open: 0 });
    const titles = (await personNotifications(t.ctx, bob.principal.userId)).filter((n) => n.kind === 'job').map((n) => n.title);
    expect(titles.sort()).toEqual(['day-brief ended its run with work left', 'day-brief finished its run']);
    expect(await endsPass(t.ctx, bob.principal.orgId, now)).toEqual({ told: 0, dropped: 0, open: 0 });
  });

  test("hands a scheduled run's summary to its person's journal job, and never a run the journal started or one that delivered (JNL-5003)", async () => {
    const { t, bob, install, fire } = await withJob();
    const now = new Date();
    const setTrigger = (on: object) => t.ctx.db.query('update job_installs set trigger = $2 where id = $1', [install.id, JSON.stringify(on)]);
    const waiting = () => t.ctx.db.query<{ source: string; conversation: string; words: string }>("select source, conversation, words from journal_turns where user_id = $1 and state = 'waiting' order by conversation", [bob.principal.userId]);
    await setTrigger({ on: 'schedule', cron: '0 7 * * *' });
    await fire('run-brief', now);
    // A run's words are what its agent said in the run's conversation; the runtime keeps no summary of it.
    await t.ctx.db.query("insert into sprout_conversation_rows (id, org_id, user_id, job_run, host) values ('cnv-brief', $1, $2, 'run-brief', 'sandbox')", [bob.principal.orgId, bob.principal.userId]);
    await t.ctx.db.query(`insert into sprout_events (conversation_id, seq, body) values ('cnv-brief', 1, '{"kind":"text","turn":"t1","block":0,"delta":"The 10:00 review "}'), ('cnv-brief', 2, '{"kind":"text","turn":"t1","block":0,"delta":"moved to 2:00."}')`);
    await ran(t.ctx.db, { install: install.id, run: 'run-brief', state: 'done', cost: 0.1, at: now.toISOString() });
    await endsPass(t.ctx, bob.principal.orgId, now);
    const sent = await waiting();
    expect(sent.map((w) => [w.source, w.conversation])).toEqual([['job', 'run-brief']]);
    expect(sent[0]!.words).toContain('The 10:00 review moved to 2:00.');

    // A run that delivered a page is shown in the journal as that delivery, never written into it as well (VAN-5071).
    await fire('run-paged', now);
    const home = (await t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and owner_user_id = $1", [bob.principal.userId]))[0]!.id;
    await t.ctx.db.query("insert into job_acts (id, org_id, run, install_id, template, person, kind, title, thing, workspace_id) values ('a-paged', $1, 'run-paged', $2, 'day-brief', $3, 'made', 'Midday brief', 'document:d1', $4)", [bob.principal.orgId, install.id, bob.principal.userId, home]);
    await ran(t.ctx.db, { install: install.id, run: 'run-paged', state: 'done', cost: 0.1, at: now.toISOString(), summary: 'Wrote the midday brief.' });
    await endsPass(t.ctx, bob.principal.orgId, now);
    expect((await waiting()).map((w) => w.conversation)).toEqual(['run-brief']);

    // A job its person's turns start is the journal job itself: its run would feed the journal its own words.
    await setTrigger({ on: 'turns' });
    await fire('run-journal', now);
    await ran(t.ctx.db, { install: install.id, run: 'run-journal', state: 'done', cost: 0.1, at: now.toISOString(), summary: 'Wrote the day.' });
    await endsPass(t.ctx, bob.principal.orgId, now);
    expect((await waiting()).map((w) => w.conversation)).toEqual(['run-brief']);
  });
});
