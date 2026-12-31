/**
 * Every word a person reads in the app is plain (VAN-0010). The hub's own
 * terms are right for the code and for agents, and wrong on a page. This
 * walks the text the app draws, and the text the hub's page and Desk
 * models hand it, and fails on a hub term shown bare, naming the plain
 * words that say it instead.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';
import { shownText } from './plain-words.ts';

const ROOT = join(import.meta.dir, '..');

/** Where the words a person reads are written: the app, and the hub's models of its pages and Desk. */
const SOURCES = ['packages/app/src/**/*.tsx', 'packages/app/src/**/*.ts', 'packages/hub/src/web/**/*.ts', 'packages/hub/src/desk/**/*.ts'];

/** Files whose text no person reads in the app: fixtures and demo data. */
const NOT_SHOWN = [/\/testing\//, /fixture/];

/** Each hub term, and the plain words a page says instead. */
export const TERMS: readonly { readonly term: RegExp; readonly say: string }[] = [
  { term: /\b(holds?|holding|holders?) (it|this|\w+-\d+)\b|\bheld by\b|\bnobody holds\b|\bholders?\b/i, say: '"is on it", "working on it", "nobody is on it"' },
  { term: /\b(a|the|its|this|no|each|every|any|next|your|their|whose) runs?\b|\bruns? (that|waits|starts|ended|reported)\b|^runs?$|\bagent runs\b|\brun (before|after)\b|\bstarts a run\b/i, say: '"the agent\'s work", "an agent working on it", "an agent starts"' },
  { term: /\broutines?\b/i, say: 'the routine\'s own name, and what it does: "X starts an agent on it"' },
  { term: /\bdelegat(e|es|ed|ion|ions|ing)\b/i, say: '"hand to agents", "what your agent may do alone"' },
  { term: /\battest(s|ed|ation)?\b/i, say: '"on its owner\'s word"' },
  { term: /\bstale\b/i, say: '"out of date"' },
  { term: /\btriage\b/i, say: '"sorting new requests"' },
  { term: /\bclaims?\b/i, say: '"takes it", "picks it up"' },
  { term: /\bscopes?\b/i, say: '"area"' },
  { term: /\bgates?\b/i, say: '"approval step"' },
  { term: /\bhorizon\b/i, say: '"when"' },
  { term: /\b(footing|spine|seams?|principal)\b/i, say: 'what it means for the reader, in their words' },
];

/**
 * Text that uses a word from the list in its everyday sense, each with why.
 * Keyed by the file and the exact text the scan reads.
 */
const EVERYDAY = new Map<string, string>([
  ['packages/app/src/views/tokens.tsx: A token lets a script or an agent act as you in Vantage. Anyone who holds it can do what it allows, so keep it like a password.', 'whoever has a copy of a token, not a person on an item'],
  ['packages/app/src/views/api.tsx: Hand your agent the OpenAPI document above. It holds this whole page in a form a program reads.', 'a document holds a page'],
  ['packages/app/src/views/jobs.tsx: personal, team, program, program:KEY, scope:KEY', 'the values a person types in the field, as the field reads them'],
  ['packages/app/src/widgets/orrery-actions.tsx: Run', "running an Orrery self-service action, Orrery's own verb on its own button"],
  ['packages/app/src/widgets/orrery-actions.tsx: See the run in Orrery', "a run of an Orrery action, on Orrery's page of that name"],
  ['packages/app/src/frame/face-cards.tsx: Runs', 'the spaces a person runs, as anyone says it'],
  ['packages/app/src/views/person.tsx: Runs', 'the spaces a person runs, as anyone says it'],
  ['packages/app/src/views/admin-badges.tsx: People who hold it', 'whoever has a badge, not a person on an item'],
  ['packages/app/src/views/control-room/bits.tsx: holds it and used it', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/bits.tsx: holds it, not used in 30 days', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/bits.tsx: holds it, use not counted', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/bits.tsx: does not hold it', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/cells.tsx: holds it, not used', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/cells.tsx: holds it, use not counted', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/cells.tsx: blank: does not hold it', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/sheet.tsx: Runs', 'where a tool runs, as anyone says it'],
  ['packages/app/src/views/control-room/sheet.tsx: hold it', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/sheet.tsx: Who holds it', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/meter.tsx: holds it, not used', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/app/src/views/control-room/source-sheet.tsx: … hold it, … …', 'a tool a person has, never a person on an item (VAN-5048)'],
  ['packages/hub/src/web/admin-pane/sheets.ts: Hold it back', 'keeping an app out of Sprout for everyone, not a person on an item'],
  ['packages/app/src/views/your-sprout.tsx: Inbox triage, Briefing, and the rest, each with its switch.', "a job's own name"],
]);

function sources(): string[] {
  return SOURCES.flatMap((p) => [...new Glob(p).scanSync(ROOT)]).filter((f) => !/\.test\.tsx?$/.test(f) && !NOT_SHOWN.some((r) => r.test(f))).sort();
}

describe('plain words', () => {
  test('no hub term shows bare on a page', async () => {
    const found: string[] = [];
    for (const f of sources()) {
      for (const s of shownText(f, await Bun.file(join(ROOT, f)).text())) {
        const hit = TERMS.find((t) => t.term.test(s.text));
        if (hit && !EVERYDAY.has(`${f}: ${s.text}`)) found.push(`${f}:${s.line} "${s.text}": say ${hit.say}`);
      }
    }
    expect(found).toEqual([]);
  });

  test("no page shows an item's next turn, which the hub words for agents", async () => {
    const found: string[] = [];
    for (const f of sources()) if (/\bturnOf\b/.test(await Bun.file(join(ROOT, f)).text())) found.push(f);
    expect(found).toEqual([]);
  });

  test('the scan reads JSX text, visible attributes, and sentences, and skips code', () => {
    const src = `const a = 'A run on the box.'; const k = x === 'nobody holds it'; export const C = () => <p title="Who holds it">Nobody holds it.<span className="run holder" /></p>;`;
    expect(shownText('x.tsx', src).map((s) => s.text)).toEqual(['A run on the box.', 'Who holds it', 'Nobody holds it.']);
  });
});
