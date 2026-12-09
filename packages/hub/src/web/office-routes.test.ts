/** Sprout's doors in Word, PowerPoint, and Teams sign the person in through the hub's own sign-in, and carry their session (VAN-5030 point 3). */
import { beforeAll, describe, expect, test } from 'bun:test';
import { unzipSync, strFromU8 } from 'fflate';
import { testApp, type TestApp } from '../testing.ts';

describe("the Office pane's routes", () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await testApp();
  });

  test("the manifest names the hub's pane, and the pane's page holds no one's data and loads Office's script", async () => {
    const manifest = await (await t.app.request('/office/manifest.xml')).text();
    expect(manifest).toContain('/office/pane"/>');
    const outlook = await (await t.app.request('/office/outlook.xml')).text();
    expect(outlook).toContain('xsi:type="MailApp"');
    expect(outlook).toContain('/office/pane"/>');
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

  test("the Teams app's package names the hub's tab, and its sign-in hands the session back to Teams", async () => {
    const zip = await t.app.request('/teams/sprout.zip');
    expect(zip.status).toBe(200);
    const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
    expect(Object.keys(files).sort()).toEqual(['color.png', 'manifest.json', 'outline.png']);
    const manifest = JSON.parse(strFromU8(files['manifest.json']!)) as { staticTabs: { contentUrl: string }[]; validDomains: string[] };
    const origin = new URL(t.ctx.config.PUBLIC_URL);
    expect(manifest.staticTabs[0]?.contentUrl).toBe(`${origin.origin}/teams/tab`);
    expect(manifest.validDomains).toEqual([origin.host]);

    const tab = await t.app.request('/teams/tab');
    expect(tab.status).toBe(200);
    // Teams' script reads its list of Teams' own domains from where it came.
    expect(tab.headers.get('content-security-policy')).toContain("connect-src 'self' https://res.cdn.office.net");
    expect(tab.headers.get('content-security-policy')).toContain('https://teams.microsoft.com');
    expect(await tab.text()).toContain('teams-js/2.60.0/js/MicrosoftTeams.min.js');

    expect((await t.app.request('/teams/signed-in')).status).toBe(401);
    const signed = await t.app.request('/teams/signed-in', { headers: { 'x-forwarded-user': 'ada@example.com' } });
    expect(signed.status).toBe(200);
    const html = await signed.text();
    expect(html).toContain('microsoftTeams.authentication.notifySuccess(vtPane())');
    const handed = JSON.parse(/id="vt-pane">([^<]*)</.exec(html)?.[1] ?? '{}') as { session: string };
    expect((await t.app.request('/api/app/frame', { headers: { authorization: `Session ${handed.session}` } })).status).toBe(200);
  });
});
