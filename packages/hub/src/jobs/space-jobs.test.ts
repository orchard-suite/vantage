/** Who may see and act on a space's jobs (VAN-3112): its owner holds a space job, a member only reads it, an admin acts for the person a personal job serves, and a stranger is refused. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { pageModel } from '../testing.ts';
import type { JobRow } from '../web/job-card.ts';

const PAGE = { accept: 'text/html', 'sec-fetch-dest': 'document' };
const row = (rows: readonly JobRow[], id: string): JobRow | undefined => rows.find((r) => r.id === id);

describe("a space's jobs", () => {
  test('a member reads a space job with no switch and no run, an admin switches and runs a personal job for its person, and a stranger is refused', async () => {
    const { t, ada, bob, cy } = await seeded();
    const tidy = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'tidy-up' });
    await switchInstall(t.ctx, ada.principal, tidy.id, true);
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    const page = (who: Record<string, string>) => pageModel(t, '/w/shop-floor/jobs', who, 'space-jobs').then((m) => m.view);

    const member = await page(bob.headers);
    expect(row(member.space, tidy.id)).toMatchObject({ state: 'On', runs: false });
    expect(row(member.space, tidy.id)?.toggle).toBeUndefined();
    expect([member.admin, member.stop, member.people]).toEqual([false, undefined, []]);

    const act = (path: string, body: unknown) => t.json(`/api/v1/installs/${coach.id}${path}`, { method: 'POST', headers: { 'idempotency-key': crypto.randomUUID(), ...ada.headers }, body: JSON.stringify(body) });
    expect((await act('/switch', { on: true, person: 'bob@example.com' })).status).toBe(200);
    expect((await act('/run', { person: 'bob@example.com' })).status).toBe(202);
    // Bob reads the switch the admin turned as his own.
    expect(row((await page(bob.headers)).mine, coach.id)).toMatchObject({ toggle: { on: true }, runs: true });

    expect((await t.app.request('/w/shop-floor/jobs', { headers: { ...PAGE, ...cy.headers } })).status).toBe(403);
  });
});
