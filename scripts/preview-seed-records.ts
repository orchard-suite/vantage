/**
 * The preview hub's fuller records (preview-hub.ts calls it): one record of
 * Beacon's with a long decision, a table, several revisions, records it
 * leans on, work built on it, exceptions, and checks that fail on it in
 * the catalog, and enough short ones beside it that the list fills its
 * categories. It is called last, so every key before it keeps its number.
 */
import { FINDING_KIND } from '../packages/hub/src/catalog/breaks.ts';
import { FEATURE_KIND } from '../packages/hub/src/catalog/features.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
interface Person {
  readonly headers: Headers;
  readonly email: string;
}

/** The key the full record takes: the first free number of its category. */
const FULL = 'BEA-2002';
const RELEASE = 'BEA-3001';

/** What fails on the full record and on the signed release, as the catalog keeps it: the service, the rule, how bad it is, and why. */
const SERVICES: Readonly<Record<string, string>> = { 'harbor-till': 'Harbor till', 'pier-till': 'Pier till', 'payment-relay': 'Payment relay', 'store-sync': 'Store sync' };
const FAILS: readonly (readonly [line: string, service: string, rule: string, severity: string, detail: string])[] = [
  [FULL, 'harbor-till', 'till.no-limit', 'high', 'no limit is set on what it takes with the link down'],
  [FULL, 'harbor-till', 'till.no-notice', 'medium', 'the screen does not say that the link is down'],
  [FULL, 'pier-till', 'till.no-notice', 'medium', 'the screen does not say that the link is down'],
  [FULL, 'payment-relay', 'relay.order', 'high', 'held payments go to the bank out of order'],
  [RELEASE, 'store-sync', 'release.unsigned', 'critical', 'the release it runs carries no signed proof'],
];
const RUNS_ON: Readonly<Record<string, readonly string[]>> = { 'harbor-till': ['Take a payment', 'Refunds', 'Tips', 'Receipts', 'Store credit'], 'pier-till': ['Take a payment', 'Receipts'], 'payment-relay': ['Payment holds'], 'store-sync': ['Price list', 'Floor map'] };

const shaped = (columns: readonly string[], rows: readonly (readonly unknown[])[], groups?: readonly { readonly value: unknown; readonly count: number }[]): Response =>
  Response.json({ columns: columns.map((id) => ({ id, title: id })), rows: rows.map((values, i) => ({ key: String(values[0] ?? i), values })), ...(groups ? { groups: groups.map((g) => ({ column: 'line', ...g })) } : {}) });

/** A stand-in for the catalog's answer about what fails and what runs where; anything else goes to the next stand-in. */
export function recordsEndpoint(next: typeof fetch): typeof fetch {
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const asked = String(init?.body ?? '');
      if (asked.includes(`"blueprint":"${FINDING_KIND}"`)) {
        const body = JSON.parse(asked) as { columns: string[]; view?: unknown; sources: { clauses: { value: string }[] }[] };
        if (body.view) return shaped(body.columns, [], [FULL, RELEASE].map((line) => ({ value: line, count: FAILS.filter((f) => f[0] === line).length })));
        const line = body.sources[0]?.clauses[0]?.value ?? '';
        const rows = FAILS.filter((f) => f[0].includes(line)).map(([l, service, rule, severity, detail], i) => {
          const held: Readonly<Record<string, unknown>> = { $key: `beacon/${service}/${rule}/${i}`, title: detail, line: l, rule, severity, detail, 'r:sw_service@$key': service, 'r:sw_service': SERVICES[service] };
          return body.columns.map((c) => held[c] ?? null);
        });
        return shaped(body.columns, rows);
      }
      if (asked.includes(`"blueprint":"${FEATURE_KIND}"`) && asked.includes('"field":"r:service"')) {
        const on = Object.entries(RUNS_ON).filter(([service]) => asked.includes(service));
        return shaped(['title', 'r:service@$key'], on.flatMap(([service, list]) => list.map((title) => [title, service])));
      }
      return next(input, init);
    },
    { preconnect: () => undefined },
  );
}

const CONTEXT = `A store loses its link to the bank about twice a month. In March the harbor store lost it for three hours on a Saturday. The clerks turned 140 shoppers away, and a paper list of 31 payments was never typed in.

The till already keeps each sale on its own disk (${RELEASE}), so a payment can wait there as a sale does.`;

const DECISION = `A till takes a payment when its link to the bank is down, holds it, and sends it when the link is back.

### What a till may take

1. A till takes a card payment of 50 or less with the link down. A larger one waits for the link, or the shopper pays in cash.
2. A till takes at most 20 held payments. After that it takes cash only.
3. A clerk never types a card number. The card is read, or the payment is not taken.

### What the clerk sees

4. The screen says that the link is down, and for how long, before the clerk starts a payment.
5. A receipt says that the payment is held, and when the bank will see it.

| Link down for | What the till does |
| --- | --- |
| Under 10 minutes | Takes card payments of 50 or less |
| 10 minutes to 4 hours | The same, and tells the store lead |
| More than 4 hours | Takes cash only |

### When the link is back

6. Held payments go to the bank in the order they were taken, the oldest first.
7. A payment the bank turns down goes to the store lead, who calls the shopper. It is never charged twice, and the release that does this is signed (${RELEASE}).`;

const CONSEQUENCES = `### Benefits

- A store keeps selling when the link is down.
- Nobody types in a paper list at the end of the day.

### Costs

- The store carries the loss when the bank turns a held payment down, about 12 a year for each store.
- A clerk has one more message to read.

### Risks

- A till that breaks with payments on its disk loses them. Each store keeps one spare till that holds a copy.`;

const DESIGN = `The till writes each held payment to the same list as its sales.

- **Where the limit is kept.** In the store's own settings, so a small store can set it lower.
- **How it sends.** The relay takes one payment at a time and waits for the bank's answer before the next.
- **What is logged.** Each held payment, when it was taken, and when the bank answered.`;

interface Short {
  readonly category: number;
  readonly title: string;
  readonly decision: string;
  readonly context?: string;
  readonly rule?: string;
  readonly days: number;
}

const SHORT: readonly Short[] = [
  { category: 0, title: 'Each store names one lead who answers for its tills', decision: 'Every store has one named lead. The lead answers for its tills, its cash, and who may open them.', rule: 'Every store names one lead who answers for its tills', days: 40 },
  { category: 0, title: 'A rule for stores is written once, here', decision: 'A rule that every store follows is a record in this list. A poster or an email may repeat it, and never changes it.', days: 62 },
  { category: 2, title: 'A clerk signs in with a badge, never with a shared code', decision: 'A clerk signs in to a till with their own badge. No code is shared between two people.', rule: 'Each clerk signs in to a till as themselves', days: 51 },
  { category: 3, title: 'Prices come from one list, and a till never holds its own', decision: 'A till reads each price from the price list. It keeps a copy for the day, and the list wins when the two differ.', days: 75 },
  { category: 3, title: 'A store takes a new release before it opens', decision: 'A release goes to a store between 5 and 7 in the morning. A fix for a till that cannot sell goes at once.', context: `A release that lands at noon stops a line of shoppers. Every release is signed already (${RELEASE}).`, days: 33 },
  { category: 3, title: 'The harbor store tries each change first', decision: 'Every change to a till runs at the harbor store for three days before any other store has it.', context: `Harbor is the busiest store, so a fault shows there first (${FULL}).`, days: 20 },
];

/** Writes the full record, what stands around it, and the short ones. */
export async function seedRecords(call: Call, people: { readonly ada: Person; readonly sam: Person }, space: string, builds: string): Promise<void> {
  const { ada, sam } = people;
  const day = (ago: number): string => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const record = async (who: Person, extra: Record<string, unknown>): Promise<string> =>
    ((await call(who.headers, 'POST', '/registries/BEA/decisions', { context: 'Two stores did it two ways, and a shopper who used both noticed.', consequences: 'Every store does it the same way.', decidedOn: day(30), deciders: [ada.email], ...extra })) as { decision: { ref: string } }).decision.ref;
  const write = async (who: Person, address: string, text: string, base?: string): Promise<string> => {
    const r = ((await call(who.headers, 'POST', '/text/write', { writes: [{ address, text, ...(base ? { base } : {}) }] })) as { results: { status: string; message: string }[] }).results[0];
    if (!r || r.status === 'refused') throw new Error(`POST /text/write ${address} was refused: ${r?.message ?? 'no result'}`);
    return r.message;
  };

  // The full record, as it was first written, then as each change left it.
  const full = await record(ada, {
    category: 2,
    title: 'A till takes payments when its link to the bank is down',
    context: CONTEXT,
    decision: DECISION.replace('50 or less with', '30 or less with').replace('at most 20', 'at most 10').replace('\n5. A receipt says that the payment is held, and when the bank will see it.', ''),
    design: DESIGN,
    consequences: CONSEQUENCES,
    decidedOn: day(90),
    alternatives: [
      { option: 'Close the card reader until the link is back', rejected: 'It is what the stores do today. The harbor store turned 140 shoppers away in three hours.' },
      { option: 'Write payments down on paper and type them in later', rejected: 'A card number on paper can be taken, and 31 of the last list were never typed in.' },
      { option: 'A second link over the phone network in every store', rejected: 'It costs 40 a month for each store, and both links failed together in March.' },
      { option: 'Take any amount and carry the loss', rejected: 'One bad payment of 900 costs more than a month of small ones.' },
    ],
    position: { line: 'A till takes a payment of 50 or less when its link to the bank is down, and tells the clerk it is held', binding: 'must', binds: ['people', 'systems'] },
  });
  if (full !== FULL) throw new Error(`the full record took ${full}; the catalog's stand-in names ${FULL}`);
  const changes: readonly (readonly [Person, Record<string, unknown>, string])[] = [
    [ada, { decision: DECISION.replace('50 or less with', '30 or less with').replace('at most 20', 'at most 10') }, 'Shoppers asked why their bank showed nothing, so the receipt says it'],
    [sam, { decision: DECISION.replace('at most 20', 'at most 10') }, 'Two months of receipts: nine in ten are 50 or less'],
    [ada, { decision: DECISION }, 'The harbor till held its tenth payment in under an hour'],
    [ada, { design: `${DESIGN}\n- **Who can read the list.** The store lead, with their own badge.` }, 'Says who may open the list of held payments'],
    [ada, { context: `${CONTEXT}\n\nThe pier store lost its link in May, for forty minutes.` }, 'Adds the pier store, which lost its link in May'],
  ];
  for (const [who, patch, message] of changes) {
    await call(who.headers, 'PATCH', `/decisions/${full}`, { ...patch, message });
    // A change another person proposes waits for who decides it.
    if (who === sam) await call(ada.headers, 'POST', `/decisions/${full}/rule`, { accept: true });
  }

  for (const s of SHORT) await record(ada, { category: s.category, title: s.title, decision: s.decision, decidedOn: day(s.days), ...(s.context ? { context: s.context } : {}), ...(s.rule ? { position: { line: s.rule, binding: 'should', binds: ['people'] } } : {}) });

  // One whose place another took, and one that is over, with a record in force that still cites it.
  const old = await record(ada, { category: 3, title: 'A store counts its cash at noon and at close', decision: 'Each store counts its cash twice a day, at noon and at close.', decidedOn: day(200) });
  await call(ada.headers, 'POST', `/decisions/${old}/supersede`, { category: 3, title: 'A store counts its cash once, at close', reverses: 'Each store counts its cash twice a day, at noon and at close.', context: 'The noon count closed a till for twenty minutes, and never found a thing the evening count missed.', decision: 'Each store counts its cash once a day, at close.', consequences: 'A till stays open at noon.', decidedOn: day(12), deciders: [ada.email] });
  const over = await record(ada, { category: 2, title: 'A paper book in each store lists who holds a key', decision: 'Each store keeps a paper book that lists who holds a key.', decidedOn: day(300) });
  await record(ada, { category: 2, title: 'Two people open the safe', decision: `1. Two people open the safe, never one alone.\n2. Both sign the key book (${over}).`, decidedOn: day(180) });
  await call(ada.headers, 'PATCH', `/decisions/${over}`, { status: 'deprecated', message: 'The doors open with a badge now, and no store has keys' });

  // Two stores that may wait, each with its own reason.
  for (const [reason, safeguard, days] of [
    ['The pier store has one till, and it cannot hold a list until its disk is replaced.', 'The pier store takes cash only when the link is down.', 45],
    ['The market stand runs on a phone, and it has no receipt printer.', 'The clerk reads the message on the receipt out loud.', 80],
  ] as const) {
    const said = await write(sam, 'exceptions', `---\nline: ${full}\ncovers:\n  scope: ${space}\nsafeguard: ${safeguard}\nends: ${day(-days)}\n---\n\n${reason}\n`);
    const n = /exceptions\/(\d+)/.exec(said)?.[1];
    const read = (await call(ada.headers, 'GET', `/text/read?address=exceptions/${n}`)) as { text: string; version: string };
    await write(ada, `exceptions/${n}`, read.text.replace(/^state: .*$/m, 'state: granted'), read.version);
  }

  // The work built on it, by the feature it builds, and one open item that goes against a line of it.
  const built = async (title: string, labels: Record<string, string>, body: string): Promise<string> => {
    const { key } = (await call(ada.headers, 'PUT', '/items', { kind: builds, title, owner: ada.email, body, labels })) as { key: string };
    return key;
  };
  for (const [title, feature] of [
    ['Take a small payment with the link down', 'take-a-payment'],
    ['Say on the receipt that a payment is held', 'receipts'],
    ['Send held payments in the order they were taken', 'payment-holds'],
  ] as const) {
    const key = await built(title, { feature: `beacon/${feature}` }, `## Done when\n\n- It works at the harbor till with the link pulled out.\n`);
    await call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'decision', target: full });
  }
  const against = await built('Let a clerk type a card number when the reader fails', { feature: 'beacon/take-a-payment' }, '## Done when\n\n- A clerk types the number, and the payment goes through.\n');
  await call(ada.headers, 'POST', `/items/${against}/align`, { verdict: 'against', brief: 'The record says a card number is never typed. This asks for a place to type one.', line: { record: full, quote: 'A clerk never types a card number.' } });
}
