/** Sprout's own pages of Admin (VAN-5021 point 19): each page's address, what it is for, and where an old address went; imports nothing, so the app may read it too. */
export const SPROUT_ROOM = '/admin/sprout';

/** The section's pages, each under what it is for: its name, and what it holds in a line. */
export const SPROUT_NAV = [
  ['Watch', [
    ['answers', 'Answers', 'Whether what it says is any good, and what it did'],
    ['failures', 'Failures', 'What broke, why, and what fixes it'],
    ['service', 'Service', 'Whether it is up, fast, and has room'],
  ]],
  ['Set up', [
    ['voice', 'Voice and rules', 'What it knows about your organization, and how it acts'],
    ['models', 'Models and computers', 'What does the thinking, and where it runs'],
    ['agents', 'Agents and skills', 'Helpers with their own job, and know-how'],
    ['people', 'Rollout waves', 'Who may use Sprout, and who gets it next'],
    ['limits', 'Limits for everyone', 'What it may spend, and what happens at the edge'],
    ['safety', 'Safety', 'What stops a mistake, and what is kept'],
    ['versions', 'Versions', 'What is running, and who gets the new one first'],
  ]],
  ['One at a time', [
    ['apps', 'Apps and tools', 'What it can reach, and for whom'],
    ['help', 'Help a person', 'Someone says Sprout is broken'],
  ]],
] as const;

export type SproutPage = (typeof SPROUT_NAV)[number][1][number][0];
export const SPROUT_PAGES: readonly SproutPage[] = SPROUT_NAV.flatMap(([, pages]) => pages.map(([id]) => id));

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

/** The tabs over a page that has parts changed whole on pages of their own: the page itself, then each part. */
export const SPROUT_TABS = {
  voice: [['voice', 'Voice and rules'], ['voice/personas', 'Personas'], ['voice/form', 'The form'], ['voice/reads', 'What Sprout reads'], ['voice/words', 'Own words']],
  models: [['models', 'Models and computers'], ['models/text', 'Settings as text']],
  agents: [['agents', 'Agents and skills'], ['agents/all', 'Who may use each'], ['agents/skills', 'Where skills come from']],
  apps: [['apps', 'Apps and tools'], ['apps/all', 'Every tool']],
} as const satisfies Partial<Record<SproutPage, readonly (readonly [SproutPage | SproutUnder, string])[]>>;
export type SproutTabbed = keyof typeof SPROUT_TABS;
export const isTabbed = (path: string): path is SproutTabbed => Object.hasOwn(SPROUT_TABS, path);

/** The stream an open Running now page holds. */
export const ROOM_LIVE = '/service/running/live';

/** A page of the section, or one under it. */
export const sproutHref = (page: SproutPage | SproutUnder | 'service/running' | 'service/plan' | `failures/${string}` | `voice/card/${string}` | `help/${string}`, q: Readonly<Record<string, string | undefined>> = {}): string => {
  const query = Object.entries(q).flatMap(([k, v]) => (v ? [`${k}=${encodeURIComponent(v)}`] : [])).join('&');
  return `${SPROUT_ROOM}/${page}${query ? `?${query}` : ''}`;
};

/** Where each tab of the room that was one page went. */
export const OLD_TABS: Readonly<Record<string, string>> = {
  settings: sproutHref('models/text'),
  instructions: sproutHref('voice/words'),
  personas: sproutHref('voice/personas'),
  agents: sproutHref('agents/all'),
  form: sproutHref('voice/form'),
  tools: sproutHref('apps/all'),
};
/** Pages the Control room took in (VAN-5048), the section's own first page among them. */
export const OLD_PAGES: readonly string[] = ['', 'adoption', 'cost'];
