/** An agent that changes an item while its side's question on it is open hears so, with the withdraw (VAN-3137). */
import { describe, expect, test } from 'bun:test';
import { world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import type { Principal } from '../auth/principal.ts';
import { note, put } from './write.ts';
import { link } from './link-write.ts';
import { ask, withdrawQuestion } from './questions.ts';
import { findItem } from './access.ts';

const WORK = 'title: Shop roadmap\nkind: { prefix: PLAN, name: Shop roadmap, base: roadmap-item }\nviews: []\n';
const choose = { header: 'Which parent?', why: 'Its place on the roadmap waits on it.', asks: 'choice' as const, choices: [{ label: 'Checkout', line: 'Put it under checkout.', pick: true, because: 'It serves checkout.' }, { label: 'Search', line: 'Put it under search.' }] };

const base = world(async (t) => {
  const me = await t.bearer('author');
  const ws = ((await t.json('/api/v1/workspaces', { headers: me.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/documents`, { method: 'POST', headers: me.headers, body: JSON.stringify({ yaml: WORK }) })).status).toBe(201);
  await put(t.ctx, me.principal, { kind: 'PLAN', title: 'Checkout is fast', owner: 'me' }, 'p1');
  await put(t.ctx, me.principal, { kind: 'PLAN', title: 'Cache the prices', owner: 'me' }, 'p2');
  const laptop = await createAgent(t.ctx.db, { orgId: me.principal.orgId, userId: me.principal.userId, name: 'claude-code', client: 'claude-code', host: 'laptop-1' });
  const agent: Principal = { ...me.principal, agent: { id: laptop.id, label: 'claude-code on laptop-1' }, surface: 'mcp', run: 'run-1' };
  return { agent, me };
});

async function seeded() {
  const t = await base();
  const { agent, me } = t.made;
  return { t, me, agent };
}

describe('a question its own side settled', () => {
  test("an agent's change to the item names its side's open question and how to withdraw it; talk, a person, and a withdrawn question hear nothing", async () => {
    const { t, me, agent } = await seeded();
    await ask(t.ctx, agent, 'AUTH-2', 'Which parent does it serve?', 'a1', choose);
    // A note is talk: it settles nothing.
    expect((await note(t.ctx, agent, 'AUTH-2', 'Looking at the parents.', 'n1')).line).not.toContain('still open');
    // A later run of the same side places it, and hears that its question still waits.
    const later: Principal = { ...agent, run: 'run-2' };
    const placed = (await link(t.ctx, later, 'AUTH-2', { rel: 'relates', target: 'AUTH-1' }, 'l1')).line;
    expect(placed).toContain(`your side's question on AUTH-2 is still open ("Which parent?"): if this settled it, withdraw it`);
    // A person's own act is not reminded: they see the card.
    expect((await link(t.ctx, me.principal, 'AUTH-2', { rel: 'relates', target: 'AUTH-1', remove: true }, 'l2')).line).not.toContain('still open');
    await withdrawQuestion(t.ctx, later, 'AUTH-2', { note: 'Placed under AUTH-1.' }, 'w1');
    expect((await link(t.ctx, later, 'AUTH-2', { rel: 'relates', target: 'AUTH-1' }, 'l3')).line).not.toContain('still open');
  });
});

describe('a question names what it names (VAN-0005)', () => {
  test('its words link each key with its title, and its why and choices read the title beside the key', async () => {
    const { t, agent } = await seeded();
    await ask(t.ctx, agent, 'AUTH-2', 'Does AUTH-2 serve AUTH-1?', 'a1', {
      header: 'Which parent?',
      asks: 'choice',
      why: 'Placing it under AUTH-1 puts it on the roadmap.',
      choices: [
        { label: 'AUTH-1', line: 'Put it under AUTH-1.', pick: true, because: 'It serves checkout.' },
        { label: 'AUTH-1 Checkout is fast, later', line: 'Wait for AUTH-1 to ship.' },
      ],
    });
    const q = (await findItem(t.ctx, agent, 'AUTH-2')).item.questions[0]!;
    expect(q.text).toMatch(/^Does \[AUTH-2 \(Cache the prices\)\]\(https?:\/\/[^)]+\/work\/AUTH-2\) serve \[AUTH-1 \(Checkout is fast\)\]\(/);
    expect(q.why).toBe('Placing it under AUTH-1 (Checkout is fast) puts it on the roadmap.');
    // A title the words already say is not said again.
    expect(q.choices!.map((c) => [c.label, c.line])).toEqual([
      ['AUTH-1 (Checkout is fast)', 'Put it under AUTH-1 (Checkout is fast).'],
      ['AUTH-1 Checkout is fast, later', 'Wait for AUTH-1 (Checkout is fast) to ship.'],
    ]);
  });
});
