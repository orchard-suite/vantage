/** One graph of what every claim rests on (VAN-3221, ORC-0065): a source is checked when a line is written, a change to it goes up the whole chain, and nothing it says is typed in. */
import { describe, expect, test } from 'bun:test';
import { person } from '../mcp/testing.ts';
import { testUser, world, type TestApp } from '../testing.ts';
import { claimsMarkdown } from '@vantage/model';
import { lookAgain } from './again.ts';

const PAPER = 'https://papers.acme.org/salt';
const RECORD = { category: 3, deciders: ['maintainers@example.com'], context: 'Checkout waited two seconds on card checks.', consequences: '### Benefits\n\nFast.\n\n### Costs\n\nMore parts.', alternatives: [], status: 'accepted', decidedOn: '2026-01-02' };

const HEALTH = `title: Salt
claims:
  - id: trial
    says: Less salt lowers blood pressure in adults.
    rests_on:
      - { kind: quote, from: "${PAPER}", quote: "pressure fell by five points", by: Lab One, field: medicine }
      - { kind: measurement, says: "The city clinic saw the same fall in its own patients.", by: City Clinic, field: public health }
  - id: soup
    says: The canteen should halve the salt in its soup.
    rests_on:
      - { kind: inference, from: "#claims.trial", says: "What holds for adults holds for the staff." }
      - { leaf: assumption, says: "Staff do not add the salt back." }
views: []
`;

/** The health space's page as the web has it now. */
let page = '<html><body><p>In the trial, <b>pressure</b> fell by five&nbsp;points.</p></body></html>';
const web = (async (url: string | URL | Request) => (String(url instanceof Request ? url.url : url).startsWith(PAPER) ? new Response(page, { headers: { 'content-type': 'text/html' } }) : new Response('none', { status: 404 }))) as typeof fetch;

const shop = world(async (t) => {
  const ada = await t.bearer('ada');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!.slug;
  expect((await t.json(`/api/v1/workspaces/${ws}/registries`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ prefix: 'PAY', name: 'Payments' }) })).status).toBe(201);
  const me = await person(t, ada.headers);
  const notes = 'title: Checkout\nnodes:\n  - { id: cards, name: Card check, type: service }\n  - { id: queue, name: Order queue, type: service }\nviews:\n  - { id: map, title: Map }\n  - { kind: doc, id: speed, title: Speed, file: pages/speed.md }\n';
  await me.call('vantage_write', { writes: [{ address: `${ws}/checkout`, content: notes }, { address: `${ws}/checkout/pages/speed.md`, content: '# Speed\n\n## Measured\n\nA card check takes 1800 ms at noon.\n\n## Plans\n\nNone yet.\n' }] });
  const record = async (title: string, more: Record<string, unknown>): Promise<string> => {
    const r = await t.json('/api/v1/registries/PAY/decisions', { method: 'POST', headers: ada.headers, body: JSON.stringify({ ...RECORD, title, ...more }) });
    expect([r.status, r.body['error']]).toEqual([201, undefined]);
    return (r.body['decision'] as { ref: string }).ref;
  };
  const one = await record('Card checks run in the background', { decision: 'Card checks run in the background.', restsOn: [{ kind: 'quote', from: `${ws}/checkout/pages/speed.md#measured`, quote: 'takes 1800 ms at noon' }] });
  const two = await record('Orders wait in a queue', { decision: 'Orders wait in a queue until the card clears.', restsOn: [{ kind: 'inference', from: `${one}#decision`, says: 'A check in the background needs a place to wait.' }, { leaf: 'axiom', says: 'Work that is not done has to wait somewhere.', by: 'the team' }] });
  return { ws, one, two };
}, { fetch: web });

async function opened() {
  const t = await shop();
  // Outside names are looked up in the world's own book, never on the network.
  Object.assign(t.ctx, { resolveHost: async () => ['93.184.215.14'] });
  const ada = await t.bearer('ada');
  const me = await person(t, ada.headers);
  return { t, ada, me, ...t.made, read: (address: string) => me.call('vantage_read', { address }) };
}
const refusedBy = async (me: Awaited<ReturnType<typeof person>>, address: string, content: string): Promise<string> => (await me.attempt('vantage_write', { address, content })).text;
const kept = async (t: TestApp): Promise<number> => Number((await t.ctx.db.query<{ n: number }>('select count(*) as n from supports'))[0]!.n);

describe('the graph of what claims rest on', () => {
  test('a save refuses a source that is not there, a quote its source does not say, and one the web page does not say, and keeps nothing', async () => {
    const { t, me, ws, one } = await opened();
    const before = await kept(t);
    const line = (l: string): string => `title: Beds\nclaims:\n  - { id: a, says: Beds pay for themselves., rests_on: [${l}] }\nviews: []\n`;
    expect(await refusedBy(me, `${ws}/beds`, line('{ kind: quote, from: PAY-3999, quote: "eight words or so" }'))).toContain('names nothing you can open');
    expect(await refusedBy(me, `${ws}/beds`, line(`{ kind: quote, from: "${one}#decision", quote: "Card checks run at night" }`))).toContain('does not say "Card checks run at night"');
    expect(await refusedBy(me, `${ws}/beds`, line(`{ kind: quote, from: "${PAPER}", quote: "pressure rose by five points" }`))).toContain('does not say');
    expect(await refusedBy(me, `${ws}/beds`, 'title: Beds\nclaims:\n  - { id: a, says: Beds pay for themselves. }\nviews: []\n')).toContain('rests_on');
    expect(await kept(t)).toBe(before);
    // The same words stand under other marks and spacing.
    expect(await me.call('vantage_write', { address: `${ws}/beds`, content: line(`{ kind: quote, from: "${one}#decision", quote: "card checks run  in the *background*" }`) })).toContain('saved');
  });

  test('a change to a source goes up the whole chain, only through the part a line rests on, and a line read again is fresh', async () => {
    const { me, ws, one, two, read } = await opened();
    expect(await read(`why/${two}`)).not.toContain('Out of date');
    await me.call('vantage_patch', { address: `${ws}/checkout/pages/speed.md`, old: 'None yet.', new: 'Cache the card list.' });
    expect(await read('stale')).toContain('Every claim still rests on what it was judged on.');
    await me.call('vantage_patch', { address: `${ws}/checkout/pages/speed.md`, old: '1800 ms', new: '90 ms' });
    const why = await read(`why/${two}`);
    expect(why).toContain('**Out of date.**');
    expect(why).toContain('no longer says the words quoted from it');
    expect(why).toContain('One reason is out of date and not counted.');
    const stale = await read(`stale/${ws}`);
    expect([stale.includes(one), stale.includes(two), stale.indexOf(`[${one}`) < stale.indexOf(`[${two}`)]).toEqual([true, true, true]);
    await me.call('vantage_patch', { address: one, op: 'set', path: 'rests_on', value: [{ kind: 'quote', from: `${ws}/checkout/pages/speed.md#measured`, quote: 'takes 90 ms at noon' }], message: 'read the page again' });
    expect(await read('stale')).toContain('Every claim still rests on what it was judged on.');
  });

  test('trust is said from the shape: roads that share an author are one, ends are named, and a false claim names what falls and what stands', async () => {
    const { me, ws, one, two, read } = await opened();
    await me.call('vantage_write', { address: `${ws}/salt`, content: HEALTH });
    const why = await read(`why/${ws}/salt#claims.trial`);
    expect(why).toContain('It stands on two independent reasons, which share no source and no author: a quote (medicine); a measurement (public health).');
    await me.call('vantage_patch', { address: `${ws}/salt`, old: 'by: City Clinic', new: 'by: Lab One' });
    expect(await read(`why/${ws}/salt#claims.trial`)).toContain('Two reasons count as one, because they share the author Lab One.');
    expect(await read(`why/${ws}/salt#claims.soup`)).toContain('one assumption');
    const breaks = await read(`breaks/${ws}/salt#claims.trial`);
    expect(breaks).toContain('## Weaker, and still held up');
    expect(breaks).toContain('The canteen should halve the salt');
    const chain = await read(`breaks/${ws}/checkout/pages/speed.md`);
    expect(chain.slice(chain.indexOf('Falls'), chain.indexOf('Weaker'))).toContain(one);
    expect(chain.slice(chain.indexOf('Weaker'))).toContain(two);
    // Two claims that say nearly the same are named to the writer of the second, and never joined.
    expect(await me.call('vantage_write', { address: `${ws}/broth`, content: 'title: Broth\nclaims:\n  - { id: half, says: The canteen should halve the salt in soup., rests_on: [{ leaf: assumption, says: Cooks agree. }] }\nviews: []\n' })).toContain(`${ws}/salt#claims.soup`);
  });

  test('a daily look marks a claim whose paper lost its words, and finds a source that came after the line that names it', async () => {
    const { t, me, ws, one, two, read } = await opened();
    // An import brings a record before the one it rests on.
    await t.ctx.db.query('update supports set source_kind = null, source = null, v = null where written_as = $1', [`${one}#decision`]);
    expect(await read(`breaks/${one}`)).not.toContain(two);
    await me.call('vantage_write', { address: `${ws}/salt`, content: HEALTH });
    const was = page;
    page = '<p>This paper was withdrawn.</p>';
    try {
      await t.ctx.db.query("update web_sources set read_at = now() - interval '2 days'");
      await lookAgain(t.ctx, (await t.ctx.db.query<{ id: string }>('select id from orgs'))[0]!.id);
    } finally {
      page = was;
    }
    expect(await read(`breaks/${one}`)).toContain(two);
    const why = await read(`why/${ws}/salt#claims.soup`);
    expect(why).toContain('rests on a reason that is out of date');
    expect(why).toContain('no longer says the words quoted from it');
  });

  test('a reader is told nothing of a source they may not open, and may not rest a claim on it', async () => {
    const { t, me, ws, one } = await opened();
    await testUser(t.ctx, 'ben');
    const ben = await person(t, (await t.bearer('ben')).headers);
    const own = ((await t.json('/api/v1/workspaces', { headers: (await t.bearer('ben')).headers })).body['workspaces'] as { slug: string }[]).map((w) => w.slug).find((s) => s !== ws)!;
    expect(await me.call('vantage_read', { address: `why/${one}` })).toContain('1800 ms');
    const [hidden, missing] = [await ben.attempt('vantage_read', { address: `why/${ws}/checkout` }), await ben.attempt('vantage_read', { address: `why/${ws}/nothing` })];
    expect([hidden.isError, hidden.text.replaceAll(`${ws}/checkout`, 'x')]).toEqual([true, missing.text.replaceAll(`${ws}/nothing`, 'x')]);
    const quote = await refusedBy(ben, `${own}/spy`, `title: Spy\nclaims:\n  - { id: a, says: It is slow at noon., rests_on: [{ kind: quote, from: ${ws}/checkout/pages/speed.md, quote: "takes 1800 ms at noon" }] }\nviews: []\n`);
    expect(quote).toContain('names nothing you can open');
  });

  test('a page of claims reads each one with its lines', () => {
    expect(claimsMarkdown([{ id: 'a', says: 'It holds.', rests_on: [{ leaf: 'axiom', says: 'By rule.' }] }])).toContain('## It holds. {#a}');
  });
});
