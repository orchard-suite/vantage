// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.input.browser.test.tsx@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * The message box's editing in a real browser, ported from T3's browser
 * cases that need native keys, a drop at a point, or layout. A case
 * starts from a draft kept in the page's storage, as a reload restores
 * it, and reads the draft back from there as the Markdown it holds.
 * The cases that need no browser are in `../composer/prompt-editor.input.test.tsx`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { chromium, type Browser, type Page } from 'playwright-core';
import { findChrome } from '../../../../renderer/src/chrome.ts';
import { COMPOSER_DRAFT_STORAGE_KEY } from '../composer/draft-store.ts';
import { LIST_OPEN_STORAGE_KEY } from '../keys/use-page-shell.ts';
import { startChatHub, type ChatHub } from './hub.ts';

const LONG = 60_000;
let hub: ChatHub;
let browser: Browser;

beforeAll(async () => {
  const chrome = findChrome();
  if (!chrome) throw new Error('the editor e2e needs Chromium: set CHROME_PATH');
  hub = await startChatHub();
  browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'] });
});

afterAll(async () => {
  await browser?.close();
  await hub?.close();
});

/** A new chat whose box holds `value`, restored from storage. */
async function boxWith(value: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(10_000);
  await page.goto(`${hub.url}/sprout`);
  await page.evaluate(([key, prompt]) => localStorage.setItem(key!, JSON.stringify({ version: 1, drafts: { '': { prompt, at: Date.now() } } })), [COMPOSER_DRAFT_STORAGE_KEY, value]);
  await page.reload();
  await page.getByRole('textbox', { name: 'Message Sprout' }).waitFor();
  await page.waitForFunction((v) => (document.querySelector('.tiptap') as unknown as { editor?: { getText(): string } } | null)?.editor !== undefined && (v === '' || (document.querySelector('.tiptap')?.textContent ?? '') !== ''), value);
  return page;
}

/** Puts the caret at a ProseMirror position, and waits until the render focus starts has run and the caret has held still for a frame. */
async function focusAt(page: Page, at: number | 'end'): Promise<void> {
  await page.evaluate((position) => (document.querySelector('.tiptap') as unknown as { editor: { commands: { focus(p: number | 'end'): void } } }).editor.commands.focus(position), at);
  await page.evaluate(async () => {
    const from = (): number => (document.querySelector('.tiptap') as unknown as { editor: { state: { selection: { from: number } } } }).editor.state.selection.from;
    const frame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => done()));
    let was = -1;
    while (was !== from()) {
      was = from();
      await frame();
      await frame();
    }
  });
}

/** The draft as the box keeps it: the Markdown in storage, once the box has written it. */
async function draftBecomes(page: Page, expected: string): Promise<void> {
  try {
    await page.waitForFunction(([key, want]) => (JSON.parse(localStorage.getItem(key!) ?? '{}') as { drafts?: Record<string, { prompt: string }> }).drafts?.['']?.prompt === want, [COMPOSER_DRAFT_STORAGE_KEY, expected], { timeout: 3_000 });
  } catch {
    const kept = await page.evaluate((key) => localStorage.getItem(key), COMPOSER_DRAFT_STORAGE_KEY);
    expect(kept).toContain(JSON.stringify(expected));
  }
}

function textWithMark(page: Page, name: string): Promise<string[]> {
  return page.evaluate((mark) => {
    type Node = { isText: boolean; textContent: string; marks: Array<{ type: { name: string } }> };
    const { editor } = document.querySelector('.tiptap') as unknown as { editor: { state: { doc: { descendants(f: (n: Node) => void): void } } } };
    const text: string[] = [];
    editor.state.doc.descendants((node) => {
      if (node.isText && node.marks.some((m) => m.type.name === mark)) text.push(node.textContent);
    });
    return text;
  }, name);
}

/** The words styled with a mark, once the box has styled them as expected or a moment has passed: the source collapses after the draft is written. */
async function marksSettle(page: Page, name: string, expected: readonly string[]): Promise<string[]> {
  const deadline = Date.now() + 2_000;
  let text = await textWithMark(page, name);
  while (JSON.stringify(text) !== JSON.stringify(expected) && Date.now() < deadline) {
    await page.waitForTimeout(50);
    text = await textWithMark(page, name);
  }
  return text;
}

const docText = (page: Page): Promise<string> => page.evaluate(() => (document.querySelector('.tiptap') as unknown as { editor: { state: { doc: { textContent: string } } } }).editor.state.doc.textContent);
const caret = (page: Page): Promise<number> => page.evaluate(() => (document.querySelector('.tiptap') as unknown as { editor: { state: { selection: { from: number } } } }).editor.state.selection.from);

/** Presses ArrowRight until the caret stands at a position. It is walked there, never counted: while the box settles after an edit, it may take an arrow as its own fix-up. */
async function walkTo(page: Page, at: number): Promise<void> {
  for (let i = 0; i < 12 && (await caret(page)) !== at; i++) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(50);
  }
  expect(await caret(page)).toBe(at);
}

type Step = { readonly press: string } | { readonly type: string };
const press = (...keys: string[]): Step[] => keys.map((key) => ({ press: key }));

async function play(page: Page, steps: readonly Step[]): Promise<void> {
  for (const step of steps) {
    if ('press' in step) await page.keyboard.press(step.press);
    else await page.keyboard.type(step.type);
  }
}

interface MarkerCase {
  readonly name: string;
  readonly value: string;
  readonly caret: number;
  readonly keys: readonly Step[] | ((page: Page) => Promise<void>);
  readonly expected: string;
  readonly marks: Partial<Record<'bold' | 'italic' | 'code', string[]>>;
}

const MARKER_CASES: readonly MarkerCase[] = [
  { name: 'deleting the opening markers removes bold', value: '**bold** after', caret: 1, keys: press('Delete', 'Delete'), expected: 'bold** after', marks: {} },
  {
    name: 'turning ** into * makes it italic',
    value: '**bold** after',
    caret: 1,
    keys: async (page) => {
      await page.keyboard.press('Delete');
      await page.waitForFunction(() => (document.querySelector('.tiptap') as unknown as { editor: { state: { doc: { textContent: string } } } }).editor.state.doc.textContent === '*bold** after');
      await walkTo(page, 6);
      await page.keyboard.press('Delete');
    },
    expected: '*bold* after',
    marks: { italic: ['bold'] },
  },
  {
    name: 'backspacing from the closing edge keeps italic',
    value: '**bold** after',
    caret: 1,
    keys: async (page) => {
      await page.keyboard.press('Delete');
      await page.waitForFunction(() => (document.querySelector('.tiptap') as unknown as { editor: { state: { doc: { textContent: string } } } }).editor.state.doc.textContent === '*bold** after');
      await walkTo(page, 8);
      await page.keyboard.press('Backspace');
    },
    expected: '*bold* after',
    marks: { italic: ['bold'] },
  },
  { name: 'retyping deleted closing markers restores bold', value: '**bold** after', caret: 3, keys: [...press('ArrowRight', 'ArrowRight', 'Delete', 'Delete'), { type: '**' }], expected: '**bold** after', marks: { bold: ['bold'] } },
  { name: 'deleting a backtick removes inline code', value: '`code` after', caret: 1, keys: press('Delete'), expected: 'code` after', marks: {} },
  { name: 'a line break inside bold keeps both halves bold', value: '**bold** after', caret: 3, keys: press('Shift+Enter'), expected: '**bo**\n**ld** after', marks: { bold: ['bo', 'ld'] } },
  { name: 'a line break after typed inline code leaves the next line plain', value: '', caret: 1, keys: [{ type: '`Test`' }, ...press('Shift+Enter'), { type: 'f' }], expected: '`Test`\nf', marks: { code: ['Test'] } },
  { name: 'a line break after typed bold leaves the next line plain', value: '', caret: 1, keys: [{ type: '**Test**' }, ...press('Shift+Enter'), { type: 'f' }], expected: '**Test**\nf', marks: { bold: ['Test'] } },
  // Upstream turns bold on with Mod+b, which mounts its box alone; in the whole page Mod+b toggles the sidebar, in T3 as here, so italic stands in. The caret beside f shows it as source.
  { name: 'italic turned on after typed bold carries across a line break', value: '', caret: 1, keys: [{ type: '**Test**' }, ...press('ControlOrMeta+i', 'Shift+Enter'), { type: 'f' }], expected: '**Test**\n*f*', marks: { bold: ['Test'] } },
  // Upstream splits with Enter in a box mounted alone; in the whole page Enter sends, in T3 as here, and Shift and Enter continues the list.
  { name: 'splitting a list item inside bold keeps both halves bold', value: '- **bold** after', caret: 5, keys: press('Shift+Enter'), expected: '- **bo**\n- **ld** after', marks: { bold: ['bo', 'ld'] } },
];

describe('Markdown markers around styled text', () => {
  test(
    'edit as text',
    async () => {
      for (const c of MARKER_CASES) {
        const page = await boxWith(c.value);
        // Position 1 is the start of the styled word; 3 is two characters into it (5 in a list item).
        await focusAt(page, c.caret);
        if (typeof c.keys === 'function') await c.keys(page);
        else await play(page, c.keys);
        await page.keyboard.press('End');
        await draftBecomes(page, c.expected);
        for (const name of ['bold', 'italic', 'code'] as const) expect({ case: c.name, mark: name, text: await marksSettle(page, name, c.marks[name] ?? []) }).toEqual({ case: c.name, mark: name, text: c.marks[name] ?? [] });
        await page.context().close();
      }
    },
    LONG,
  );

  test(
    'shows nested formatting as Markdown and restores it when the caret leaves',
    async () => {
      const value = '**a *b* c** d';
      const page = await boxWith(value);
      await focusAt(page, 'a b'.length + 1);
      expect(await docText(page)).toBe(value);
      expect(await textWithMark(page, 'bold')).toEqual([]);
      await page.keyboard.press('End');
      await page.waitForFunction(() => (document.querySelector('.tiptap') as unknown as { editor: { state: { doc: { textContent: string } } } }).editor.state.doc.textContent === 'a b c d');
      expect(await textWithMark(page, 'bold')).toEqual(['a ', 'b', ' c']);
      expect(await textWithMark(page, 'italic')).toEqual(['b']);
      await draftBecomes(page, value);
      await page.context().close();
    },
    LONG,
  );
});

describe('the box in a real browser', () => {
  // Paste rules once restyled dropped text, and dropped Markdown skipped the box's parser.
  test(
    'drops Markdown like a paste',
    async () => {
      const dropped = 'a **bold** and *soft* word';
      const page = await boxWith('');
      await page.evaluate((text) => {
        const { editor } = document.querySelector('.tiptap') as unknown as { editor: { view: { dom: HTMLElement; coordsAtPos(p: number): { left: number; top: number } } } };
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('text/plain', text);
        const { left, top } = editor.view.coordsAtPos(1);
        editor.view.dom.dispatchEvent(new DragEvent('drop', { dataTransfer, clientX: left, clientY: top + 1, bubbles: true, cancelable: true }));
      }, dropped);
      await draftBecomes(page, dropped);
      expect(await docText(page)).toBe('a bold and soft word');
      expect(await page.evaluate(() => (document.querySelector('.tiptap') as unknown as { editor: { view: { hasFocus(): boolean } } }).editor.view.hasFocus())).toBe(true);
      await page.context().close();
    },
    LONG,
  );

  test(
    'composes an umlaut without wrapping the preedit text',
    async () => {
      // The middle dot stands in for the provisional text shown by the Compose key.
      const page = await boxWith('·');
      await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap') as unknown as { editor: { view: { dom: HTMLElement; focus(): void } } };
        editor.view.focus();
        editor.view.dom.dispatchEvent(new CompositionEvent('compositionstart'));
      });
      const replace = (text: string) =>
        page.evaluate((t) => {
          const { editor } = document.querySelector('.tiptap') as unknown as { editor: { view: { dom: HTMLElement } } };
          const node = editor.view.dom.querySelector('p')?.firstChild;
          if (!(node instanceof Text)) throw new Error('Composition text is missing');
          node.data = t;
          window.getSelection()?.collapse(node, t.length);
          editor.view.dom.dispatchEvent(new CompositionEvent('compositionupdate', { data: t }));
          editor.view.dom.dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: t, isComposing: true }));
        }, text);
      await replace('"');
      await page.waitForTimeout(50);
      expect(await docText(page)).toBe('"');
      await replace('ö');
      await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap') as unknown as { editor: { view: { dom: HTMLElement } } };
        editor.view.dom.dispatchEvent(new CompositionEvent('compositionend', { data: 'ö' }));
      });
      await draftBecomes(page, 'ö');
      await page.context().close();
    },
    LONG,
  );

  // Upstream binds Mod+e to a command for the case. Here Mod+b is bound, to the sidebar, which leaves the chord to the box only over selected words, as T3's sidebar does.
  test(
    'leaves Mod+b to the app command bound to it at a caret, and bolds selected words',
    async () => {
      const page = await boxWith('word');
      const listOpen = () => page.evaluate((key) => localStorage.getItem(key), LIST_OPEN_STORAGE_KEY);
      await focusAt(page, 'end');
      const before = await listOpen();
      await page.keyboard.press('ControlOrMeta+b');
      await page.waitForFunction(([key, was]) => localStorage.getItem(key!) !== was, [LIST_OPEN_STORAGE_KEY, before]);
      expect(await textWithMark(page, 'bold')).toEqual([]);
      await page.evaluate(() => (document.querySelector('.tiptap') as unknown as { editor: { commands: { setTextSelection(r: { from: number; to: number }): void } } }).editor.commands.setTextSelection({ from: 1, to: 5 }));
      await page.keyboard.press('ControlOrMeta+b');
      await draftBecomes(page, '**word**');
      await page.context().close();
    },
    LONG,
  );

  test(
    'an Arabic line starts the next line on the right',
    async () => {
      const page = await boxWith('اكتب الدالة');
      await focusAt(page, 'end');
      await page.keyboard.press('Shift+Enter');
      await page.waitForFunction(() => (document.querySelector('.tiptap') as unknown as { editor: { state: { doc: { childCount: number } } } }).editor.state.doc.childCount === 2);
      const [left, box] = await page.evaluate(() => {
        const { editor } = document.querySelector('.tiptap') as unknown as { editor: { view: { dom: HTMLElement; coordsAtPos(p: number): { left: number } }; state: { selection: { head: number } } } };
        const rect = editor.view.dom.getBoundingClientRect();
        return [editor.view.coordsAtPos(editor.state.selection.head).left, rect.left + rect.width / 2];
      });
      expect(left).toBeGreaterThan(box!);
      expect(await caret(page)).toBeGreaterThan(0);
      await page.context().close();
    },
    LONG,
  );
});
