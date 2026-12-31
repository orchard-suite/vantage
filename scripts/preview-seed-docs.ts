/**
 * The preview hub's documents (VANR-197): several in every space, of every
 * form the Library lists, so the Library groups and filters something real;
 * a deck with speaker notes to present by frame; a page with a few
 * versions by different people and a diagram three people changed, so
 * history has a timeline and a compare; a folder; and a
 * large diagram, to measure how a heavy document opens.
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

interface Who {
  readonly headers: Headers;
}

const FIRST = '# Beacon handbook\n\n## What Beacon is\n\nBeacon shows a reader what waits on them.\n';
/** The page a practice comments on: its one line that says too little, and what an agent makes of it. */
export const HANDBOOK = {
  slug: 'beacon-handbook',
  path: 'pages/handbook.md',
  first: FIRST,
  asks: 'Ask in its channel first.',
  names: 'Ask in the channel beacon-help first.',
  text: (ask: string): string => `${FIRST}\n## Who to ask\n\nThe Platform team owns Beacon. ${ask}\n\n## How a release goes\n\nEvery release carries a signed landing proof.\n`,
} as const;

/** A large system: groups of services, each a box with a store, wired across groups, with a view per group and one of everything. */
export function largeDiagram(groups = 8, each = 14): string {
  const words = ['Edge', 'Identity', 'Orders', 'Billing', 'Catalog', 'Search', 'Shipping', 'Insight', 'Notify', 'Ledger'];
  const lines = ['title: Beacon architecture', 'nodes:'];
  const rels: string[] = [];
  const views: string[] = [];
  for (let g = 0; g < groups; g++) {
    const area = words[g % words.length]!;
    const gid = area.toLowerCase();
    lines.push(`  - name: ${area}`, '    children:');
    for (let i = 0; i < each; i++) {
      const store = i % 5 === 4;
      lines.push(`      - name: ${area} ${store ? 'store' : 'service'} ${i + 1}`, `        type: ${store ? 'database' : 'service'}`, `        subtitle: ${store ? 'keeps the records' : 'answers requests'}`);
      if (i > 0) rels.push(`  - { from: ${gid}-${store ? 'store' : 'service'}-${i + 1}, to: ${gid}-${(i - 1) % 5 === 4 ? 'store' : 'service'}-${i}, label: calls, tags: [${gid}, all] }`);
    }
    if (g > 0) rels.push(`  - { from: ${gid}-service-1, to: ${words[(g - 1) % words.length]!.toLowerCase()}-service-1, label: asks, tags: [all, overview] }`);
    views.push(`  - id: ${gid}`, `    title: ${area}`, `    question: How does ${area.toLowerCase()} answer a request?`, `    include: { tags: [${gid}] }`);
  }
  views.unshift('  - id: overview', '    title: Overview', '    question: Which areas ask which?', '    include: { tags: [overview] }', '  - id: everything', '    title: Everything', '    question: What does the whole system hold?', '    include: { tags: [all] }');
  return [...lines, 'relations:', ...rels, 'views:', ...views, ''].join('\n');
}

/** A deck of `n` slides, each with a line of speaker notes. */
export function deckPages(title: string, n: number): string {
  const parts = ['Why', 'What we found', 'The plan', 'Risks', 'What we will not build', 'Next steps'];
  return Array.from({ length: n }, (_, i) => (i === 0 ? `## ${title}\n\nWhere we stand and where we go next.\n\nNotes: Open with the one thing the room should leave with.\n` : `## Part ${i}: ${parts[i % parts.length]}\n\n- One thing to remember about part ${i}\n- A second thing\n\nNotes: Say why slide ${i + 1} matters before you read it out.\n`)).join('\n');
}

const docYaml = (title: string, id: string, kind: 'doc' | 'deck', file: string, question?: string): string => `title: ${title}\nviews:\n  - { id: ${id}, kind: ${kind}, title: ${title}, file: ${file}${question ? `, question: ${JSON.stringify(question)}` : ''} }\n`;

const smallDiagram = (title: string, a: string, b: string, c: string): string => `title: ${title}\nnodes:\n  - { name: ${a}, type: users }\n  - { name: ${b}, type: service, subtitle: answers requests }\n  - { name: ${c}, type: database }\nrelations:\n  - { from: ${slug(a)}, to: ${slug(b)}, label: asks, tags: [main] }\n  - { from: ${slug(b)}, to: ${slug(c)}, label: keeps, tags: [main] }\nviews:\n  - { id: main, title: ${title}, question: Who asks whom?, include: { tags: [main] } }\n`;

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export async function seedDocuments(call: Call, people: { ada: Who; sam: Who; bob: Who; cy: Who }, spaces: { beacon: string; comet: string; platform: string; payments: string }): Promise<{ starred: string[] }> {
  const { ada, sam, bob, cy } = people;
  const make = async (who: Who, space: string, name: string, yaml: string, pages?: Record<string, string>): Promise<{ id: string; slug: string; version: string }> => {
    const r = (await call(who.headers, 'POST', `/workspaces/${space}/documents`, { name, yaml, ...(pages ? { pages } : {}) })) as { document: { id: string; slug: string }; version: { id: string } };
    return { id: r.document.id, slug: r.document.slug, version: r.version.id };
  };
  const save = async (who: Who, space: string, doc: { slug: string }, from: string, yaml: string, pages: Record<string, string>, message: string): Promise<string> =>
    ((await call(who.headers, 'PUT', `/workspaces/${space}/documents/${doc.slug}`, { yaml, pages, expectedVersion: from, message })) as { version: { id: string } }).version.id;

  const big = await make(ada, spaces.beacon, 'Beacon architecture', largeDiagram());
  const deck = await make(sam, spaces.beacon, 'Beacon release deck', docYaml('Beacon release deck', 'release', 'deck', 'pages/release.md'), { 'pages/release.md': deckPages('Beacon release', 12) });
  // A page three people wrote in turn: its history has a timeline.
  const handbookYaml = docYaml('Beacon handbook', 'handbook', 'doc', 'pages/handbook.md', 'What is Beacon, who runs it, and what does a person do when it needs a change?');
  const first = HANDBOOK.first;
  const handbook = await make(ada, spaces.beacon, 'Beacon handbook', handbookYaml, { 'pages/handbook.md': first });
  const second = await save(sam, spaces.beacon, handbook, handbook.version, handbookYaml, { 'pages/handbook.md': `${first}\n## Who to ask\n\nThe Platform team owns Beacon.\n` }, 'Add who to ask');
  await save(bob, spaces.beacon, handbook, second, handbookYaml, { [HANDBOOK.path]: HANDBOOK.text(HANDBOOK.asks) }, 'Add how a release goes');
  await make(cy, spaces.comet, 'Comet services', smallDiagram('Comet services', 'Comet readers', 'Comet API', 'Comet store'));
  // A page that walks the picture of another document: the picture's Story (VAN-3110).
  const walk = '# How Comet answers\n\n## A reader asks\n\nThe [[comet-services>comet-readers]] open the app and ask the [[comet-services>comet-api]] for what is theirs. The API answers from what it holds, and nothing a reader sees is made up on the way.\n\n## The API keeps what it learns\n\nEvery answer the [[comet-services>comet-api]] gives comes from the [[comet-services>comet-store]]. A write lands there first, so a reader who asks again gets the same answer.\n\n## When the store is slow\n\nLook at the [[comet-services>comet-store]] first. The API waits on it, and the readers wait on the API.\n';
  await make(cy, spaces.comet, 'How Comet answers', `title: How Comet answers\nviews:\n  - { id: story, kind: doc, title: How Comet answers, beside: "comet-services>main", file: pages/story.md }\n`, { 'pages/story.md': walk });
  await make(cy, spaces.comet, 'Comet runbook', docYaml('Comet runbook', 'runbook', 'doc', 'pages/runbook.md'), { 'pages/runbook.md': '# Comet runbook\n\n## When the API is slow\n\nLook at the store first. It is slow when its disk is nearly full.\n\n```prompt Find what fills the disk\nLook at the disk of the Comet store for the last 7 days.\nTell me what grew the most and when it started.\nDo not delete anything.\n```\n\n## When someone cannot sign in\n\nFind out why before you change what they can open.\n\n```prompt Find why someone cannot sign in\nLook at the times {{Person: person}} tried to sign in to Comet {{When: today | this week}}.\nTell me why each one failed, in plain words.\nDo not change what {{Person}} can open.\n```\n\n## When a test run fails\n\nStart from the runs of the night before.\n\n```prompt Find what failed last night\nIn {{Project: orrery:project}}, look at the runs of {{Pipeline: orrery:pipeline in Project}} last night.\nTell me what failed and why, in plain words.\nDo not start a run.\n```\n' });
  // A diagram three people changed in turn: its history compares versions with a picture and a summary.
  const mapYaml = smallDiagram('Platform map', 'Teams', 'Platform hub', 'Platform store');
  const map = await make(ada, spaces.platform, 'Platform map', mapYaml);
  const grown = mapYaml.replace('relations:', '  - { name: Platform queue, type: queue }\nrelations:').replace('views:', '  - { from: platform-hub, to: platform-queue, label: sends, tags: [main] }\nviews:');
  const added = await save(bob, spaces.platform, map, map.version, grown, {}, 'Add the queue');
  await save(cy, spaces.platform, map, added, grown.replace('{ name: Teams, type: users }', '{ name: Teams, type: users, subtitle: every team that ships }'), {}, 'Say who the teams are');
  // A page template of the team's own, not published yet (VAN-3046).
  await make(ada, spaces.platform, 'Release note', 'title: Release note\ntemplate:\n  line: Tell people what changed in a release\n  audience: Everyone who uses it\n  optional: [known-faults]\nviews:\n  - { id: page, kind: doc, title: Release note, file: pages/page.md }\n', { 'pages/page.md': '## What changed\n\nOne line for each change, in the words of who uses it.\n\n## What to do\n\nWhat a reader must do before they use it, or that there is nothing to do.\n\n## Known faults\n\nWhat is still wrong, and the way around it.\n' });
  await make(bob, spaces.platform, 'Platform handbook', docYaml('Platform handbook', 'handbook', 'doc', 'pages/handbook.md'), { 'pages/handbook.md': '# Platform handbook\n\nHow the Platform team works.\n' });
  await make(sam, spaces.payments, 'Payments flow', smallDiagram('Payments flow', 'Shoppers', 'Payments API', 'Ledger'));
  // A folder in Beacon holds its architecture.
  const folder = (await call(ada.headers, 'POST', `/workspaces/${spaces.beacon}/folders`, { name: 'Architecture' })) as { id: string };
  await call(ada.headers, 'PUT', `/documents/${big.id}/folder`, { folderId: folder.id });
  return { starred: [deck.id, handbook.id] };
}
