/** A personal job fires each night at a clock time in its person's own time zone, for that day, and only when their journal changed (VANR-228). */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { changeInstall, installJob, switchInstall } from './install-write.ts';
import { dueInstalls, scheduleDue } from './fire.ts';
import { composed } from '../journal/contract.ts';
import { dayText, writeDay } from '../journal/store.ts';
import { createConversation } from '../sprout/store.ts';
import { SHARED_HOST } from '../sprout/hosts.ts';
import { nightsOwed } from './nights.ts';
import { writePrefs } from '../prefs/repo.ts';
import { workspaceAt } from '../text/workspace-at.ts';

async function night() {
  const s = await seeded();
  const { t, ada, bob } = s;
  const home = await workspaceAt(t.ctx, bob.principal, '~', 'author');
  const coach = await installJob(t.ctx, ada.principal, { workspace: home.slug, template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'nightly', at: '21:00' } });
  await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
  // Bob lives in Berlin: his nine at night is eight in UTC in winter.
  await writePrefs(t.ctx.db, bob.principal.userId, { 'time.zone': 'Europe/Berlin' });
  const write = async (day: string, text: string) => {
    const was = await t.ctx.db.query<{ revision: string }>('select revision from journal_days where workspace_id = $1 and day = $2', [home.id, day]);
    expect((await writeDay(t.ctx, bob.principal, home, day, text, { revision: was[0]?.revision, surface: 'browser' })).status).toBe('saved');
  };
  const fires = () => t.ctx.db.query<{ key: string; event: { data: { trigger: Record<string, unknown> } } }>('select key, event from job_fires order by at');
  return { ...s, home, coach, write, fires, org: ada.principal.orgId };
}

describe('a nightly job', () => {
  test("is due at its clock time in its person's own zone, not the estate's", async () => {
    const { t, coach } = await night();
    expect((await dueInstalls(t.ctx.db, new Date('2026-12-07T20:00:30Z'))).map((d) => d.id)).toContain(coach.id);
    expect((await dueInstalls(t.ctx.db, new Date('2026-12-07T21:00:30Z'))).map((d) => d.id)).not.toContain(coach.id);
  });

  test('fires once for the day it is there, and a night with no journal change spends nothing', async () => {
    const { t, bob, coach, write, fires, org } = await night();
    // Turned on just now, with nothing written since: nothing fires.
    expect((await scheduleDue(t.ctx, org, coach.id, '2026-12-07T20:00'))[0]!.skipped).toContain('their journal did not change');
    await write('2026-12-07', '# 2026-12-07\n\nShipped the restore drill.\n');
    const [fired] = await scheduleDue(t.ctx, org, coach.id, '2026-12-07T20:00');
    expect(fired).toMatchObject({ install: coach.id, person: bob.principal.userId });
    expect(fired!.run).toBeDefined();
    const [kept] = await fires();
    expect(kept!.key).toBe(`night:${coach.id}:${bob.principal.userId}:2026-12-07`);
    expect(kept!.event.data.trigger).toEqual({ on: 'nightly', at: '21:00', day: '2026-12-07', minute: '2026-12-07T20:00' });
    // The next night, with no new words, writes nothing.
    expect((await scheduleDue(t.ctx, org, coach.id, '2026-12-08T20:00'))[0]!.skipped).toContain('their journal did not change');
    expect(await fires()).toHaveLength(1);
  });

  test('that runs every night closes a day away, and goes back for a night that failed or never came', async () => {
    const { t, ada, coach, fires, org } = await night();
    const refuse = (run: string) => t.ctx.db.query("update job_fires set refused = 'no runtime' where run = $1", [run]);
    await t.ctx.db.query("update job_installs set people = jsonb_set(people, '{0,at}', '\"2026-12-05T08:00:00Z\"') where id = $1", [coach.id]);
    await changeInstall(t.ctx, ada.principal, coach.id, { trigger: { on: 'nightly', at: '21:00', each: true } });
    const days = async () => (await fires()).map((f) => f.event.data.trigger['day']);
    // Nothing was written, and it runs; the two days since it was turned on had no night.
    const first = await scheduleDue(t.ctx, org, coach.id, '2026-12-07T20:00');
    expect((await days()).sort()).toEqual(['2026-12-05', '2026-12-06', '2026-12-07']);
    await refuse(first[0]!.run!);
    await scheduleDue(t.ctx, org, coach.id, '2026-12-08T20:00');
    // Only the refused night comes again, beside tonight's.
    expect((await days()).sort()).toEqual(['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-07', '2026-12-08']);
    // A new clock time keeps it running every night.
    expect((await changeInstall(t.ctx, ada.principal, coach.id, { trigger: { on: 'nightly', at: '22:00' } })).trigger).toEqual({ on: 'nightly', at: '22:00', each: true });
  });

  test('goes back for a night whose run ended without saving the day', async () => {
    const { t, ada, bob, coach, home, fires, org } = await night();
    await t.ctx.db.query("update job_installs set people = jsonb_set(people, '{0,at}', '\"2026-12-07T08:00:00Z\"') where id = $1", [coach.id]);
    await changeInstall(t.ctx, ada.principal, coach.id, { trigger: { on: 'nightly', at: '21:00', each: true } });
    const on = { ...coach, people: coach.people.map((x) => ({ ...x, at: '2026-12-07T08:00:00Z' })) };
    const owed = () => nightsOwed(t.ctx.db, on, bob.principal.userId, '2026-12-09', 'Europe/Berlin');
    const nights = async () => (await fires()).map((f) => f.event.data.trigger['day']);
    const ends = async (run: string) => {
      const row = await createConversation(t.ctx.db, { orgId: org, userId: bob.principal.userId }, '', SHARED_HOST, 'goal-coach', run);
      await t.ctx.db.query("update sprout_conversation_rows set state = 'done' where id = $1", [row.id]);
    };
    const save = async (run: string, day: string, edits: { old: string; new: string }[]) => {
      const as = { ...bob.principal, run };
      const now = await dayText(t.ctx, home, day);
      return (await writeDay(t.ctx, as, home, day, `${composed(now.text.trim(), undefined, edits)}\n`, { revision: now.revision, surface: 'mcp' })).status;
    };
    const first = (await scheduleDue(t.ctx, org, coach.id, '2026-12-07T20:00'))[0]!.run!;
    await ends(first);
    // The run ended well and saved nothing: the next night brings the day again.
    const second = await scheduleDue(t.ctx, org, coach.id, '2026-12-08T20:00');
    expect((await nights()).sort()).toEqual(['2026-12-07', '2026-12-07', '2026-12-08']);
    for (const f of second) await ends(f.run!);
    // One day is written, and the other is read and needs nothing; a save of another day closes neither.
    const [tonight, back] = [second[0]!.run!, second[1]!.run!];
    expect(await save(tonight, '2026-12-08', [{ old: '', new: '## Away\n\nAway.' }])).toBe('saved');
    expect(await save(tonight, '2026-12-07', [{ old: '', new: '## Late\n\nA line.' }])).toBe('saved');
    expect(await owed()).toEqual(['2026-12-07']);
    expect(await save(back, '2026-12-07', [{ old: 'A line.', new: 'A line.' }])).toBe('unchanged');
    expect(await owed()).toEqual([]);
  });

  test("a run by hand carries its person's day today; a night starts only a personal job", async () => {
    const { t, ada, bob, coach, fires } = await night();
    expect((await t.json(`/api/v1/installs/${coach.id}/run`, { method: 'POST', headers: bob.headers, body: '{}' })).status).toBe(202);
    expect((await fires())[0]!.event.data.trigger).toMatchObject({ on: 'hand', day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    await expect(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up', trigger: { on: 'nightly', at: '21:00' } })).rejects.toThrow('a night starts only a personal job');
    await expect(installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], trigger: { on: 'nightly', at: '9pm' } })).rejects.toThrow('is not a clock time');
  });
});
