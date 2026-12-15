/** Sprout's doors in Word, PowerPoint, and Teams sign the person in through the hub's own sign-in, and carry their session (VAN-5030 point 3). */
import { describe, expect, test } from 'bun:test';
import { bare } from '../testing.ts';

describe("the Office pane's routes", () => {
  test("the pane may be framed only by Office, and the dialog's last page hands the person's session to this hub's pane alone, which passes the forgery check only with its token", async () => {
    const t = await bare();
    const csp = (await t.app.request('/office/pane')).headers.get('content-security-policy');
    expect(csp).toContain('https://appsforoffice.microsoft.com');
    expect(csp).toContain('frame-ancestors');
    expect((await t.app.request('/office/signed-in')).status).toBe(401);
    const signed = await t.app.request('/office/signed-in', { headers: { 'x-forwarded-user': 'ada@example.com' } });
    expect(signed.headers.get('cache-control')).toBe('no-store');
    const html = await signed.text();
    expect(html).toContain(`targetOrigin:${JSON.stringify(new URL(t.ctx.config.PUBLIC_URL).origin)}`);
    const handed = JSON.parse(/id="vt-pane">([^<]*)</.exec(html)?.[1] ?? '{}') as { session: string; csrf: string };
    const asPane = { authorization: `Session ${handed.session}` };
    expect((await t.app.request('/api/app/frame', { headers: asPane })).status).toBe(200);
    expect((await t.app.request('/api/v1/workspaces', { method: 'POST', headers: { ...asPane, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Harbor' }) })).status).toBe(403);
    expect((await t.app.request('/api/v1/workspaces', { method: 'POST', headers: { ...asPane, 'content-type': 'application/json', 'x-csrf-token': handed.csrf }, body: JSON.stringify({ name: 'Harbor' }) })).status).toBeLessThan(300);

    // Teams' sign-in hands the session back the same way.
    expect((await t.app.request('/teams/signed-in')).status).toBe(401);
    const teams = await (await t.app.request('/teams/signed-in', { headers: { 'x-forwarded-user': 'ada@example.com' } })).text();
    const fromTeams = JSON.parse(/id="vt-pane">([^<]*)</.exec(teams)?.[1] ?? '{}') as { session: string };
    expect((await t.app.request('/api/app/frame', { headers: { authorization: `Session ${fromTeams.session}` } })).status).toBe(200);
  });
});
