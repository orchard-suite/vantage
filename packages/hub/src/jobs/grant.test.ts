/** A person's grant at the runtime (VAN-3114): the switch is plain, the hub keeps what the runtime says, a fire with no grant waits, and the person's own visit passes them once. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { installById } from './install.ts';
import { fireInstall } from './fire.ts';
import { askGrant, WAITS_ON_VISIT } from './grant.ts';
import { PASS_COOKIE } from '../web/visit-pass.ts';
import type { Db } from '../db/db.ts';

const PAGE = { accept: 'text/html', 'sec-fetch-dest': 'document' };
const flag = async (db: Db, id: string): Promise<string | null> => (await db.query<{ runtime_grant: string | null }>('select runtime_grant from users where id = $1', [id]))[0]!.runtime_grant;

describe("a person's grant at the runtime", () => {
  test('an admin turns a job on for someone; with no grant it waits, their visit passes them, and it runs', async () => {
    const { t, net, ada, bob } = await seeded();
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'] });
    // A proxy sign-in is remembered for a short while by what it sent, so each stage signs in afresh to read the flag as it stands.
    let stage = 0;
    const visit = (): Record<string, string> => ({ ...PAGE, 'x-forwarded-user': bob.principal.subject, 'x-forwarded-groups': `stage-${++stage}` });

    // A runtime that knows no pass says nothing: the flag stays unknown, nobody is sent, and the job fires as before.
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    expect(await askGrant(t.ctx, ada.principal.orgId, bob.principal.userId)).toBeUndefined();
    expect(await flag(t.ctx.db, bob.principal.userId)).toBeNull();
    expect((await t.app.request('/settings/jobs', { headers: visit() })).status).toBe(200);
    expect((await fireInstall(t.ctx, (await installById(t.ctx.db, ada.principal.orgId, coach.id))!, bob.principal.userId, { hand: ada.principal.userId })).held).toBeUndefined();

    // The runtime holds no grant: the switch queued the ask, the fire is held, and the card says why.
    net.grants.set('bob@example.com', false);
    expect((await t.ctx.db.query("select 1 as x from jobs where kind = 'job-grant' and payload ->> 'user' = $1", [bob.principal.userId])).length).toBe(1);
    const held = await fireInstall(t.ctx, (await installById(t.ctx.db, ada.principal.orgId, coach.id))!, bob.principal.userId, { hand: ada.principal.userId });
    expect(held.held).toBe(WAITS_ON_VISIT);
    expect(await flag(t.ctx.db, bob.principal.userId)).toBe('none');
    const seen = await t.json(`/api/v1/installs?workspace=shop-floor`, { headers: ada.headers });
    expect((seen.body['installs'] as { id: string; people: { waits: boolean }[] }[]).find((i) => i.id === coach.id)!.people[0]!.waits).toBe(true);

    // A token, an API call, and an admin's own page are never sent. The person's page load is, once.
    expect((await t.app.request('/settings/jobs', { headers: { ...PAGE, ...bob.headers } })).status).toBe(200);
    expect((await t.app.request('/settings/jobs', { headers: { ...PAGE, 'x-forwarded-user': ada.principal.subject } })).status).toBe(200);
    const browser = visit();
    const sent = await t.app.request('/settings/jobs?tab=1', { headers: browser });
    expect(sent.status).toBe(302);
    const to = new URL(sent.headers.get('location')!);
    expect(`${to.origin}${to.pathname}`).toBe('https://runtime.example.com/api/consent');
    expect(Object.fromEntries(to.searchParams)).toEqual({ silent: '1', person: 'bob@example.com', return: `${t.ctx.config.PUBLIC_URL}/settings/jobs?tab=1` });
    const mark = sent.headers.get('set-cookie')!;
    expect(mark).toContain(`${PASS_COOKIE}=1`);
    expect(mark).not.toContain('Max-Age');
    // The marked browser is not sent again, whatever came back.
    const marked = { ...browser, cookie: `${PASS_COOKIE}=1` };
    expect((await t.app.request('/settings/jobs', { headers: marked })).status).toBe(200);
    const refused = await t.app.request('/settings/jobs?tab=1&graft=refused&reason=interaction_required', { headers: marked });
    expect([refused.status, refused.headers.get('location')]).toEqual([302, '/settings/jobs?tab=1']);
    expect(await flag(t.ctx.db, bob.principal.userId)).toBe('none');

    // Granted on the way back: the flag is held, the address is clean, and the job runs.
    const back = await t.app.request('/settings/jobs?tab=1&graft=granted', { headers: marked });
    expect([back.status, back.headers.get('location')]).toEqual([302, '/settings/jobs?tab=1']);
    expect(await flag(t.ctx.db, bob.principal.userId)).toBe('held');
    net.grants.set('bob@example.com', true);
    const ran = await fireInstall(t.ctx, (await installById(t.ctx.db, ada.principal.orgId, coach.id))!, bob.principal.userId, { hand: ada.principal.userId });
    expect(ran.held).toBeUndefined();
    expect(ran.run).toBeDefined();
    // The provider took the grant back: the runtime says so at the next fire, and the next visit passes again.
    net.grants.set('bob@example.com', false);
    expect((await fireInstall(t.ctx, (await installById(t.ctx.db, ada.principal.orgId, coach.id))!, bob.principal.userId, { hand: ada.principal.userId })).held).toBe(WAITS_ON_VISIT);
    expect((await t.app.request('/settings/jobs', { headers: visit() })).status).toBe(302);
  });
});
