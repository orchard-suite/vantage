import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { SproutForm } from '../../../hub/src/web/sprout-form.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { SettingsForm } from './admin-sprout-form.tsx';

withDom();
withWire();

const form: SproutForm = {
  version: 'v7',
  web: { on: false, allow: [], block: ['ads.example.com'] },
  deskRead: { on: true, usdMax: 0.25 },
  limits: { daily: 5, monthly: 50, org: 400 },
  turns: { usd: 2, steps: 40, backgroundUsd: 20, backgroundSteps: 400 },
  keepDays: 90,
  persona: 'default',
  personas: ['default', 'engineer'],
  skills: { workspaces: [], chief: '', teams: [{ slug: 'harbor', name: 'Harbor' }], chiefs: ['harbor:morning'], shipped: 'You are their chief of staff.\n\nThe hub is the memory.' },
  seat: { name: '', usdMonth: null, bought: null, notRenewed: null },
  kept: ['No marketplace.', 'Conversations are private.'],
};

describe("Sprout's settings form", () => {
  test('saves the fields it holds with the version it read', async () => {
    const sent = wire();
    const c = drawIn(<SettingsForm f={form} />).container;
    expect(c.querySelector('.spf-kept')?.textContent).toContain('Conversations are private.');
    fireEvent.click(c.querySelector('.spf-check input')!);
    fireEvent.change(c.querySelectorAll('select')[0]!, { target: { value: 'engineer' } });
    fireEvent.click(c.querySelector('.spf-chip input')!);
    fireEvent.submit(c.querySelector('form.spf')!);
    await settle();
    expect(sent.at(-1)).toMatchObject({
      method: 'PUT',
      url: '/api/v1/admin/sprout-settings',
      body: { version: 'v7', web: { on: true, allow: [], block: ['ads.example.com'] }, limits: { daily_usd: 5, monthly_usd: 50, org_monthly_usd: 400 }, keep_days: 90, persona: 'engineer', skills: { workspaces: ['harbor'], chief: '' } },
    });
  });

  test('keeps the web off with its reason when the hub refuses it', () => {
    const c = drawIn(<SettingsForm f={{ ...form, web: { ...form.web, refused: 'the hub reaches no outside site' } }} />).container;
    const box = c.querySelector('.spf-check input') as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(c.querySelector('.spf-check small')?.textContent).toContain('the hub reaches no outside site');
  });

  test('shows what the shipped chief of staff is told, and starts the estate\'s own skill from it, picked for Save', async () => {
    const sent = wire(() => ({ results: [{ status: 'saved' }] }));
    const c = drawIn(<SettingsForm f={form} />).container;
    expect(c.querySelector('.spf-shipped pre')?.textContent).toBe('You are their chief of staff.\n\nThe hub is the memory.');
    fireEvent.click([...c.querySelectorAll('button')].find((b) => b.textContent === 'Start a skill from this')!);
    await settle();
    const write = sent.find((s) => s.url === '/api/v1/text/write')!.body as { writes: { address: string; text: string }[] };
    expect(write.writes[0]!.address).toBe('skills/estate/chief-of-staff');
    expect(write.writes[0]!.text).toStartWith('---\nname: chief-of-staff\n');
    expect(write.writes[0]!.text).toContain('The hub is the memory.');
    // Picking a skill of its own hides the shipped text; one already started is not started again.
    expect(c.querySelector('.spf-shipped')).toBeNull();
    const started = drawIn(<SettingsForm f={{ ...form, skills: { ...form.skills, chiefs: ['estate:chief-of-staff'] } }} />).container;
    expect(([...started.querySelectorAll('button')].find((b) => b.textContent === 'Start a skill from this') as HTMLButtonElement).disabled).toBe(true);
  });
});
