import { expect, test } from 'bun:test';
import { strFromU8, unzipSync } from 'fflate';
import { excelFixture, LABEL, wordFixture } from './fixtures.ts';
import { wordText, writeWord } from './docx.ts';
import { excelText, writeExcel } from './xlsx.ts';
import { lineEdits } from './ooxml.ts';
import { wordOf } from './word-of.ts';

const part = (bytes: Uint8Array, path: string): string | undefined => {
  const p = unzipSync(bytes)[path];
  return p ? strFromU8(p) : undefined;
};
/** Every part but the ones named is the same, byte for byte. */
function sameBut(a: Uint8Array, b: Uint8Array, changed: readonly string[]): void {
  const x = unzipSync(a);
  const y = unzipSync(b);
  for (const path of Object.keys(x)) if (!changed.includes(path)) expect([path, y[path]]).toEqual([path, x[path]]);
}

test('a Word document reads as lines, writes back the same file when unchanged, and a change touches only its own lines', () => {
  // reads as one line a paragraph, with its outline
  {
    const { text, outline } = wordText(wordFixture());
    expect(text.split('\n')).toEqual([
      '# Till 4.2 rollout',
      'The shop moves every counter to Till 4.2 this month.',
      '# Steps',
      '- Back up the orders database',
      '- Update each counter',
      '  - Front counter first',
      'Counter\tOwner<br>Second line',
      '| Counter | Day |',
      '| Front | Monday |',
      '| Back | Tuesday |',
      'The new receipt:  {picture}',
      '## Questions',
      'Ask Ada.',
      '',
    ]);
    expect(outline).toEqual({ headings: [{ level: 1, text: 'Till 4.2 rollout', line: 1 }, { level: 1, text: 'Steps', line: 3 }, { level: 2, text: 'Questions', line: 12 }], paragraphs: 11, tables: 1, pictures: 1, words: 41 });
  }
  // written back unchanged is the very same file
  {
    const bytes = wordFixture();
    expect(writeWord(bytes, wordText(bytes).text)).toBe(bytes);
  }
  // changes only the lines changed, keeps each paragraph’s settings, and keeps every other part, the label among them
  {
    const bytes = wordFixture();
    const lines = wordText(bytes).text.split('\n');
    lines[1] = 'The shop moves every counter to Till 4.3 next month.';
    lines.splice(5, 0, '- Print the new receipts');
    lines[9] = '| Front | Wednesday |';
    lines.splice(10, 1);
    lines.splice(11, 0, '## Rollback');
    const out = writeWord(bytes, lines.join('\n'));
    expect(wordText(out).text).toBe(lines.join('\n'));
    sameBut(bytes, out, ['word/document.xml']);
    expect(part(out, 'docProps/custom.xml')).toBe(LABEL);
    const xml = part(out, 'word/document.xml')!;
    // The changed paragraph keeps its bookmark; the new list item takes a list item's settings; the new heading a heading's.
    expect(xml).toContain('<w:bookmarkStart w:id="0" w:name="intro"/>');
    expect(xml).toContain('<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">Print the new receipts</w:t></w:r></w:p>');
    expect(xml).toContain('<w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t xml:space="preserve">Rollback</w:t>');
    // What was untouched is as it was: the picture, the section, the paragraph ids.
    expect(xml).toContain('<wp:docPr id="1" name="Picture 1"/>');
    expect(xml).toContain('<w:pgSz w:w="12240" w:h="15840"/>');
    expect(xml).toContain('w14:paraId="1A2B3C0A"');
  }
  // a new table row copies its neighbour, a table that loses every row goes, and breaks and tabs come back
  {
    const bytes = wordFixture();
    const lines = wordText(bytes).text.split('\n');
    lines[6] = 'Lane\tLead<br>Third line';
    lines.splice(10, 0, '| Side | Friday |');
    let out = writeWord(bytes, lines.join('\n'));
    expect(wordText(out).text).toBe(lines.join('\n'));
    expect(part(out, 'word/document.xml')).toContain('<w:t xml:space="preserve">Lane</w:t><w:tab/><w:t xml:space="preserve">Lead</w:t></w:r><w:r><w:br/></w:r>');
    const gone = lines.filter((l) => !l.startsWith('|'));
    out = writeWord(out, gone.join('\n'));
    expect(wordText(out).outline.tables).toBe(0);
    expect(wordText(out).text).toBe(gone.join('\n'));
  }
  // refuses what it cannot make, and says where to make it
  {
    const bytes = wordFixture();
    const at = (i: number, line: string, add = false): string => {
      const lines = wordText(bytes).text.split('\n');
      lines.splice(i, add ? 0 : 1, line);
      return lines.join('\n');
    };
    expect(() => writeWord(bytes, at(10, 'The old receipt: {picture}'))).toThrow('in Word');
    expect(() => writeWord(bytes, at(8, '| Front | Monday | Extra |'))).toThrow('has 2 cells, not 3');
    expect(() => writeWord(bytes, at(8, 'A paragraph among rows', true))).toThrow('falls between two rows');
    expect(() => writeWord(bytes, at(1, '| A | B |'))).toThrow('tables are made and taken apart in Word');
    expect(() => writeWord(new Uint8Array([1, 2, 3]), '')).toThrow('not a Word file');
  }
  // pairs a run of dropped lines with the added run after it as changes
  {
    expect(lineEdits(['a', 'b', 'c', 'd'], ['a', 'x', 'y', 'z', 'd'])).toEqual([
      { kind: 'keep', was: 0, line: 'a' },
      { kind: 'change', was: 1, line: 'x' },
      { kind: 'change', was: 2, line: 'y' },
      { kind: 'add', line: 'z' },
      { kind: 'keep', was: 3, line: 'd' },
    ]);
  }
});

test('a workbook reads as cells, writes back the same file when unchanged, and a change keeps the look and the order Excel works formulas', () => {
  // reads as one line a cell under each sheet, with its outline
  {
    const { text, outline } = excelText(excelFixture());
    expect(text).toBe(
      ['## Sales', 'A1: Counter', 'B1: Sales', 'A2: Front', 'B2: 120.5', 'C2: =B2*2 → 241', 'A3: Back room', 'B3: 80', 'C3: =B3*2 → 160', 'C4: =(shared) → 0', 'A5: Total', 'B5: =SUM(B2:B3) → 200.5', 'C5: TRUE', '', '## Notes & Plans', "A1: '42", 'A2: Order paper rolls'].join('\n'),
    );
    expect(outline.sheets).toEqual([
      { name: 'Sales', range: 'A1:C5', cells: 12, formulas: 4 },
      { name: 'Notes & Plans', range: 'A1:A2', cells: 2, formulas: 0 },
    ]);
  }
  // written back unchanged is the very same file
  {
    const bytes = excelFixture();
    expect(writeExcel(bytes, excelText(bytes).text)).toBe(bytes);
  }
  // changes cells in place with their look, adds new ones in their rows, and keeps the label
  {
    const bytes = excelFixture();
    const text = excelText(bytes)
      .text.replace('B2: 120.5', 'B2: 130')
      .replace('A2: Front', 'A2: Front desk')
      .replace('C5: TRUE', '')
      .replace('A5: Total', 'A5: Total\nC1: =B1\nD2: 7\nB7: Checked\nA6: FALSE')
      .replace("A1: '42", "A1: '0042");
    const out = writeExcel(bytes, text);
    const back = excelText(out).text;
    for (const line of ['B2: 130', 'A2: Front desk', 'C1: =B1', 'D2: 7', 'B7: Checked', 'A6: FALSE', "A1: '0042"]) expect(back).toContain(line);
    expect(back).not.toContain('C5:');
    sameBut(bytes, out, ['xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml', 'xl/workbook.xml', 'xl/calcChain.xml', 'xl/_rels/workbook.xml.rels', '[Content_Types].xml']);
    expect(part(out, 'docProps/custom.xml')).toBe(LABEL);
    const sheet = part(out, 'xl/worksheets/sheet1.xml')!;
    // B2 keeps its look; the emptied C5 keeps its cell; the styled empty C1 takes the formula in its look.
    expect(sheet).toContain('<c r="B2" s="2"><v>130</v></c>');
    expect(sheet).toContain('<c r="C5"/>');
    expect(sheet).toContain('<c r="C1" s="1"><f>B1</f></c>');
    expect(sheet).toContain('<row r="6"><c r="A6" t="b"><v>0</v></c></row><row r="7"><c r="B7" t="inlineStr">');
    expect(sheet).toContain('<c r="C2"><f>B2*2</f><v>241</v></c><c r="D2"><v>7</v></c>');
    // A formula came, so Excel works them all out again and makes its order anew.
    expect(part(out, 'xl/workbook.xml')).toContain('<calcPr fullCalcOnLoad="1" calcId="191029"/>');
    expect(part(out, 'xl/calcChain.xml')).toBeUndefined();
    expect(part(out, '[Content_Types].xml')).not.toContain('calcChain');
    expect(part(out, 'xl/_rels/workbook.xml.rels')).not.toContain('calcChain');
  }
  // a value changed without formulas coming or going keeps the order Excel works them out in
  {
    const bytes = excelFixture();
    const out = writeExcel(bytes, excelText(bytes).text.replace('B3: 80', 'B3: 90'));
    expect(part(out, 'xl/calcChain.xml')).toBe(part(bytes, 'xl/calcChain.xml'));
    expect(part(out, 'xl/worksheets/sheet2.xml')).toBe(part(bytes, 'xl/worksheets/sheet2.xml'));
  }
  // refuses what it cannot make, and says where to make it
  {
    const bytes = excelFixture();
    const text = excelText(bytes).text;
    expect(() => writeExcel(bytes, text.replace('## Sales', '## Takings'))).toThrow('in Excel');
    expect(() => writeExcel(bytes, `${text}\nA2: 1`)).toThrow('A2 is given twice');
    expect(() => writeExcel(bytes, `${text}\nnot a cell`)).toThrow('neither a sheet');
    expect(() => writeExcel(bytes, text.replace('B3: 80', 'D9: =(shared)'))).toThrow('written out in full');
  }
});


test('a page made into a Word file carries every picture its body names, so Word opens it whole', () => {
  const parts = unzipSync(wordOf('<h1>Stock</h1><p><img src="till" alt="The till"></p><table><tr><th>Lamps</th></tr></table>', () => ({ bytes: new Uint8Array([1, 2]), type: 'png', width: 40, height: 20 })));
  const named = [...strFromU8(parts['word/_rels/document.xml.rels']!).matchAll(/Id="([^"]+)"[^>]*Target="(media[^"]+)"/g)];
  expect(named.map(([, id, to]) => [strFromU8(parts['word/document.xml']!).includes(`r:embed="${id}"`), parts[`word/${to}`]?.length])).toEqual([[true, 2]]);
});
