/** A Word or Excel file in a person's store, read and changed as text at `files/<id>` (VAN-5028), through a live session at the runtime's gate. */
import { describe, expect, test } from 'bun:test';
import { RUNNER, seeded } from '../jobs/fixture.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { patch, write } from '../text/change.ts';
import { excelFixture, wordFixture } from '../../../office/src/fixtures.ts';
import { answerOf, kindOf } from './files.ts';

const GATE = 'https://runtime-gate.example.com';
const LIVE = 'https://runtime-events.example.com/v1/live';
const DRIVE = '/v1.0/me/drive/items/';
const template = (key: string) => ({ blueprint: 'agent_template', key, title: key, fields: { version: 1, owner: 'lead@example.com', runs: 'live', covers: 'personal', tested: 'passed' } });

interface Stored {
  name: string;
  tag: number;
  bytes: Uint8Array;
}
type Inputs = { method?: string; path: string; save?: boolean; stamp?: string; file?: { type: string; data: string } };

/** The runtime's live port and gate in front of a drive, faked as the gate answers: status first, then the stamp, then the body. */
async function world(tools = [{ id: 'files.read', tier: 'person' }, { id: 'files.save', tier: 'person' }]) {
  const s = await seeded({ JOB_RUNNER: JSON.stringify({ ...RUNNER, gate: `${GATE}/` }) });
  s.net.templates.push(template('files'));
  expect((await s.t.json('/api/v1/switches/files', { method: 'PUT', headers: s.ada.headers, body: JSON.stringify({ on: true, version: 1 }) })).status).toBe(200);
  const drive = new Map<string, Stored>([
    ['DOC1', { name: 'Rollout.docx', tag: 1, bytes: wordFixture() }],
    ['XL!2', { name: 'Sales.xlsx', tag: 1, bytes: excelFixture() }],
    ['PDF3', { name: 'Menu.pdf', tag: 1, bytes: new Uint8Array([1]) }],
  ]);
  const rt = { ended: [] as string[], calls: [] as { tool: string; inputs: Inputs }[], locked: false, consent: false };
  const etag = (f: Stored) => `"{${f.name}},${f.tag}"`;
  const answer = (state: string, text: string, extra: Record<string, unknown> = {}) => Response.json({ state, text, ...extra });
  s.net.also = (c) => {
    if (c.url === LIVE && c.method === 'POST') {
      const { session } = JSON.parse(c.body ?? '{}') as { session: string };
      return Response.json({ session, secret: `secret-of-${session}`, until: '2026-12-10T00:00:00Z', grant: true, tools, skipped: [], all_risks: false, hub_waits: [] }, { status: 201 });
    }
    const end = /\/v1\/live\/([^/]+)$/.exec(c.url);
    if (end && c.method === 'DELETE') return (rt.ended.push(end[1]!), Response.json({ ended: true }));
    const call = new RegExp(`^${GATE}/tools/([^/]+)/call$`).exec(c.url);
    if (!call) return undefined;
    const tool = decodeURIComponent(call[1]!);
    const inputs = (JSON.parse(c.body ?? '{}') as { inputs: Inputs }).inputs;
    rt.calls.push({ tool, inputs });
    if (rt.consent) return answer('failed', 'sign in first', { consent: true });
    const [id, content] = inputs.path.slice(DRIVE.length).split('/');
    const f = drive.get(id!);
    if (!f) return answer('failed', '404 Not Found\n{"error":{"code":"itemNotFound"}}');
    if (tool === 'files.save') {
      if (rt.locked) return answer('refused', '423 Locked: the file is open somewhere, so it cannot be saved over now.');
      if (inputs.stamp !== etag(f)) return answer('refused', '412 Precondition Failed: the file changed since it was read.');
      f.bytes = Uint8Array.from(Buffer.from(inputs.file!.data, 'base64'));
      f.tag += 1;
      return answer('succeeded', `200 OK\nstamp: ${etag(f)}\n${JSON.stringify({ name: f.name, eTag: etag(f) })}`);
    }
    if (content === 'content') return answer('succeeded', `200 OK\nstamp: ${etag(f)}\n${f.bytes.length} bytes of x`, { file: { type: 'x', data: Buffer.from(f.bytes).toString('base64') } });
    return answer('succeeded', `200 OK\nstamp: ${etag(f)}\n${JSON.stringify({ name: f.name, eTag: etag(f) })}`);
  };
  return { ...s, drive, rt, etag };
}

describe('the answer the gate passes on', () => {
  test('reads its status, the stamp it named, and its body; a file is Word or Excel by its name', () => {
    expect(answerOf('200 OK\nstamp: "a,1"\n{"x":1}')).toEqual({ status: 200, stamp: '"a,1"', body: '{"x":1}' });
    expect(answerOf('404 Not Found\nnone')).toEqual({ status: 404, body: 'none' });
    expect([kindOf('A.DOCX'), kindOf('b.xlsx'), kindOf('c.pdf')]).toEqual(['word', 'excel', undefined]);
  });
});

describe('a file at files/<id>', () => {
  test('reads as text at the version its store holds, through a session ended after the call', async () => {
    const { t, bob, rt, etag, drive } = await world();
    const got = await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'));
    expect(got).toMatchObject({ address: 'files/DOC1', version: etag(drive.get('DOC1')!), kind: 'markdown' });
    expect(got.text).toStartWith('# Till 4.2 rollout\n');
    expect(rt.calls.map((c) => [c.tool, c.inputs.path, c.inputs.save ?? false])).toEqual([
      ['files.read', `${DRIVE}DOC1`, false],
      ['files.read', `${DRIVE}DOC1/content`, true],
    ]);
    expect(rt.ended).toHaveLength(1);
    const sheet = await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'));
    expect(sheet.text).toContain('B5: =SUM(B2:B3) → 200.5');
  });

  test('a patch saves the file over the version it read, and the next read sees it', async () => {
    const { t, bob, rt, etag, drive } = await world();
    await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'));
    const before = etag(drive.get('DOC1')!);
    rt.calls.length = 0;
    const [r] = await patch(t.ctx, bob.principal, [{ address: 'files/DOC1', old: 'every counter', new: 'each counter' }], { surface: 'mcp' });
    expect(r).toMatchObject({ address: 'files/DOC1', status: 'saved' });
    const save = rt.calls.find((c) => c.tool === 'files.save')!;
    expect(save.inputs).toMatchObject({ method: 'PUT', path: `${DRIVE}DOC1/content`, stamp: before, file: { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } });
    expect(r!.version).toBe(etag(drive.get('DOC1')!));
    expect((await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'))).text).toContain('The shop moves each counter to Till 4.2 this month.');
  });

  test('a cell changes by its line, and a text that says the same saves nothing', async () => {
    const { t, bob, rt } = await world();
    const read = await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'));
    const [r] = await write(t.ctx, bob.principal, [{ address: 'files/XL!2', text: read.text.replace('B3: 80', 'B3: 95') }], undefined, { surface: 'mcp' });
    expect(r).toMatchObject({ status: 'saved' });
    expect((await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'))).text).toContain('B3: 95');
    rt.calls.length = 0;
    const again = await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'));
    const [same] = await write(t.ctx, bob.principal, [{ address: 'files/XL!2', text: again.text }], undefined, { surface: 'mcp' });
    expect(same).toMatchObject({ status: 'unchanged' });
    expect(rt.calls.some((c) => c.tool === 'files.save')).toBe(false);
  });

  test('a file changed since it was read, or open somewhere, is refused, and nothing is written', async () => {
    const { t, bob, rt, drive } = await world();
    // A whole text saves over the version it was read at; a patch reads the file again first.
    const read = await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'));
    drive.get('DOC1')!.tag += 1;
    const [stale] = await write(t.ctx, bob.principal, [{ address: 'files/DOC1', text: read.text.replace('every counter', 'each counter') }], undefined, { surface: 'mcp' });
    expect(stale).toMatchObject({ status: 'refused' });
    expect(stale!.message).toContain('412');
    rt.locked = true;
    await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'));
    const [open] = await patch(t.ctx, bob.principal, [{ address: 'files/DOC1', old: 'every counter', new: 'each counter' }], { surface: 'mcp' });
    expect(open!.message).toContain('423');
    expect((await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'))).text).toContain('every counter');
  });

  test('says why when there is no file, no file store, no sign-in, or no text form', async () => {
    const { t, bob, rt } = await world();
    const read = (id: string) => readThing(t.ctx, bob.principal, parseAddress(`files/${id}`));
    await expect(read('NOPE')).rejects.toMatchObject({ status: 404 });
    await expect(read('PDF3')).rejects.toThrow('not a Word or Excel file');
    await expect(read('a/b')).rejects.toMatchObject({ status: 400 });
    rt.consent = true;
    await expect(read('DOC1')).rejects.toMatchObject({ status: 403 });
    const bare = await world([{ id: 'mail.search', tier: 'person' }]);
    await expect(readThing(bare.t.ctx, bare.bob.principal, parseAddress('files/DOC1'))).rejects.toThrow('no files template');
    expect(bare.rt.ended).toHaveLength(1);
  });
});
