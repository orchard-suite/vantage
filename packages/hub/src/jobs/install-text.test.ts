/** Job installs as text (VAN-5002): the list and one install read through the text tools, each to whoever may see it. */
import { describe, expect, test } from 'bun:test';
import { seeded } from './fixture.ts';
import { installJob, switchInstall } from './install-write.ts';
import { read } from '../text/read.ts';
import { outline } from '../text/outline.ts';
import { parseAddress } from '../text/address.ts';

describe('job installs as text', () => {
  test('installs lists what the caller sees, and installs/<id> reads one with its people, meter, and history', async () => {
    const { t, ada, bob, cy } = await seeded();
    const coach = await installJob(t.ctx, ada.principal, { workspace: 'shop-floor', template: 'goal-coach', people: ['bob@example.com'], guidance: 'Keep it short.' });
    await switchInstall(t.ctx, ada.principal, coach.id, true, 'bob@example.com');
    const listed = await outline(t.ctx, bob.principal, parseAddress('installs'));
    expect(listed).toContain(`installs/${coach.id}  goal-coach in shop-floor, personal, on for 1 of 1; journal day`);
    expect(await outline(t.ctx, cy.principal, parseAddress('installs'))).toContain('No job is installed where you can see it');
    const one = await read(t.ctx, bob.principal, [`installs/${coach.id}`]);
    expect(one.isError).toBe(false);
    expect(one.text).toContain('# goal-coach in shop-floor');
    expect(one.text).toContain('Keep it short.');
    expect(one.text).toContain('- bob@example.com: on, by ada@example.com');
    expect(one.text).toContain('switched on for bob@example.com by ada@example.com');
    expect((await read(t.ctx, cy.principal, [`installs/${coach.id}`])).isError).toBe(true);
    expect(() => parseAddress('installs/nope')).toThrow('installs/<id>');
  });
});
