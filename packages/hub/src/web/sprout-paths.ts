/** The Sprout section of Admin (VAN-5021 point 19): each page's address, its group in the nav, and where an old address went; imports nothing, so the app may read it too. */
export const SPROUT_ROOM = '/admin/sprout';

/** The section's pages in the nav, each under its group: its name, and what it holds in a line. */
export const SPROUT_NAV = [
  ['Watch', [
    ['adoption', 'Adoption', 'Who has it, who uses it, and who stopped'],
    ['answers', 'Answers', 'Whether what it says is any good'],
    ['failures', 'Failures', 'What broke, why, and what fixes it'],
    ['service', 'Service', 'Whether it is up, fast, and has room'],
    ['cost', 'Cost and value', 'What it costs, and what it made'],
  ]],
  ['Set up', [
    ['people', 'People and rollout', 'Who may use Sprout, and who gets it next'],
    ['voice', 'Voice and rules', 'What it knows about your organization, and how it acts'],
    ['apps', 'Apps and tools', 'What it can reach, and for whom'],
    ['agents', 'Agents and skills', 'Helpers with their own job, and know-how'],
    ['models', 'Models and machines', 'What does the thinking, and where it runs'],
  ]],
  ['Keep safe', [
    ['limits', 'Limits', 'What it may spend, and what happens at the edge'],
    ['safety', 'Safety and records', 'What stops a mistake, and what is kept'],
    ['versions', 'Versions', 'What is running, and who gets the new one first'],
  ]],
  ['Support', [['help', 'Help a person', 'Someone says Sprout is broken']]],
] as const;

export type SproutPage = (typeof SPROUT_NAV)[number][1][number][0];
export const SPROUT_PAGES: readonly SproutPage[] = SPROUT_NAV.flatMap(([, pages]) => pages.map(([id]) => id));
export const SPROUT_PAGE_NAME: Readonly<Record<SproutPage, string>> = Object.fromEntries(SPROUT_NAV.flatMap(([, pages]) => pages.map(([id, label]) => [id, label]))) as Record<SproutPage, string>;

/** The pages under a page: where its parts are changed whole. */
export const SPROUT_UNDER = {
  'voice/personas': 'Personas',
  'voice/form': 'The Your Sprout form',
  'voice/reads': 'What Sprout reads',
  'voice/words': 'In your own words',
  'apps/all': 'Every tool',
  'agents/all': 'Who may use each agent',
  'agents/skills': 'Where skills come from',
  'models/text': 'Settings as text',
} as const;
export type SproutUnder = keyof typeof SPROUT_UNDER;

/** A page of the section, one under it, or its first page with none named. */
export const sproutHref = (page?: SproutPage | SproutUnder | 'service/running' | `failures/${string}` | `voice/card/${string}` | `help/${string}`, q: Readonly<Record<string, string | undefined>> = {}): string => {
  const query = Object.entries(q).flatMap(([k, v]) => (v ? [`${k}=${encodeURIComponent(v)}`] : [])).join('&');
  return `${SPROUT_ROOM}${page ? `/${page}` : ''}${query ? `?${query}` : ''}`;
};

/** Where each tab of the room that was one page went. */
export const OLD_TABS: Readonly<Record<string, string>> = {
  settings: sproutHref('models/text'),
  instructions: sproutHref('voice/words'),
  personas: sproutHref('voice/personas'),
  agents: sproutHref('agents/all'),
  form: sproutHref('voice/form'),
  tools: sproutHref('apps/all'),
  use: sproutHref('cost'),
};
