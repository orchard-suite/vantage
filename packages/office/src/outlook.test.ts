/** The Outlook add-in is written for one hub, and opens Sprout's pane beside a mail (VAN-5030 point 4). */
import { describe, expect, test } from 'bun:test';
import { addinId } from './manifest.ts';
import { outlookId, outlookManifest } from './outlook.ts';

describe('the Outlook manifest', () => {
  test("opens the hub's pane from a button on a mail read or written, with an id of its own", () => {
    const m = outlookManifest('https://hub.example.com/somewhere', '5.83.0');
    expect(m).toContain('xsi:type="MailApp"');
    expect(m).toContain('<bt:Url id="sprout.pane" DefaultValue="https://hub.example.com/office/pane"/>');
    expect(m).toContain('xsi:type="MessageReadCommandSurface"');
    expect(m).toContain('xsi:type="MessageComposeCommandSurface"');
    expect(m).toContain('<Permissions>ReadItem</Permissions>');
    expect(m).toContain(`<Id>${outlookId('https://hub.example.com')}</Id>`);
    expect(outlookId('https://hub.example.com')).not.toBe(addinId('https://hub.example.com'));
  });
});
