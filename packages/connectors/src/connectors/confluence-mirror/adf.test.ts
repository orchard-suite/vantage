import { describe, expect, test } from 'bun:test';
import { readAdf, type AdfLinks, type AdfNode } from './adf.ts';

const links: AdfLinks = { page: () => undefined, title: () => undefined, file: () => undefined };
const words = (text: string, strong = false): AdfNode => ({ type: 'text', text, ...(strong ? { marks: [{ type: 'strong' }] } : {}) });
/** `<h5><strong>…</strong></h5>`, as a release approval template sets its names. */
const h5 = (text: string): AdfNode => ({ type: 'heading', attrs: { level: 5 }, content: [words(text, true)] });
const p = (text: string): AdfNode => ({ type: 'paragraph', content: [words(text)] });
const cell = (type: 'tableCell' | 'tableHeader', ...content: AdfNode[]): AdfNode => ({ type, content });
const table = (...rows: AdfNode[][]): AdfNode => ({ type: 'table', content: rows.map((content) => ({ type: 'tableRow', content })) });
const read = (...content: AdfNode[]) => readAdf({ type: 'doc', content }, links).fields;

describe("a template page's fields are named by their words alone (VAN-3202)", () => {
  test('a name cell set as a bold heading names its field plainly, so a mapping keyed by the words places it', () => {
    // <td><h5><strong>Approver Name</strong></h5></td><td><p>Ada</p></td>, and a value set as a heading too.
    const fields = read(table([cell('tableCell', h5('Approver Name')), cell('tableCell', p('Ada'))], [cell('tableCell', h5('Release Date:')), cell('tableCell', h5('Spring'))]));
    expect(fields).toEqual({ 'Approver Name': { type: 'text', value: 'Ada' }, 'Release Date': { type: 'text', value: 'Spring' } });
  });

  test("a two-column table's heading row of bold header cells is no field, and its rows are", () => {
    // <th><h5><strong>Field</strong></h5></th><th><h5><strong>Details</strong></h5></th> over rows of names and values.
    const fields = read(
      table(
        [cell('tableHeader', h5('Field')), cell('tableHeader', h5('Details'))],
        [cell('tableCell', h5('Approver Name')), cell('tableCell', p('Ada'))],
        [cell('tableCell', { type: 'paragraph', content: [words('App', true)] }), cell('tableCell', p('Beacon'))],
      ),
      { type: 'heading', attrs: { level: 2 }, content: [words('Comments', true)] },
      p('Ship it.'),
    );
    expect(fields).toEqual({ 'Approver Name': { type: 'text', value: 'Ada' }, App: { type: 'text', value: 'Beacon' }, Comments: { type: 'text', value: 'Ship it.' } });
  });

  test('a heading row over rows that start with plain words is a list, which holds no field', () => {
    const list = table([cell('tableHeader', p('Name')), cell('tableHeader', p('Role'))], [cell('tableCell', p('Ada')), cell('tableCell', p('Approver'))], [cell('tableCell', p('Ben')), cell('tableCell', p('Builder'))]);
    expect(read(list)).toEqual({});
  });
});

describe("a page's code reads as one block (VAN-3202)", () => {
  test('code whose text holds a fence line keeps a longer fence, so it never leaves one open that swallows the page after it', () => {
    const code: AdfNode = { type: 'codeBlock', attrs: { language: 'md' }, content: [words('Run:\n```\nmake ship\n```')] };
    expect(readAdf({ type: 'doc', content: [code, p('After.')] }, links).body).toBe('````md\nRun:\n```\nmake ship\n```\n````\n\nAfter.');
  });
});
