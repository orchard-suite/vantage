/** Sprout's pane in Word and PowerPoint signs the person in through the hub's own sign-in, and carries their session (VAN-5030 point 3). */
import { beforeAll, describe, expect, test } from 'bun:test';
import { testApp, type TestApp } from '../testing.ts';

describe("the Office pane's routes", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });

  test("the manifest names the hub's pane, and the pane's page holds no one's data and loads Office's script", async () => {
    const manifest = await (await t.app.request('/office/manifest.xml')).text();
    expect(manifest).toContain('/office/pane"/>');
    const pane = await t.app.request('/office/pane');
    expect(pane.status).toBe(200);
    expect(pane.headers.get('content-security-policy')).toContain('https://appsforoffice.microsoft.com');
    expect(pane.headers.get('content-security-policy')).toContain('frame-ancestors');
    const html = await pane.text();
    expect(html).toContain('appsforoffice.microsoft.com/lib/1/hosted/office.js');
    expect(html).not.toContain('vt-boot');
  });

  test("the dialog's last page hands the person's session to this hub's pane alone, and that session signs them in", async () => {
    expect((await t.app.request('/office/signed-in')).status).toBe(401);
    const signed = await t.app.request('/office/signed-in', { headers: { 'x-forwarded-user': 'ada@example.com' } });
    expect(signed.status).toBe(200);
    expect(signed.headers.get('cache-control')).toBe('no-store');
    const html = await signed.text();
    expect(html).toContain(`targetOrigin:${JSON.stringify(new URL(t.ctx.config.PUBLIC_URL).origin)}`);
    const handed = JSON.parse(/id="vt-pane">([^<]*)</.exec(html)?.[1] ?? '{}') as { session: string; csrf: string };

    const asPane = { authorization: `Session ${handed.session}` };
    const frame = await t.app.request('/api/app/frame', { headers: asPane });
    expect(frame.status).toBe(200);
    // A write from the pane passes the forgery check with the session's own token.
    const refused = await t.app.request('/api/v1/workspaces', { method: 'POST', headers: { ...asPane, 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Harbor' }) });
    expect(refused.status).toBe(403);
    const made = await t.app.request('/api/v1/workspaces', { method: 'POST', headers: { ...asPane, 'content-type': 'application/json', 'x-csrf-token': handed.csrf }, body: JSON.stringify({ name: 'Harbor' }) });
    expect(made.status).toBeLessThan(300);
  });
});
