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
import { narrates, shownText, type Shown } from './plain-words.ts';
import { sourceTexts } from './source-texts.ts';

const ROOT = join(import.meta.dir, '..');

/** Where the words a person reads are written: the app, the hub's models of its pages and Desk, its insights, and the files where it writes a card, a notice, or a line of history itself. */
const SOURCES = ['packages/app/src/**/*.tsx', 'packages/app/src/**/*.ts', 'packages/hub/src/web/**/*.ts', 'packages/hub/src/desk/**/*.ts', 'packages/hub/src/insights/**/*.ts', ...['answer-words', 'came-words', 'event-text', 'explain-words', 'hub-question-lines', 'moved-words', 'notices', 'notify-items', 'run-notices', 'shaken', 'target-notices', 'waited', 'waited-words', 'worked'].map((f) => `packages/hub/src/tracking/${f}.ts`)];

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
  ["packages/hub/src/tracking/hub-question-lines.ts: [See the run](https://catalog.example/runs/2).", "a run of an Orrery action, on Orrery's page of that name"],
  ['packages/hub/src/tracking/waited.ts: … : told its next run', "a write's answer, which the agent that wrote reads"],
  ['packages/hub/src/insights/detectors/dark-spot.ts: Say only what the code says, tie each claim to its files and commit (guide#evidence-and-what-may-be-stale), and never confirm the page: its owner reads it and does. The insight ends by itself once nothing is missing.', 'the act an agent takes, under the insight\'s section for agents'],
  ['packages/hub/src/insights/detectors/dark-spot.ts: Draft it: read what `scopes/ … ` holds, its repositories, and its records, then write a page in ` … ` that says what … is for, what it runs, and where to read about each part. …', 'the act an agent takes, under the insight\'s section for agents'],
  ["packages/hub/src/insights/raise.ts: - Fix it: … Send this one edit with vantage_patch; minor keeps the record's Last updated, and the insight ends by itself on the next run once the record no longer says it.", "the act an agent takes, under the insight's section for agents"],
  ['packages/app/src/views/your-sprout.tsx: Inbox triage, Briefing, and the rest, each with its switch.', "a job's own name"],
]);

/** Where the app's words sit beside those a page's model holds: the viewer, and the cards. */
const SAID = [...SOURCES, 'packages/viewer/src/**/*.ts', 'packages/hub/src/widgets/**/*.ts'];

/** The help: its pages, and what its tours and slides say. */
const HELP = ['guide/pages/**/*.md', 'guide/walks/*.yaml', 'guide/slides/*.html'];

/** Text the shapes match that stays: the name of an approval's missing part. */
const STAYS = [/never says who gets the right/];

function sources(globs: readonly string[] = SOURCES): string[] {
  return globs.flatMap((p) => [...new Glob(p).scanSync(ROOT)]).filter((f) => !/\.test\.tsx?$/.test(f) && !NOT_SHOWN.some((r) => r.test(f))).sort();
}

const read = new Map<string, Shown[]>();

/** A file's shown text, read out of its source once for every test here. */
function shown(file: string, text: string): Shown[] {
  const had = read.get(file);
  if (had) return had;
  const found = shownText(file, text);
  read.set(file, found);
  return found;
}

describe('plain words', () => {
  test('no hub term shows bare on a page', async () => {
    const found: string[] = [];
    for (const [f, text] of await sourceTexts(ROOT, sources())) {
      for (const s of shown(f, text)) {
        const hit = TERMS.find((t) => t.term.test(s.text));
        if (hit && !EVERYDAY.has(`${f}: ${s.text}`)) found.push(`${f}:${s.line} "${s.text}": say ${hit.say}`);
      }
    }
    expect(found).toEqual([]);
  });

  test("no page shows an item's next turn, which the hub words for agents", async () => {
    const found: string[] = [];
    for (const [f, text] of await sourceTexts(ROOT, sources())) if (/\bturnOf\b/.test(text)) found.push(f);
    expect(found).toEqual([]);
  });

  test('no page, message, or help page talks about what admins see or defends how Vantage is built', async () => {
    const found: string[] = [];
    const check = (at: string, text: string): void => {
      const is = narrates(text);
      if (is && !STAYS.some((o) => o.test(text))) found.push(`${at} "${text.trim()}": ${is}; take it out (guide#the-apps-own-words)`);
    };
    for (const [f, text] of await sourceTexts(ROOT, sources(SAID))) for (const s of shown(f, text)) check(`${f}:${s.line}`, s.text);
    for (const [f, text] of await sourceTexts(ROOT, sources(HELP))) for (const [i, line] of text.split('\n').entries()) check(`${f}:${i + 1}`, line);
    expect(found).toEqual([]);
  });

  test('narration is caught in the words it came in, and ordinary words pass', () => {
    const narration = [
      'System and Platform admins can read your words too, and each time one does, it is logged.',
      'Each time one does, it is written down.',
      'Closed until you open them, and each opening goes in Changes with your name.',
      'You opened these at 9:14 AM. It is in Changes, with your name.',
      'Named readers may look, and say why. Every look is logged.',
      'You see exactly what they see, and each look is written down.',
      'Only you and the admins can open it.',
      "An admin of the hub can read everyone's.",
      'Only you. Not your manager, and not an admin',
      'No one else can open it, and that includes your manager and an admin.',
      'Every area that protects. Only Platform admins see this.',
      'Only an admin sees these.',
      'Who asked is never kept.',
      'It never says who searched.',
      'Vantage writes each line itself. It never says who.',
      'You do not see who.',
      'You never see what a chat is about.',
      'Nobody types status. Stage is read from proof.',
      'Sorted by who must act next, never by a status someone typed.',
      'It waits while a change is not merged yet, so it never says done too early.',
      'An agent closed this by itself, because it was sure.',
      'Your own numbers from the last 30 days, so you can choose with your eyes open.',
      'Approve work: each is a judgment, and VAN-2010 keeps it with people.',
      'We chose to keep this page short.',
      'This list is short by design.',
      'This organization keeps Sprout conversations as records: each one is kept, and named compliance readers may read it, each look logged with why.',
      'Every search and every read is logged with you, the time, and your reason.',
      'Your conversations are private: nobody else reads them, and a delete is final.',
      'When you correct an answer, Vantage keeps one sentence of its own about what was wrong, with no name and no quote, so Sprout can be fixed.',
      'Vantage keeps what it learned about your style. It does not keep your messages.',
      'Sent mail and Teams, back to March. No message is kept.',
      'Only you can read your conversations, unless your organization keeps them as records. Then each conversation tells you so.',
      'Nobody else in the space can read the conversation.',
      'Tell everyone. Vantage does this too: each person sees a note in Sprout.',
      'Keep conversations as records from now on? Everyone is told.',
      'Everyone sees a note, and can see who looked, when, and why.',
      'Only you can see it.',
      'Only you can see it until you share it.',
      'Kept as a draft. Only you can read it.',
      'The request is always private: nobody else can read it or join it.',
      'Only you and your manager can read this page.',
      'Only you and the people who work on it can read it.',
      'Only you see it until you send your comments to Sprout',
      'Only you see your badges now.',
      'Only you see your progress',
      'Only you see this part',
      'The part that only you see is at the foot of your profile.',
      '12 of 25 items. Only you see this',
      'These run on keys you made as an admin, so only you see them here.',
      'Your comments wait until you send them, and no one sees them.',
      'Only the team reads this',
      'Only your team reads it, and it stays with the request.',
      'A note for the team is read only by your team.',
      'The person who asked never sees a note that is for the team.',
      'Only your team reads this thread. The person who asked does not see it.',
      'What they answer comes back here, and the asker sees none of it.',
      'Only members of Ledger see it now.',
      'Exact words. Only the people who decided this see them.',
      'Only the person whose agent asked can read it there, for a short time.',
      'Only the person themselves sees their files.',
      'A hidden space only they open.',
      'The same question opens in Vantage, for you alone.',
      'A person’s own area opens to its person alone.',
      'They do not see who.',
    ];
    const ordinary = [
      'A System admin or a Platform admin can open them with **Read them**.',
      'If one is missing, ask an admin.',
      'Only a Platform admin can do it.',
      'Who can see it: everyone in your organization.',
      'Anyone who can open the space can open the page.',
      'Grant an act once, and your agents take it from then on. Each time one does, it is written down here.',
      'An admin reads each ask and answers it.',
      'You logged 8 hours, and the plan was 6.',
      '**Changes** lists who changed what this week.',
      'We decided to keep both price lists until May.',
      'Give each an end date, or keep it on purpose.',
      'You do not see a meeting here until you sign in to your calendar.',
      'Ask an admin if you need to see what each person used.',
      'New conversations are kept as records.',
      'set how long Sprout keeps chats',
      'When you delete a conversation, it leaves your list, and you cannot bring it back.',
      'A conversation keeps the tools it started with.',
      'Shared with you and the people who work on it.',
      'This page is shared with you and your manager.',
      'Kept as a draft. It is not sent yet.',
      'The team reads this',
      'You see only the spaces you can open.',
      'Each reader sees only the ones they can open.',
      'You can mention only people who can already open the page.',
      'Only you can change this',
      'A step only you can do',
      'Only the owner and Platform admins change this.',
      'Each works for you alone, and acts as you.',
      'These choices are for you alone.',
      'Nobody can read it back.',
      'The person who asked can make their own request private. Only they can open it again.',
      'Nobody owns it',
      'Archive it? Nobody sees it anywhere until it is restored.',
      'Stay on **Guest link** to share only the picture you have open.',
      'If nobody reads the page any more, archive it.',
      'Only a person answers. An agent can read what waits for you.',
    ];
    expect(narration.filter((t) => !narrates(t))).toEqual([]);
    expect(ordinary.filter((t) => narrates(t))).toEqual([]);
  });

  test('the scan reads JSX text, visible attributes, and sentences, and skips code', () => {
    const src = `const a = 'A run on the box.'; const k = x === 'nobody holds it'; export const C = () => <p title="Who holds it">Nobody holds it.<span className="run holder" /></p>;`;
    expect(shownText('x.tsx', src).map((s) => s.text)).toEqual(['A run on the box.', 'Who holds it', 'Nobody holds it.']);
  });
});
