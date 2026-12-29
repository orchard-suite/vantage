import { describe, expect, test } from 'bun:test';
import { COMPOSER_DRAFT_STORAGE_KEY, composerDraftHasUserContent, createDraftStore, mergeKeptDrafts, readKeptDrafts, type DraftStorage } from './draft-store.ts';

function memory(): DraftStorage & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value), removeItem: (key) => void items.delete(key) };
}

function clock(start = 1000) {
  let at = start;
  return { now: () => at, tick: (ms = 1) => (at += ms) };
}

describe('the draft store', () => {
  test('keeps one draft for each conversation, and the same value until it changes', () => {
    const drafts = createDraftStore();
    expect(drafts.read('cnv_a')).toEqual({ prompt: '' });
    drafts.setPrompt('cnv_a', 'hello');
    drafts.setPrompt('', 'a new chat');
    expect([drafts.read('cnv_a').prompt, drafts.read('').prompt, drafts.read('cnv_b').prompt]).toEqual(['hello', 'a new chat', '']);
    expect(drafts.read('cnv_a')).toBe(drafts.read('cnv_a'));
    expect([...drafts.keys()].sort()).toEqual(['', 'cnv_a']);
  });

  test("a new chat's space stays under its words and across a reload, and goes when the draft is sent", () => {
    const storage = memory();
    const drafts = createDraftStore({ storage });
    drafts.setSpace('', 'harbor');
    drafts.setPrompt('', 'count the stock');
    drafts.flush();
    expect(createDraftStore({ storage }).read('')).toEqual({ prompt: 'count the stock', space: 'harbor' });
    drafts.clear('');
    expect(drafts.read('')).toEqual({ prompt: '' });
  });

  test('tells its readers when a draft changes, and not when the same words are set again', () => {
    const drafts = createDraftStore();
    let told = 0;
    const stop = drafts.subscribe(() => told++);
    drafts.setPrompt('cnv_a', 'hello');
    drafts.setPrompt('cnv_a', 'hello');
    drafts.clear('cnv_a');
    stop();
    drafts.setPrompt('cnv_a', 'again');
    expect(told).toBe(2);
  });

  test('a typed draft reaches storage after the last key, and at once when flushed', async () => {
    const storage = memory();
    const drafts = createDraftStore({ storage, debounceMs: 0 });
    drafts.setPrompt('cnv_a', 'h');
    drafts.setPrompt('cnv_a', 'hello');
    expect(storage.items.size).toBe(0);
    await new Promise((done) => setTimeout(done, 0));
    expect(readKeptDrafts(storage.getItem(COMPOSER_DRAFT_STORAGE_KEY))['cnv_a']?.prompt).toBe('hello');
    drafts.setPrompt('cnv_a', 'hello there');
    drafts.flush();
    expect(readKeptDrafts(storage.getItem(COMPOSER_DRAFT_STORAGE_KEY))['cnv_a']?.prompt).toBe('hello there');
  });

  test('a draft survives leaving and coming back', () => {
    const storage = memory();
    const before = createDraftStore({ storage });
    before.setPrompt('cnv_a', 'not sent yet');
    before.flush();
    const after = createDraftStore({ storage });
    expect(after.read('cnv_a').prompt).toBe('not sent yet');
    expect(after.keys()).toEqual(['cnv_a']);
  });

  test('a cleared draft is gone for good, and storage is emptied once its mark is a day old', () => {
    const storage = memory();
    const time = clock();
    const drafts = createDraftStore({ storage, now: time.now });
    drafts.setPrompt('cnv_a', 'sent now');
    drafts.flush();
    time.tick();
    drafts.clear('cnv_a');
    drafts.flush();
    expect(createDraftStore({ storage }).read('cnv_a').prompt).toBe('');
    expect(createDraftStore({ storage }).keys()).toEqual([]);
    time.tick(25 * 60 * 60 * 1000);
    drafts.flush();
    expect(storage.items.size).toBe(0);
  });

  test('two tabs share the drafts: the later writing of one draft stands, and a draft sent in one tab leaves the other', () => {
    const storage = memory();
    const time = clock();
    const one = createDraftStore({ storage, now: time.now });
    const two = createDraftStore({ storage, now: time.now });
    one.setPrompt('cnv_a', 'from one');
    one.flush();
    time.tick();
    two.setPrompt('cnv_b', 'from two');
    two.flush();
    one.sync();
    expect([one.read('cnv_a').prompt, one.read('cnv_b').prompt]).toEqual(['from one', 'from two']);
    // Tab two never read tab one's draft; its flush kept it all the same.
    two.sync();
    expect(two.read('cnv_a').prompt).toBe('from one');
    time.tick();
    two.setPrompt('cnv_a', 'two wrote later');
    two.flush();
    one.sync();
    expect(one.read('cnv_a').prompt).toBe('two wrote later');
    time.tick();
    one.clear('cnv_a');
    one.flush();
    let told = 0;
    two.subscribe(() => told++);
    two.sync();
    expect([two.read('cnv_a').prompt, told]).toEqual(['', 1]);
    // What tab two writes next does not bring the sent draft back.
    time.tick();
    two.setPrompt('cnv_b', 'more from two');
    two.flush();
    expect(createDraftStore({ storage }).read('cnv_a').prompt).toBe('');
  });

  test('storage that is not this version, or not whole, reads as nothing kept', () => {
    expect(readKeptDrafts(null)).toEqual({});
    expect(readKeptDrafts('not json')).toEqual({});
    expect(readKeptDrafts(JSON.stringify({ version: 0, drafts: { a: { prompt: 'x', at: 1 } } }))).toEqual({});
    expect(readKeptDrafts(JSON.stringify({ version: 1, drafts: { a: { prompt: 'x', at: 1 }, b: { prompt: 7 }, c: 'words' } }))).toEqual({ a: { prompt: 'x', at: 1 } });
  });

  test('storage that refuses a write leaves the draft in the page', () => {
    const drafts = createDraftStore({
      storage: {
        getItem: () => null,
        setItem: () => {
          throw new Error('full');
        },
        removeItem: () => undefined,
      },
    });
    drafts.setPrompt('cnv_a', 'kept here');
    drafts.flush();
    expect(drafts.read('cnv_a').prompt).toBe('kept here');
  });
});

describe('mergeKeptDrafts', () => {
  test('takes each draft from the side that wrote it later, and mine when both wrote at once', () => {
    const mine = { a: { prompt: 'mine', at: 5 }, b: { prompt: 'mine', at: 1 }, c: { prompt: 'mine', at: 3 } };
    const theirs = { a: { prompt: 'theirs', at: 4 }, b: { prompt: 'theirs', at: 2 }, c: { prompt: 'theirs', at: 3 }, d: { prompt: 'theirs', at: 1 } };
    expect(mergeKeptDrafts(mine, theirs)).toEqual({ a: { prompt: 'mine', at: 5 }, b: { prompt: 'theirs', at: 2 }, c: { prompt: 'mine', at: 3 }, d: { prompt: 'theirs', at: 1 } });
  });
});

describe('composerDraftHasUserContent', () => {
  test('is true only for words', () => {
    expect([composerDraftHasUserContent(null), composerDraftHasUserContent({ prompt: '  \n' }), composerDraftHasUserContent({ prompt: 'x' })]).toEqual([false, false, true]);
  });
});
