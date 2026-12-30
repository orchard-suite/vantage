import { expect, test } from 'bun:test';
import { MASK, maskBatch, maskSecrets, masksIn } from './secret-mask.ts';
import type { Batch } from './batch.ts';

// Made-up values in the shapes real issuers use; none is a live credential.
const GH = `ghp_${'A1b2C3d4E5'.repeat(4)}`;
const ATL = `ATATT3xFfGF0${'Zq9Lm2Np4Rs6Tu8Vw'.repeat(2)}`;
const RANDOM = 'q8Zr4KfL2mWx9TbN7cVyH3pJ6sDg1AeU';

test('masking hides tokens, labelled values, random runs, and key blocks, leaves the rest, is idempotent, and covers a whole batch', () => {
  // a token with a known prefix, a labelled value, and a random run are masked; the label stays
  {
    const r = maskSecrets(`Use ${GH} for the bot.\nJira token: ${ATL}\nconsumer secret = hunter2hunter2\nkey ${RANDOM} here`);
    expect(r.text).toBe(`Use ${MASK} for the bot.\nJira token: ${MASK}\nconsumer secret = ${MASK}\nkey ${MASK} here`);
    expect(r.count).toBe(4);
  }
  // a private key block goes whole
  {
    const r = maskSecrets('-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nabc\n-----END RSA PRIVATE KEY-----');
    expect(r).toEqual({ text: MASK, count: 1 });
  }
  // hashes, ids, paths, prose, and pointers to a vault are left alone
  {
    const text = [
      'commit 3f9a1c2b4d5e6f708192a3b4c5d6e7f8091a2b3c',
      'id 0b1f2c3d-4e5f-6071-8293-a4b5c6d7e8f9',
      '/subscriptions/0b1f2c3d-4e5f-6071-8293-a4b5c6d7e8f9/resourceGroups/rg-Shop2/providers/Microsoft.Web/sites/shop',
      'The password is incorrect, and the token expired.',
      'token: https://vault.example.com/secrets/jira',
      'packages/hub/src/sources/MirrorHeardTestFixture2026.ts',
    ].join('\n');
    expect(maskSecrets(text)).toEqual({ text, count: 0 });
  }
  // a link whose words end in a label keeps its address, and the words of a mask label nothing after it
  {
    const text = '![API token](attachment:att1) and [the password](https://docs.example.com/reset-2024)';
    expect(maskSecrets(text)).toEqual({ text, count: 0 });
    expect(maskSecrets('![API key rotation-2024.png](attachment:att3)').text).toBe(`![API key ${MASK}](attachment:att3)`);
    expect(maskSecrets(`![login token: ${ATL}](attachment:att2)`).text).toBe(`![login token: ${MASK}](attachment:att2)`);
  }
  // masking twice changes nothing
  {
    const once = maskSecrets(`password: ${RANDOM}`).text;
    expect(maskSecrets(once)).toEqual({ text: once, count: 0 });
  }
  // a batch masks tickets, facts, and diffs, and counts each ticket
  {
    const batch: Batch = {
      source: 's',
      observed: '2026-01-01T00:00:00.000Z',
      entities: [{ id: 'e1', type: 'app', name: 'Shop', facts: { conn: `AccountKey=${RANDOM};`, region: 'east' } }],
      relations: [],
      setup: { statuses: [], boards: [], versions: { list: [{ id: '1', name: '2.0', description: `token: ${ATL}`, released: false, archived: false }] }, dashboards: { project: { id: '1', name: 'Shop' }, list: [{ id: '1', name: 'Week', tiles: [{ id: '1', title: `token: ${ATL}`, kind: 'k', row: 0, column: 0 }] }], filters: [{ id: '1', name: 'Open', jql: `summary ~ "${GH}"` }] } },
      changes: [{ repository: 'github.com/acme/shop', branch: 'main', head: 'abc1234', commits: [{ sha: 'abc1234', files: [{ path: 'a.env', patch: `+API_KEY=${RANDOM}` }] }] }],
      tickets: [{ key: 'SHOP-1', url: 'u', title: 'T', body: `token: ${ATL}`, created: 'x', fields: { Notes: { type: 'text', value: GH } }, links: [], comments: [{ id: 'c', at: 'x', text: `secret: ${RANDOM}` }], attachments: [], history: [{ id: 'h', at: 'x', changes: [{ field: 'description', to: GH }] }] }],
    };
    const { batch: out, tally } = maskBatch(batch);
    expect(out.entities[0]!.facts).toEqual({ conn: `AccountKey=${MASK};`, region: 'east' });
    expect(out.changes![0]!.commits[0]!.files[0]!.patch).toBe(`+API_KEY=${MASK}`);
    expect(out.tickets![0]!.body).toBe(`token: ${MASK}`);
    expect(tally.tickets.get('SHOP-1')).toBe(4);
    expect(out.setup!.versions!.list[0]!.description).toBe(`token: ${MASK}`);
    expect(out.setup!.dashboards!.list[0]!.tiles[0]!.title).toBe(`token: ${MASK}`);
    expect(out.setup!.dashboards!.filters[0]!.jql).toBe(`summary ~ "${MASK}"`);
    expect(tally.count).toBe(9);
    expect(masksIn(out.tickets![0]!)).toBe(4);
  }
});

