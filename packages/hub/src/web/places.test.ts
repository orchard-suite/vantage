/** A name of a place in Vantage opens that place, and nothing else is ever turned into a link to it (VAN-0005). */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_ORG } from '../auth/authenticate.ts';
import { setOrgSetting } from '../org-settings.ts';
import { bare } from '../testing.ts';
import { linkPlaces, PLACES, sentNowhere } from './places.ts';

const STEP = '1. In Vantage, open your mail card and add one entry to Always delete.\n2. Send a mail.\n\nTake the entry off **Always delete** after that.';

describe('words that name a place in Vantage', () => {
  test('a place a person is sent to has no link', () => {
    for (const [said, linked] of [
      [STEP, '1. In Vantage, open [your mail card](/settings/sprout/mail) and add one entry to [Always delete](/settings/sprout/mail#c-delete).\n2. Send a mail.\n\nTake the entry off **[Always delete](/settings/sprout/mail#c-delete)** after that.'],
      ['Open Preferences > **Notifications** in Vantage.', 'Open Preferences > **[Notifications](/settings/notifications)** in Vantage.'],
      ['In Vantage, open Admin, then Connectors.', 'In Vantage, open Admin, then [Connectors](/admin/connectors).'],
      ['Open the Inbox in Vantage.', 'Open the [Inbox](/inbox) in Vantage.'],
    ] as const) {
      expect(linkPlaces(said)).toBe(linked);
      // Linked words read again stay as they are.
      expect(linkPlaces(linked)).toBe(linked);
    }
    expect(linkPlaces('In Vantage, open your mail card.', 'https://hub.test/')).toContain('(https://hub.test/settings/sprout/mail)');
  });

  test("another app's page, an ordinary word, code, or a name two pages share links to the wrong place", () => {
    for (const said of [
      'In Claude, open Settings, then Connectors. Vantage shows there.',
      'In the chat app, open Preferences, Notifications. Tell Vantage when it is done.',
      'My work waits on this, and Vantage shows it.',
      'Open your mail card.',
      'In Vantage, search for `Always delete`.',
      'In Vantage, open Connectors.',
      'Vantage has [Your Sprout](https://elsewhere.example/a).',
    ]) expect(linkPlaces(said)).toBe(said);
  });

  test('a line that sends a person into Vantage with no link passes, or one that sends nobody anywhere is sent back', () => {
    expect(sentNowhere('**Turn it on**\n\n1. In Vantage, turn on the blue switch.')).toBe('1. In Vantage, turn on the blue switch.');
    for (const fine of [STEP, 'In Vantage, open [the item](https://hub.test/w/shop/work/SW-1).', 'The record is accepted in Vantage.', "Open the bank's app and approve the newest payment. Vantage sees it by itself."]) expect(sentNowhere(fine)).toBeUndefined();
  });
});

describe('every place on the list', () => {
  test('a page moved, so its link opens nothing', async () => {
    const t = await bare();
    const { headers } = await t.bearer('ada');
    await setOrgSetting(t.ctx.db, DEFAULT_ORG, 'sprout', { hosts: { own_machines: true, shared: false } });
    // The Desk opens for someone who works one.
    const send = (method: string, path: string, body: unknown) => t.json(`/api/v1${path}`, { method, headers: { 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify(body) });
    await send('POST', '/workspaces', { name: 'Support' });
    await send('POST', '/workspaces/support/documents', { yaml: 'title: Requests\nkind: { prefix: SUP, name: Request, base: request }\nviews: []\n' });
    await send('PUT', '/workspaces/support/desk', { agents: ['ada@example.com'] });
    const dead: string[] = [];
    for (const href of new Set(PLACES.map((p) => p.href.split('#')[0]!))) {
      const r = await t.app.request(href, { headers });
      if (r.status !== 200) dead.push(`${href}: ${r.status}`);
    }
    expect(dead).toEqual([]);
  }, 30_000);

  test('a section was renamed, so its link opens the top of the page', () => {
    const views = join(import.meta.dir, '../../../app/src/views');
    const ids = new Set(readdirSync(views).filter((f) => f.endsWith('.tsx') && !f.includes('.test.')).flatMap((f) => [...readFileSync(join(views, f), 'utf8').matchAll(/\bid="([\w-]+)"/g)].map((m) => m[1]!)));
    // A card's sections take their ids from the cards the list is made from.
    expect(PLACES.flatMap((p) => p.href.split('#')[1] ?? []).filter((id) => !id.startsWith('c-') && !ids.has(id))).toEqual([]);
  });
});
