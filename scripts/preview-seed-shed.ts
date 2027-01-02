/**
 * The preview hub's Toolshed and what people's computers sent Tally, so the
 * Control room (VAN-5048) draws every mark it has: a tool held and used,
 * held and not used, one that fails, one the department has and a person does not,
 * and one whose use nobody counted. A give or a take is kept in memory, as
 * an estate's shed would keep it; the browser signs in with a key of its
 * own, so giving it waits for a second yes. PREVIEW_SHED=off leaves the
 * Toolshed out.
 */
import type { AppContext } from '../packages/hub/src/context.ts';
import { pendingTrackerPerson } from '../packages/hub/src/auth/people.ts';
import { dayOf } from '../packages/hub/src/day.ts';
import type { Db } from '../packages/hub/src/db/db.ts';
import { replacePlaces } from '../packages/hub/src/people/managers.ts';
import { countOwnWords } from '../packages/hub/src/sprout/own-words.ts';
import { shedEntries } from '../packages/hub/src/toolshed/handed.ts';
import { shedAnswers, type FakeEntry } from '../packages/hub/src/toolshed/testing.ts';
import { MONEY_ENV } from './preview-seed-money.ts';

const SHED = 'https://toolshed.example.com';
const TALLY = MONEY_ENV['TALLY_URL'];

export const SHED_ENV: Record<string, string> = process.env['PREVIEW_SHED'] === 'off' ? {} : { TOOLSHED_URL: SHED, TOOLSHED_TOKEN: 'preview-shed' };

const TOOLS = [
  ['plugin', 'vantage', '11.90.0'],
  ['plugin', 'code-search', '2.4.0'],
  ['plugin', 'tickets', '1.9.2'],
  ['plugin', 'catalog', '3.1.0'],
  ['mcp_server', 'orders', '1.2.0'],
  ['mcp_server', 'reports', '0.8.1'],
  ['mcp_server', 'browser', '1.0.3'],
  ['cli', 'dev', '4.0.0'],
] as const;
/** What people read for each: two wear the logo of the app they work in. */
const WORDS = [
  { tool: 'vantage', title: 'Vantage', about: 'Reads and writes your pages, decisions, and work here.', app: 'vantage' },
  { tool: 'code-search', title: 'Code search', about: "Finds where something is written in your team's code.", app: 'github' },
  { tool: 'tickets', title: 'Tickets', about: 'Finds, files, and updates support tickets.' },
  { tool: 'catalog', title: 'Systems catalog', about: 'Looks up what runs where, and who owns it.', app: 'orrery' },
  { tool: 'orders', title: 'Orders', about: 'Looks up an order and where it is.', app: 'postgres' },
  { tool: 'reports', title: 'Reports', about: 'Opens the sales reports and reads their numbers.' },
  { tool: 'browser', title: 'Browser', about: 'Opens a web page and works in it for you.' },
  { tool: 'dev', title: 'Dev', about: 'Starts and stops a test copy of an app.' },
  { tool: 'mail', title: 'Mail', about: 'Reads your mail and writes drafts.', app: 'outlook' },
  { tool: 'calendar', title: 'Calendar', about: 'Reads your calendar and finds a time.', app: 'outlook' },
  { tool: 'files', title: 'Files', about: 'Finds and opens your files.', app: 'onedrive' },
];
/** The tool with a key of its own: giving it waits for somebody else's yes. */
const KEYED = 'mcp_server/browser';
const kindOf = (name: string): string => TOOLS.find(([, n]) => n === name)![0];

interface Pack {
  readonly name: string;
  readonly tools: readonly string[];
  /** Whose addresses it goes to, by how each starts; none for everyone. */
  readonly to?: readonly string[];
  readonly laptop: boolean;
}
const PLATFORM = ['ada@', 'cy@', 'web-team-'], PAYMENTS = ['sam@', 'dee@', 'payments-team-'];
const PACKS: readonly Pack[] = [
  { name: 'everyone', tools: ['vantage'], laptop: true },
  { name: 'technology', tools: ['code-search', 'dev'], to: [...PLATFORM, ...PAYMENTS, 'bob@', 'eve@', 'gus@'], laptop: true },
  { name: 'platform', tools: ['tickets', 'catalog', 'browser'], to: PLATFORM, laptop: true },
  { name: 'payments', tools: ['orders', 'reports'], to: PAYMENTS, laptop: false },
  { name: 'leaders', tools: [], to: ['ada@'], laptop: false },
  { name: 'eve@example.com', tools: ['reports'], to: ['eve@'], laptop: false },
  { name: 'ada@example.com', tools: ['reports'], to: ['ada@'], laptop: false },
];

/** What each entry hands out beside its tools: its layer, and its builders. */
const ENTRIES: readonly FakeEntry[] = [
  { name: 'everyone', unit: 'Acme', builders: [{ name: 'docs-builder', template: 'docs-writer' }] },
  { name: 'technology', unit: 'Technology', layer: 'technology', persona: 'engineer' },
  { name: 'leaders', under: 'technology', layer: 'leaders' },
  { name: 'platform', under: 'technology', unit: 'Platform', layer: 'platform', builders: [{ name: 'platform-builder', template: 'code-builder' }] },
  { name: 'payments', under: 'technology', unit: 'Payments', layer: 'payments', builders: [{ name: 'payments-builder', template: 'code-builder' }] },
  // One person's own: the page calls it by their name.
  { name: 'eve@example.com' },
  { name: 'ada@example.com' },
];
const holds = (p: Pack, person: string): boolean => !p.to || p.to.some((x) => person.startsWith(x));
/** The shed's own answers: a person's entries are the packs they hold, so their layers and their tools always agree. */
const answersOf = (entries: readonly FakeEntry[]): ((path: string) => Response) => {
  return (path) => {
    const [, , what, name] = path.split('/').map(decodeURIComponent);
    const who = what === 'people' && name ? name.toLowerCase() : undefined;
    return shedAnswers(who ? entries.map((e) => ({ ...e, people: PACKS.some((p) => p.name === e.name && holds(p, who)) ? [who] : [] })) : entries)(who ? path.toLowerCase() : path);
  };
};
const whole = answersOf(ENTRIES);
const early = answersOf(ENTRIES.map(({ builders: _, ...e }) => e));
let answers = early;

/**
 * Declares the builders, once Ada's work is started. A go keeps the builder
 * it was given, and one of these runs on the shared host, which nobody
 * keeps alive here: her started items would lapse minutes later, and a page
 * would read one way early and another way late.
 */
export async function declareBuilders(ctx: Parameters<typeof shedEntries>[0], orgId: string): Promise<void> {
  answers = whole;
  // A minute on, so the outline as read before is let go.
  await shedEntries(ctx, orgId, Date.now() + 60_000);
}

/** The words of each layer, and of the persona technology names. Leaders holds none yet, so the page shows one that is owed. */
export async function seedLayers(call: (method: string, path: string, body?: unknown) => Promise<unknown>): Promise<void> {
  const texts = {
    'persona/engineer': 'Speak as to an engineer. Say what a word means the first time it is not an everyday one.',
    'domain/technology': '## Verify before you assert\n\nEvery fact is one you checked. Read the logs first.\n\n## Calls\n\nPut every read you know you need in one call.',
    'domain/platform': '## Infrastructure\n\nPlan before every apply, and say what else a plan carries. Name each resource as the standard says.\n\n## Software\n\nTest first. A fix ships with the test that failed without it.',
    'domain/payments': 'Round to cents. Never log a card number.',
  };
  await call('POST', '/text/write', { writes: Object.entries(texts).map(([at, text]) => ({ address: `instructions/${at}`, text })) });
  // A second version, so a computer can still hold the first.
  await call('POST', '/text/write', { writes: [{ address: 'instructions/domain/platform', text: `${texts['domain/platform']} Name what you changed.` }] });
  await call('POST', '/text/write', { writes: [{ address: 'instructions/platform', text: 'A change to a cluster names its rollback. Call the shared cluster the harbor.' }] });
}

/** A number from 0 to 1 that is the same for the same words every time. */
const roll = (words: string): number => Math.abs(Math.sin([...words].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 2147483647, 7)) * 10000) % 1;
const partOf = (name: string): string => `${kindOf(name)}/${name}`;

const given = new Map<string, Set<string>>();
const taken = new Map<string, Set<string>>();
const put = (at: Map<string, Set<string>>, who: string, tool: string, on: boolean): void => {
  const mine = at.get(who) ?? new Set<string>();
  if (on) mine.add(tool);
  else mine.delete(tool);
  at.set(who, mine);
};

const pressOf = (tool: string, give: boolean) => ({ tool, give, by: 'ada@example.com', at: new Date(Date.now() - 9 * 86_400_000).toISOString() });
function packsOf(person: string): { laptop: object[]; session: object[]; taken: object; presses: object[] } {
  const mine = PACKS.filter((p) => holds(p, person));
  const own = [...(given.get(person) ?? [])].map((t) => ({ pack: `only-${t.split('/')[1]}`, ring: 'own' }));
  // One builder in nine was never given the ticket desk, so the page has somebody to give it to.
  const less = person.startsWith('web-team-') && roll(`less:${person}`) > 0.88 && !given.get(person)?.has(partOf('tickets')) ? [partOf('tickets')] : [];
  return {
    laptop: mine.filter((p) => p.laptop && !less.length).map((p) => ({ pack: p.name, ring: 'all' })),
    session: [...mine.map((p) => ({ pack: p.name, ring: 'all' })), ...own],
    taken: { tools: [...(taken.get(person) ?? []), ...less], shelf: [] },
    presses: [...[...(given.get(person) ?? [])].map((tool) => pressOf(tool, true)), ...[...(taken.get(person) ?? []), ...less].map((tool) => pressOf(tool, false))],
  };
}

const shed = () => ({
  tools: TOOLS.map(([kind, name, version]) => ({ kind, name, version })),
  words: WORDS,
  packs: [
    ...PACKS.map((p) => ({ name: p.name, tools: p.tools.map(partOf), rings: [{ name: 'all', ...(p.to ? { groups: [p.name] } : {}) }] })),
    ...TOOLS.map(([kind, name]) => ({ name: `only-${name}`, given: true, tools: [`${kind}/${name}`], rings: [{ name: 'own', people: ['named@example.com'] }] })),
  ],
});

interface Change {
  readonly person?: string;
  readonly group?: string;
  readonly name: string;
  readonly tool?: string;
  readonly give: boolean;
}

interface Wait {
  readonly id: string;
  readonly state: 'waiting';
  readonly by: string;
  readonly askedAt: string;
  readonly reasons: readonly string[];
  readonly changes: readonly Change[];
  readonly url: string;
}
const waiting: Wait[] = [];

/** What waits for a second yes when `by` presses this: a change that takes the tool back takes its ask back too. */
function askFor(changes: readonly Change[], by: string): Wait | undefined {
  const mine = changes.filter((c) => c.tool === KEYED);
  for (const c of mine) for (const w of waiting.filter((x) => x.changes.some((y) => y.person === c.person && y.group === c.group))) waiting.splice(waiting.indexOf(w), 1);
  const gives = mine.filter((c) => c.give);
  if (!gives.length) return undefined;
  const id = crypto.randomUUID();
  const one: Wait = { id, state: 'waiting', by, askedAt: new Date().toISOString(), reasons: ['It signs in with a key of its own.'], changes: gives, url: `https://orrery.example.com/actions/runs/${id}` };
  waiting.push(one);
  return one;
}

/** What each person's computers used in 30 days. Hal's computer sends nothing, so what Hal used is not known. */
const uses = (people: readonly string[]) =>
  people.flatMap((person) => {
    if (person.startsWith('hal@')) return [];
    const mine = PACKS.filter((p) => p.laptop && holds(p, person)).flatMap((p) => p.tools);
    const did = mine.flatMap((name) => (roll(`${person}:${name}`) > 0.4 ? [{ kind: kindOf(name), name, count: 1 + Math.round(roll(`${name}:${person}`) * 60), last: dayOf() }] : []));
    return did.length ? [{ person, uses: did }] : [];
  });

/** Ada's and Bob's computers sent the cost of some days their agents never reported here. */
const machines = (month: string) => {
  const days = (from: number, usd: number) => Array.from({ length: Math.min(28, month === dayOf().slice(0, 7) ? Number(dayOf().slice(8)) : 28) }, (_, i) => ({ day: `${month}-${String(i + 1).padStart(2, '0')}`, cost: i % 3 === from ? usd : 0 }));
  return [
    { person: 'ada@example.com', machines: ['ada-mac'], days: days(0, 38) },
    { person: 'bob@example.com', machines: ['bob-mac'], days: days(1, 17) },
  ].map((p) => ({ ...p, cost: p.days.reduce((s, d) => s + d.cost, 0) }));
};

/** Everyone the last read of holdings asked about: Tally knows the same people. */
let asked: readonly string[] = [];

export function shedEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const body = (): unknown => JSON.parse(String(init?.body ?? '{}'));
      if (/^\/v1\/(people|builders|entries)/.test(url.slice(SHED.length)) && url.startsWith(SHED)) return answers(new URL(url).pathname);
      if (url === `${SHED}/v1/shed`) return Response.json(shed());
      if (url === `${SHED}/v1/holdings`) {
        asked = (body() as { people: string[] }).people;
        return Response.json({ shedDigest: 'preview', changes: true, people: asked.map((person) => ({ person, unkept: false, ...packsOf(person) })), waiting });
      }
      if (url === `${SHED}/v1/changes`) {
        const press = body() as { changes: Change[]; by: string };
        const ask = askFor(press.changes, press.by);
        const now = press.changes.filter((c) => !ask?.changes.includes(c));
        for (const c of now) {
          if (!c.person || !c.tool) continue;
          put(given, c.person.toLowerCase(), c.tool, c.give);
          put(taken, c.person.toLowerCase(), c.tool, !c.give);
        }
        return Response.json({ changed: now.length > 0, laptop: [], ...(ask ? { asked: ask } : {}) });
      }
      if (url.startsWith(`${SHED}/v1/moves`)) return Response.json({ items: [] });
      if (TALLY && url.startsWith(`${TALLY}/v1/agents/people/uses`)) return Response.json({ days: 30, people: uses(asked) });
      if (TALLY && url.startsWith(`${TALLY}/v1/agents/people`)) {
        const month = new URL(url).searchParams.get('month') ?? dayOf().slice(0, 7);
        return Response.json({ month, people: machines(month) });
      }
      return next(input, init);
    },
    { preconnect: () => undefined },
  );
}

/** Who works in which part of Acme, as a catalog's fill would say it: the teams by their names, and nobody for the warehouse. */
export async function seedPlaces(db: Db, orgId: string): Promise<void> {
  const works: readonly (readonly [string, string])[] = [['ada@', 'platform'], ['bob@', 'platform'], ['cy@', 'platform'], ['web-team-', 'platform'], ['sam@', 'payments'], ['dee@', 'payments'], ['payments-team-', 'payments'], ['eve@', 'technology'], ['finance-team-', 'acme']];
  const known = await db.query<{ address: string }>('select lower(email) as address from users where org_id = $1 and email is not null', [orgId]);
  await replacePlaces(db, orgId, known.flatMap(({ address }) => works.flatMap(([starts, scope]) => (address.startsWith(starts) ? [{ person: [address], scope }] : []))));
}

/** The names an issue tracker's import left: two that are somebody here, and the ones that are nobody's. */
export async function seedTrackerNames(db: Db, orgId: string): Promise<void> {
  const names: readonly (readonly [string, string?, string?])[] = [['sam.sample', 'Sam Sample'], ['bob', 'Bob B.'], ['7031', 'Ticket robot'], ['7044', 'Old store desk', 'store-desk@example.com'], ['7052', 'Ivy Example', 'ivy@example.com'], ['7060']];
  await db.transaction(async (tx) => {
    for (const [account, name, email] of names) await pendingTrackerPerson(tx, orgId, { address: `tracker:tracker.example.com/${account}`, name, email });
  });
}

/** What each person's Sprout used, from the answers and the failures the preview already counts, as the hourly fold would add them. */
export async function seedToolUses(db: Db, orgId: string): Promise<void> {
  await db.query(
    `with asked as (select org_id, user_id, day, turns from sprout_person_days where org_id = $1),
          used as (
            select a.org_id, a.day, a.user_id, x.app, greatest(1, round(a.turns * x.share))::int as n
              from asked a left join users p on p.id = a.user_id cross join (values ('vantage', 1.0), ('mail', 0.7), ('calendar', 0.4), ('files', 0.3), ('stock', 0.5), ('ledger', 0.6), ('web', 0.4)) as x(app, share)
             where abs(hashtext(coalesce(p.email, a.user_id) || x.app)) % 10 < 7
               and (x.app <> 'stock' or a.user_id like '%payments-team%') and (x.app <> 'ledger' or a.user_id like '%web-team%') and (x.app <> 'web' or a.user_id like '%sprout-pilot%')),
          broke as (select org_id, (at at time zone 'UTC')::date as day, user_id, app, count(*)::int as fails from sprout_tool_fails where org_id = $1 and not job group by 1, 2, 3, 4)
     insert into sprout_person_counts (org_id, day, user_id, what, key, n, total)
     select coalesce(u.org_id, b.org_id), coalesce(u.day, b.day), coalesce(u.user_id, b.user_id), 'app', coalesce(u.app, b.app), coalesce(u.n, 0) + coalesce(b.fails, 0), coalesce(b.fails, 0)
       from used u full join broke b on b.day = u.day and b.user_id = u.user_id and b.app = u.app
     on conflict (org_id, day, user_id, what, key) do update set n = excluded.n, total = excluded.total`,
    [orgId],
  );
  // Ada's own page shows each way a tool stands: her tickets fail lately, and her reports wait for her to sign in.
  await db.query(
    `insert into sprout_person_counts (org_id, day, user_id, what, key, n, total)
     select $1, (now() at time zone 'UTC')::date - d, u.id, 'app', 'tickets', 4, 3 from users u, generate_series(0, 2) d where u.org_id = $1 and u.email = 'ada@example.com' on conflict do nothing`,
    [orgId],
  );
  await db.query("insert into sprout_tool_fails (org_id, user_id, at, app, act, kind, past, job, version) select $1, u.id, now() - interval '1 day', 'reports', 'open', 'signin', false, false, 1 from users u where u.org_id = $1 and u.email = 'ada@example.com'", [orgId]);
}

/** How long some people's own instructions are, one near what an agent may start with, and a computer that still holds an older copy of a layer. */
export async function seedReads(ctx: AppContext, orgId: string): Promise<void> {
  const { db } = ctx;
  const lines = ['Answer first, then the reason.', 'Keep a list to five lines.', 'Say which file a number came from.', 'Use the names our stores use.', 'Ask before you change a shared page.'];
  const words = (chars: number): string => Array.from({ length: Math.ceil(chars / 24) }, (_, i) => lines[i % lines.length]).join('\n').slice(0, chars);
  const people = await db.query<{ id: string; address: string }>('select id, lower(email) as address from users where org_id = $1 and email is not null order by email', [orgId]);
  const id = (starts: string): string | undefined => people.find((p) => p.address.startsWith(starts))?.id;
  for (const { id: who, address } of people) {
    const some = roll(`words:${address}`);
    const chars = address.startsWith('sam@') ? 39_400 : /^(web-team-|payments-team-|cy@|dee@)/.test(address) && some > 0.35 ? Math.round(some * 5200) : 0;
    if (chars) await db.query("insert into person_prefs (user_id, name, value) values ($1, 'sprout.instructions', to_jsonb($2::text)) on conflict (user_id, name) do nothing", [who, words(chars)]);
  }
  const cy = id('cy@');
  if (cy) await db.query("insert into computer_reads (org_id, user_id, machine, layers, read_at) values ($1, $2, 'cy-laptop', '{\"domain:platform\": 1}'::jsonb, now()) on conflict do nothing", [orgId, cy]);
  // Everyone's are counted once here, as the day's own count would.
  await countOwnWords(ctx, orgId, {});
}
