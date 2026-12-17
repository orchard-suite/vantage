/**
 * The guide topic `guide#writing-an-item`, drawn from the organization's
 * writing rules (VAN-3150). The guide on disk holds it drawn from the
 * defaults; a hub answers the guide with the organization's own.
 */
import { DEFAULT_WRITING, isDefault, type Writing } from './settings.ts';

export const TOPIC_HEADING = '### Writing an item';

const FENCE = '````';

/** The topic's Markdown, from its heading to the line before the next topic. */
export function writingTopic(w: Writing): string {
  const s = w.sections;
  const shape = [
    '---',
    "title: <what is true when it is done, in the reader's words>",
    '---',
    '<One or two sentences: what changes, and for whom.>',
    '',
    `## ${s.why}`,
    '<The problem, as something real that happens today.>',
    '',
    '## Done when',
    '- <What a person can see or check.>',
    '  - <The exact check: a command, a test, a number.>',
    '',
    `## ${s.out}`,
    '- <What stays out, and what must not change.>',
    '',
    `## ${s.agent}`,
    '<Records by key and title, files, commands, and traps.>',
  ];
  const l = w.limits;
  return [
    TOPIC_HEADING,
    '',
    'An item is read by people before any agent works it: in the Inbox, on a',
    'phone, by someone outside the team. Write its top for any person, and',
    `keep what only the worker needs in its last section (VAN-3150). Plain is`,
    "not talking down: keep the work's real words, and never explain a",
    'common one.',
    '',
    "These are this organization's rules. A System admin changes them on the",
    'admin page Writing, and this topic shows what they keep.',
    '',
    '**The shape.** Leave out a section with nothing to say.',
    '',
    `${FENCE}markdown`,
    ...shape,
    FENCE,
    '',
    '**The rules.**',
    '',
    ...w.rules.map((r) => `- ${r}`),
    '',
    "**The hub's own words.** A person never reads these; say the everyday words. An agent's title that uses one is refused (`guide#writing-a-title`).",
    '',
    ...Object.entries(w.plain).map(([word, say]) => `- ${word}: ${say}`),
    '',
    w.warn ? '**The limits.** A write past one comes back with what reads hard; the hub never refuses a body for this.' : '**The limits.** The hub does not warn on them here; keep to them all the same.',
    '',
    `- A title is at most ${l.title} characters, written as \`guide#writing-a-title\` says.`,
    `- The opening, before the first section, is at most ${l.opening} characters.`,
    `- A line of Done when is at most ${l.line} words, with no code; its exact check is a bullet under it.`,
    `- Above \`## ${s.agent}\`, a record or an item is never named by its key alone: \`SHOP-2001 (Prices come from one cache)\`.`,
    ...(w.examples.length ? ['', '**Examples.**', ...w.examples.flatMap((e) => ['', `${e.name}:`, '', `${FENCE}markdown`, e.text, FENCE])] : []),
  ].join('\n');
}

/** The guide with this topic drawn from `w`; the guide as it stands when `w` is the defaults. */
export function guideWith(guide: string, w: Writing): string {
  if (isDefault(w)) return guide;
  const lines = guide.split('\n');
  const from = lines.indexOf(TOPIC_HEADING);
  if (from < 0) return guide;
  let to = from + 1;
  let fenced = false;
  for (; to < lines.length; to++) {
    if (lines[to]!.startsWith('```')) fenced = !fenced;
    if (!fenced && /^#{1,3} /.test(lines[to]!)) break;
  }
  return [...lines.slice(0, from), writingTopic(w), '', ...lines.slice(to)].join('\n');
}

/** The default topic, as the guide on disk holds it. */
export const DEFAULT_TOPIC = writingTopic(DEFAULT_WRITING);
