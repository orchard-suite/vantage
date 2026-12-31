/**
 * The preview hub's own pages in Vantage's guide (preview-hub.ts calls it):
 * Acme's handbook, with a page for most agents and tools Ada has, pages on
 * how people work there, a note on one of Vantage's own pages, and the
 * look its sign comes from. One page is behind and one agent has none, so
 * Admin's page on it shows each of its lists.
 */
import type { Principal } from '../packages/hub/src/auth/principal.ts';
import { documentGuide } from '../packages/hub/src/guide/of.ts';
import { orgGuideAt } from '../packages/hub/src/guide/org.ts';
import { markPage, seePages } from '../packages/hub/src/guide/seen.ts';
import { orgSubjects } from '../packages/hub/src/guide/subjects.ts';
import { headVersion } from '../packages/hub/src/documents/repo.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

type Call = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const SIGN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#16264a"/><path d="M8 23 16 8l8 15M11.5 18h9" stroke="#fbf6ea" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SIGN_DARK = SIGN.replace('#16264a', '#fbf6ea').replace('stroke="#fbf6ea"', 'stroke="#16264a"');

const LOOK = `title: Acme look
style:
  colors: { canvas: "#ffffff", ink: "#16264a", muted: "#4a5568", accent: "#1f4e9a", rule: "#d8dce6", fill: "#f2f4f9" }
  logo: { file: assets/sign.svg, mark: assets/sign.svg, markDark: assets/sign-dark.svg }
`;

interface Page {
  readonly id: string;
  readonly title: string;
  readonly line: string;
  readonly text: string;
  readonly about?: string;
  readonly yours?: string;
}

const PAGES: readonly Page[] = [
  { id: 'first-week', title: 'Your first week', line: 'What to set up, who to meet, and what to read first.', text: '## On your first day\n\n1. Sign in to Vantage, and open **Today**.\n2. Read [Agents you can use](/guide/at/agents), and turn on the ones you want.\n\n## By Friday\n\nWrite one page about what confused you. The next new person reads it.\n' },
  { id: 'weekly', about: 'agent:weekly-status', title: 'Weekly status', line: 'Writes the status of your team for the week. You read it, fix it, and send it.', text: "## Read your first one\n\n1. On Friday, open your team's space. The page is named **Status, week of** and the day.\n2. Read it. Each line links to the work it is about.\n3. Change what you want, and send it.\n\n## Make it sound like you\n\nTell Sprout what to change: \"Leave out the small fixes in our weekly status.\" It keeps that for next time.\n\n## What a good one has at Acme\n\nThree lines on what moved, one on what is stuck, and one ask. Your lead reads forty of these. Short wins.\n" },
  { id: 'brief', about: 'agent:day-brief', title: 'Day brief', line: 'A short page each morning: your day, your mail, and what waits.', text: '## Read it\n\nIt is in your journal at seven. Press a line to open what it is about.\n\n## Pick your times\n\nOpen **Settings**, then **Jobs**. It can come in the morning, after lunch, and at the end of the day.\n' },
  { id: 'mail', about: 'tool:mail', title: 'Mail', yours: 'You press Send.', line: 'Reads your mail and your calendar. Writes drafts.', text: '## Ask for a draft\n\nTell Sprout who it is for and what to say. The draft waits in your own mail.\n\n## What it never does\n\nIt never sends. You press **Send**.\n' },
  { id: 'new-work', title: 'Ask for new work', line: 'Where a request goes, and who reads it.', text: '## Write it down\n\nFile a request. Say what is hard today, and who else has the same trouble. Leave out how to fix it.\n\n## What happens next\n\nThe Platform team reads each request on Monday. You get an answer the same week.\n' },
  { id: 'old-projects', title: 'Where your old projects went', line: 'Find work that began before Vantage.', text: '## Find it\n\nEach old project is an epic now, with the same name. Its old number is on it, so you can search for either.\n' },
  { id: 'who-to-ask', title: 'Who to ask for help', line: 'Who answers what, and where.', text: '## Ask Sprout first\n\nIt has read this handbook. When it does not know, it says who does.\n\n## Then ask a person\n\n- [The Platform team in Teams](https://teams.microsoft.com/l/channel/platform) answers the same day.\n- [The shared files](https://acme.sharepoint.com/sites/platform) hold the forms and the price lists.\n- [The label printer code](https://github.com/acme/labels) is where a fault is filed.\n- [The maker of our labels](https://labels.example.com/help) helps with paper and ink.\n- [Your first week](/guide/at/first-week) says who to meet.\n' },
];

const NOTE = 'Yours are named **BCN** for Beacon and **PAY** for Payments. Our stores need two people to say an item is ready.';

function handbook(): { readonly yaml: string; readonly pages: Record<string, string> } {
  const yaml = [
    'title: How we work at Acme',
    'description: The agents and tools people have at Acme, and how work gets done here.',
    'guide:',
    '  line: The agents and tools people have at Acme, and how work gets done here.',
    '  style: acme-handbook/acme-look',
    '  parts:',
    `    - {name: At Acme, pages: [${PAGES.map((p) => p.id).join(', ')}]}`,
    '  notes:',
    `    - {on: items, says: '${NOTE}'}`,
    'views:',
    ...PAGES.map((p) => `  - {id: ${p.id}, title: '${p.title}', kind: doc, file: pages/${p.id}.md, line: '${p.line}'${p.about ? `, features: ['${p.about}']` : ''}${p.yours ? `, yours: '${p.yours}'` : ''}}`),
  ].join('\n');
  return { yaml: `${yaml}\n`, pages: Object.fromEntries(PAGES.map((p) => [`pages/${p.id}.md`, p.text])) };
}

/** Writes the handbook, names it as Acme's part of the guide, and moves what one of its agents says of itself. */
export async function seedHandbook(t: TestApp, call: Call, p: Principal): Promise<void> {
  const db = t.ctx.db;
  const base64 = (s: string): string => Buffer.from(s).toString('base64');
  const { slug } = (await call('POST', '/workspaces', { name: 'Acme handbook' })) as { slug: string };
  await call('POST', `/workspaces/${slug}/documents`, { name: 'Acme look', yaml: LOOK, assets: { 'assets/sign.svg': base64(SIGN), 'assets/sign-dark.svg': base64(SIGN_DARK) } });
  await call('POST', `/styles/${slug}/acme-look/publish`, { note: 'The sign on the guide.' });
  await call('POST', `/workspaces/${slug}/documents`, { name: 'Requests', yaml: 'title: Requests\nkind: { prefix: HLP, name: Requests, base: request }\nviews: []\n' });
  await call('POST', `/workspaces/${slug}/documents`, { name: 'How we work at Acme', ...handbook() });
  await call('PUT', '/help/organization', { guide: `${slug}/how-we-work-at-acme` });

  // Read as of three weeks ago; since then the weekly status learned to read the journal, and an agent has written the new words.
  const at = (await orgGuideAt(db, p.orgId))!;
  const book = (await documentGuide(t.ctx, at.space.slug, at.doc, (await headVersion(db, at.doc))!))!;
  const features = await orgSubjects(t.ctx, p.orgId);
  const was = features.map((f) => (f.id === 'agent:weekly-status' ? { ...f, version: 12, doors: [] } : f));
  await seePages(db, p.orgId, book, new Map(was.map((f) => [f.id, f])));
  await db.query("update guide_pages set since = now() - interval '21 days' where org_id = $1 and guide = $2", [p.orgId, book.key]);
  await seePages(db, p.orgId, book, new Map(features.map((f) => [f.id, f])));
  await db.query("update guide_pages set doors_moved = now() - interval '2 days' where org_id = $1 and guide = $2 and page = 'weekly'", [p.orgId, book.key]);
  const draft = (await call('PUT', '/items', { kind: 'HLP', title: 'The page on Weekly status tells of the journal' })) as { key: string };
  await markPage(db, p, book, 'weekly', 'draft', draft.key);
}
