import { expect, test } from 'bun:test';
import { MASK, maskBatch, maskSecrets, masksIn, secretsRead } from './secret-mask.ts';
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
    expect(r).toEqual({ text: MASK, count: 1, kinds: ['a private key'] });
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
    expect(maskSecrets(text)).toEqual({ text, count: 0, kinds: [] });
  }
  // a link whose words end in a label keeps its address, and the words of a mask label nothing after it
  {
    const text = '![API token](attachment:att1) and [the password](https://docs.example.com/reset-2024)';
    expect(maskSecrets(text)).toEqual({ text, count: 0, kinds: [] });
    expect(maskSecrets('![API key rotation-2024.png](attachment:att3)').text).toBe(`![API key ${MASK}](attachment:att3)`);
    expect(maskSecrets(`![login token: ${ATL}](attachment:att2)`).text).toBe(`![login token: ${MASK}](attachment:att2)`);
  }
  // masking twice changes nothing
  {
    const once = maskSecrets(`password: ${RANDOM}`).text;
    expect(maskSecrets(once)).toEqual({ text: once, count: 0, kinds: [] });
  }
  // a password in an address goes and its host stays; an address that says where the password goes is left alone
  {
    expect(maskSecrets('postgres://app:hunter22@db.example.com/orders').text).toBe(`postgres://${MASK}@db.example.com/orders`);
    const text = 'postgres://user:pass@localhost/orders and https://app:${DB_PASSWORD}@db.example.com, or -----BEGIN PRIVATE KEY----- on its own line';
    expect(maskSecrets(text)).toEqual({ text, count: 0, kinds: [] });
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


test('what a person sent from outside loses every shape a leak takes, names each kind and never the value, and keeps plain words', () => {
  const run = (n: number): string => 'aB3dE5fG7h'.repeat(Math.ceil(n / 10)).slice(0, n);
  const cases: readonly (readonly [string, string, string])[] = [
    [`key AKIA${'QWERTYUI'.repeat(2)} is live`, 'an AWS access key', 'QWERTYUI'],
    [`gho_${run(36)}`, 'a GitHub token', run(20)],
    [`gldt-${run(20)}`, 'a GitLab token', run(20)],
    [`it said -----BEGIN RSA PRIVATE KEY-----\nMIIEow\nabc and more`, 'a private key', 'MIIEow'],
    [`-----BEGIN PRIVATE KEY-----\\n${run(64)}\\n${run(64)}`, 'a private key', run(20)],
    [`eyJ${run(20)}.eyJ${run(20)}.${run(20)}`, 'a signed token', run(20)],
    [`xoxb-${'1234567890'}-${run(12)}`, 'a Slack token', run(12)],
    [`AccountName=shop;AccountKey=${run(86)}==`, 'a storage account key', run(20)],
    [`SharedAccessKey=${run(43)}=`, 'a shared access key', run(20)],
    [`Authorization: Bearer ${run(30)}`, 'a token', run(20)],
    ['postgres://app:hunter22@db.example.com/orders', 'a password in an address', 'hunter22'],
    ['password = "correct-horse"', 'a password', 'correct-horse'],
    ['DB_PASSWORD=plainwords', 'a password', 'plainwords'],
    ['{"clientSecret":"with,comma;inside"}', 'a secret', 'comma'],
    ['https://app.example.com/reset?token=plainwords', 'a token', 'plainwords'],
  ];
  for (const [text, kind, secret] of cases) {
    const r = maskSecrets(text, { outside: true });
    expect([text, r.kinds, r.text.includes(secret)]).toEqual([text, [kind], false]);
    expect(maskSecrets(r.text, { outside: true }).count).toBe(0);
  }
  const plain = 'The password reset page shows a blank token field. I tried at https://app.example.com/reset?step=2 and the secret question never loads. Password: ********';
  expect(maskSecrets(plain, { outside: true })).toEqual({ text: plain, count: 0, kinds: [] });
});

test('words read out of a picture: a token its reader broke apart is found, and a sign-in form is not a password', () => {
  expect(secretsRead(`remote: ghp_${'A1b2C3d4E5 '.repeat(4)}`)).toEqual(['a GitHub token']);
  expect(secretsRead('Sign in\nPassword:\nForgot password?\nPassword: forgot your password?')).toEqual([]);
  expect(secretsRead('db password: hunter2hunter2')).toEqual(['a password']);
});

test('a text made to be slow to sweep is not', () => {
  const slow = [`password${' '.repeat(400_000)}`, 'eyJaaaaaaaaaaaa-'.repeat(20_000), '-----BEGIN PRIVATE KEY----- '.repeat(10_000)].join('\n');
  expect(maskSecrets(slow).count).toBe(0);
});
