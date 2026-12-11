import { afterEach, describe, expect, test } from 'bun:test';
import { testApp } from '../testing.ts';
import { move, put } from '../tracking/write.ts';
import { parseAddress } from '../text/address.ts';
import { read as readText } from '../text/read.ts';
import { outline as outlineText } from '../text/outline.ts';
import { dayOf } from '../day.ts';
import { forgetDays } from './read.ts';
import { vttLines } from './transcript.ts';
import { lengthText } from './text.ts';

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';

afterEach(forgetDays);

describe('the day as text', () => {
  test('day and day/<date> are addresses, with a chapter or a transcript as a part', () => {
    expect(parseAddress('day')).toEqual({ kind: 'day' });
    expect(parseAddress('day/2026-12-11#08:00')).toEqual({ kind: 'day', day: '2026-12-11', part: '08:00' });
    expect(parseAddress('day#transcript:om1%2Ft1')).toEqual({ kind: 'day', part: 'transcript:om1%2Ft1' });
  });

  test('an agent reads the day it closed work on, with the gap it cannot see, and a chapter in full', async () => {
    const t = await testApp();
    const ada = await t.bearer('ada');
    const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
    expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
    for (const [i, title] of ['Show the sale price', 'Cache the prices'].entries()) {
      await put(t.ctx, ada.principal, { kind: 'SW', title, owner: 'me' }, `p${i}`);
      await move(t.ctx, ada.principal, `ADA-${i + 1}`, { to: 'done', note: 'Shipped.' }, `m${i}`);
    }
    const read = async (address: string) => await readText(t.ctx, ada.principal, [address]);
    const whole = JSON.stringify(await read('day'));
    expect(whole).toContain(`# Your day, ${dayOf()}`);
    expect(whole).toContain('0 mails in, 0 sent, 0 conversations (0 m), 2 items closed');
    expect(whole).toContain('closed ADA-1, ADA-2; read them at day#');
    expect(whole).toContain("mail, meetings, and calls are off");
    const at = /read them at day#(\d\d:\d\d)/.exec(whole)![1]!;
    const part = JSON.stringify(await read(`day#${at}`));
    expect(part).toContain('closed ADA-1 Show the sale price');
    expect(part).toContain(`/w/${ws.slug}/work/ADA-2`);
    const outline = await outlineText(t.ctx, ada.principal, parseAddress('day'));
    expect(outline).toContain('2 items closed');
    expect(JSON.stringify(await read('day/2026-13-45'))).toContain('is not a day');
    await t.ctx.db.close();
  });

  test('a transcript reads as one line per turn, a speaker\'s run of cues joined', () => {
    const vtt = 'WEBVTT\n\n1\n00:00:01.000 --> 00:00:04.000\n<v Ada>Let us start with Ember.</v>\n\n2\n00:00:04.500 --> 00:00:06.000\n<v Ada>The launch moves a week.</v>\n\n3\n01:02:03.000 --> 01:02:05.000\n<v Bob>Globex agreed.</v>\n\n4\n00:10.000 --> 00:12.000\nNo voice here.\n';
    expect(vttLines(vtt)).toEqual([
      { at: '00:00:01', who: 'Ada', text: 'Let us start with Ember. The launch moves a week.' },
      { at: '01:02:03', who: 'Bob', text: 'Globex agreed.' },
      { at: '00:00:10', who: '', text: 'No voice here.' },
    ]);
  });

  test('a length reads in hours and minutes', () => {
    expect([lengthText(0), lengthText(45), lengthText(60), lengthText(282)]).toEqual(['0 m', '45 m', '1 h', '4 h 42 m']);
  });
});
