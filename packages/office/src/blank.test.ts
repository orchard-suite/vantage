import { describe, expect, test } from 'bun:test';
import { unzipSync, strFromU8 } from 'fflate';
import { blankExcel, blankWord } from './blank.ts';
import { wordText, writeWord } from './docx.ts';
import { excelText, writeExcel } from './xlsx.ts';

describe('a new file', () => {
  test('a Word file starts empty and takes headings, words, and a list', () => {
    expect(wordText(blankWord()).text).toBe('');
    const made = writeWord(blankWord(), '# Rollout\nThe shop opens Monday.\n- Back up\n- Update');
    expect(wordText(made).text).toBe('# Rollout\nThe shop opens Monday.\n- Back up\n- Update');
    expect(Object.keys(unzipSync(made))).toContain('word/numbering.xml');
  });

  test('an Excel file starts with an empty sheet for each name asked, and takes cells and formulas', () => {
    expect(excelText(blankExcel()).text).toBe('## Sheet1');
    const book = blankExcel(['Sales & Plans', 'Notes']);
    expect(strFromU8(unzipSync(book)['xl/workbook.xml']!)).toContain('name="Sales &amp; Plans"');
    const made = writeExcel(book, '## Sales & Plans\nA1: Counter\nB1: 120\nB2: =B1*2\n\n## Notes\nA1: Call Sam');
    expect(excelText(made).text).toBe('## Sales & Plans\nA1: Counter\nB1: 120\nB2: =B1*2\n\n## Notes\nA1: Call Sam');
  });
});
