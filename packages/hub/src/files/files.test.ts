/** A Word, Excel, or PowerPoint file in a person's store, read as text at `files/<id>`, and a Word or Excel one changed by it (VAN-5028), through a live session at the runtime's gate. */
import { describe, expect, test } from 'bun:test';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { patch, write } from '../text/change.ts';
import { officeKind } from './file-model.ts';
import { answerOf } from '../live/gate.ts';
import { powerPointFixture } from '../../../office/src/fixtures.ts';
import { ALL_TOOLS, DRIVE, driveWorld, etag } from './fixture.ts';

/** A read and a save, with no cells tool, so an Excel change saves the file, at a gate from before a file crossed as a stream. */
const world = () => driveWorld(ALL_TOOLS.filter((t) => t.id === 'files.read' || t.id === 'files.save'), { streams: false });

describe('the answer the gate passes on', () => {
  test('reads its status, the stamp it named, and its body; a file is Word, Excel, or PowerPoint by its name', () => {
    expect(answerOf('200 OK\nstamp: "a,1"\n{"x":1}')).toEqual({ status: 200, stamp: '"a,1"', body: '{"x":1}' });
    expect(answerOf('404 Not Found\nnone')).toEqual({ status: 404, body: 'none' });
    expect([officeKind('A.DOCX'), officeKind('b.xlsx'), officeKind('d.pptx'), officeKind('c.pdf')]).toEqual(['word', 'excel', 'powerpoint', undefined]);
  });
});

describe('a file at files/<id>', () => {
  test('reads as text at the version its store holds, through one session', async () => {
    const { t, bob, rt, drive } = await world();
    const got = await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'));
    expect(got).toMatchObject({ address: 'files/DOC1', version: etag('DOC1', drive.get('DOC1')!), kind: 'markdown' });
    expect(got.text).toStartWith('# Till 4.2 rollout\n');
    expect(rt.calls.map((c) => [c.tool, c.inputs.path, c.inputs.save ?? false])).toEqual([
      ['read', `${DRIVE}DOC1`, false],
      ['read', `${DRIVE}DOC1/content`, true],
    ]);
    const sheet = await readThing(t.ctx, bob.principal, parseAddress('files/XL!2'));
    expect(sheet.text).toContain('B5: =SUM(B2:B3) → 200.5');
    expect(rt.opened).toBe(1);
  });

  test('a PowerPoint file loses no words on the way to the reader, and a change to its text never touches the file', async () => {
    const { t, bob, rt, drive } = await world();
    drive.set('PPT4', { name: 'Stock.pptx', tag: 1, bytes: powerPointFixture(), was: [] });
    const got = await readThing(t.ctx, bob.principal, parseAddress('files/PPT4'));
    expect(got.text).toBe(['## Slide 1: Stock review', '- Paper rolls run low\n- Order on Friday', 'Front counter', '[picture: The stock room]', 'Notes: Ask Ada first.', '## Slide 2 (hidden)', '| Item | Left |\n|---|---|\n| Paper | 12 |'].join('\n\n'));
    const [r] = await patch(t.ctx, bob.principal, [{ address: 'files/PPT4', old: 'Friday', new: 'Monday' }], { surface: 'mcp' });
    expect(r).toMatchObject({ status: 'refused' });
    expect(r!.message).toContain('Change it in PowerPoint');
    expect(rt.calls.some((c) => c.tool === 'save')).toBe(false);
  });

  test('a patch saves the file over the version it read, and the next read sees it', async () => {
    const { t, bob, rt, drive } = await world();
    await readThing(t.ctx, bob.principal, parseAddress('files/DOC1'));
    const before = etag('DOC1', drive.get('DOC1')!);
    rt.calls.length = 0;
    const [r] = await patch(t.ctx, bob.principal, [{ address: 'files/DOC1', old: 'every counter', new: 'each counter' }], { surface: 'mcp' });
    expect(r).toMatchObject({ address: 'files/DOC1', status: 'saved' });
    const save = rt.calls.find((c) => c.tool === 'save')!;
    expect(save.inputs).toMatchObject({ method: 'PUT', path: `${DRIVE}DOC1/content`, stamp: before, file: { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' } });
    expect(r!.version).toBe(etag('DOC1', drive.get('DOC1')!));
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
    expect(rt.calls.some((c) => c.tool === 'save')).toBe(false);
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
    await expect(read('PDF3')).rejects.toThrow('not a Word, Excel, or PowerPoint file');
    await expect(read('a/b')).rejects.toMatchObject({ status: 400 });
    rt.consent = true;
    await expect(read('DOC1')).rejects.toMatchObject({ status: 403 });
    const bare = await driveWorld([{ id: 'mail.search', tier: 'person' }]);
    await expect(readThing(bare.t.ctx, bare.bob.principal, parseAddress('files/DOC1'))).rejects.toThrow('no files template');
  });
});
